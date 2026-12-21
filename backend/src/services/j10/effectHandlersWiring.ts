import mongoose from 'mongoose';
import { WorkflowNodeV2 } from '../../models/WorkflowNodeV2.model';
import { WorkflowDeployment, toDeploymentContract } from '../../models/WorkflowDeployment.model';
import type { AgentTranscriptMessage } from '../../domain/agentTurn/agentTurnStateMachine';
import { ReleaseSnapshotSchema, type ReleaseSnapshot, type ReleaseSnapshotNode } from '../../domain/workflow/workflowRelease.contract';
import { llmOrchestrationProxy } from '../llm/llmOrchestrationProxy';
import { logger } from '../logger';
import { createRealAgentTurnEffectHandlers, type LlmCallerPort, type LlmCompleteResponse } from './realAgentTurnEffectHandlers';
import type { WebFetchPort } from './webFetchGuard';
import type { EffectHandlersBundle, RunEffectContext } from './GenericWorkflowWorker';
import type { RunWorkspace } from './runWorkspace';
import type { WorkflowRuntimeStore } from './workflowRuntimeStore';

/**
 * Câblage du runtime RÉEL J10 (US-J10-21, C1) : flag explicite au boot.
 *
 * `J10_EFFECT_HANDLERS=wired` au démarrage du process (API ou worker dédié)
 * injecte la fabrique de vrais handlers d'effets (`createRealEffectHandlersFactory`)
 * dans le `GenericWorkflowWorker` et positionne le flag `wired` — tant que le
 * flag n'est pas levé, l'activation d'un déploiement est refusée
 * (`422 RUNTIME_NOT_WIRED`) et le scheduler refuse de tirer (`trigger_blocked`
 * audité). Le garde-fou fail-closed existant (prod + stub → run `failed`/
 * `security`) reste en backstop et n'est PAS retiré.
 */

let wired = false;

export function isJ10EffectHandlersWired(): boolean {
  return wired;
}

export function setJ10EffectHandlersWired(value: boolean): void {
  wired = value;
}

/** Vrai quand le process courant doit câbler les vrais handlers (env au boot). */
export function j10EffectHandlersEnvWired(): boolean {
  return process.env.J10_EFFECT_HANDLERS === 'wired';
}

export interface NodeRuntimeContext {
  provider: string;
  model: string;
  systemPrompt?: string;
  agentInstanceId?: string;
  allowedTools: readonly string[];
}

/**
 * US-EZIM-G1-05 (Gate 1) : hook CI-only « protocole ». Quand la variable
 * `J10_E2E_FAKE_LLM_BASE_URL` est posée (job CI `j10-e2e-gate1-parcours` ONLY),
 * le `llmCaller` par défaut route les completions vers un faux serveur HTTP
 * local (`POST {baseUrl}/complete`, contrat `LlmCompleteResponse`) au lieu du
 * proxy BFF réel. Étiqueté « protocole » : cette preuve ne vaut PAS validation
 * provider réelle — la preuve opérateur staging avec vrai provider + Vault réel
 * reste consignée dans `GATE-1-PARCOURS-E2E.md`. Hors CI la variable est absente
 * et le proxy BFF (vault) est utilisé, sans changement de comportement.
 */
let fakeLlmHookWarned = false;

export function resolveDefaultLlmCaller(): LlmCallerPort {
  const fakeBaseUrl = process.env.J10_E2E_FAKE_LLM_BASE_URL;
  if (fakeBaseUrl) {
    if (!fakeLlmHookWarned) {
      fakeLlmHookWarned = true;
      logger.warn(`[J10 wiring] Hook E2E « protocole » ACTIF : llmCaller route vers ${fakeBaseUrl} (faux provider CI, US-EZIM-G1-05)`);
    }
    return {
      complete: async (_userId, req, signal) => {
        const res = await fetch(`${fakeBaseUrl}/complete`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(req),
          signal,
        });
        if (!res.ok) {
          // US-EZIM-G2-05 : propager le message d'erreur du body (faux provider
          // « fail » CI) pour que l'erreur soit lisible dans la Supervision.
          let detail = '';
          try {
            const errBody = (await res.json()) as { error?: { message?: string } };
            if (errBody.error?.message) detail = `: ${errBody.error.message}`;
          } catch {
            // body non JSON — message générique conservé
          }
          throw new Error(`fake llm HTTP ${res.status}${detail}`);
        }
        return (await res.json()) as LlmCompleteResponse;
      },
    };
  }
  return {
    complete: (userId, req, signal) => llmOrchestrationProxy.complete(userId, req, signal),
  };
}

export interface RealEffectHandlersFactoryDeps {
  store: WorkflowRuntimeStore;
  llmCaller?: LlmCallerPort;
  /** Port fetch borné injectable (E2E faux réseau) — défaut : fetcher réel DNS épinglé. */
  fetcher?: WebFetchPort;
}

function readSystemPrompt(node: ReleaseSnapshotNode): string | undefined {
  const config = (node.config ?? {}) as Record<string, unknown>;
  const value = config.systemPrompt;
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function resolveSnapshotNode(snapshot: ReleaseSnapshot, nodeId?: string): ReleaseSnapshotNode | null {
  const agentNodes = snapshot.nodes.filter((node) => (node.kind ?? 'agent') === 'agent');
  if (nodeId) {
    return snapshot.nodes.find((node) => node.nodeId === nodeId) ?? agentNodes[0] ?? null;
  }
  return agentNodes[0] ?? snapshot.nodes[0] ?? null;
}

async function resolveAgentInstanceId(nodeId: string | undefined, ownerUserId: string): Promise<string | undefined> {
  if (!nodeId) return undefined;
  try {
    const node = await WorkflowNodeV2.findOne({ _id: nodeId, ownerId: ownerUserId }).select('instanceId').lean();
    return node?.instanceId ? String(node.instanceId) : undefined;
  } catch {
    return undefined;
  }
}

async function loadRunSnapshot(
  store: WorkflowRuntimeStore,
  run: { releaseId: unknown; draftSnapshot?: unknown; workflowId: unknown },
): Promise<ReleaseSnapshot | null> {
  if (run.draftSnapshot !== undefined && run.draftSnapshot !== null) {
    const parsed = ReleaseSnapshotSchema.safeParse(run.draftSnapshot);
    if (parsed.success) return parsed.data;
  }
  if (run.releaseId) {
    const release = await store.findRelease((run.releaseId as { toHexString(): string }).toHexString());
    if (release) return release.snapshot as ReleaseSnapshot;
  }
  // Repli : run interactif sans snapshot figé → release du déploiement actif du workflow.
  const deploymentDoc = await WorkflowDeployment.findOne({
    workflowId: new mongoose.Types.ObjectId((run.workflowId as { toHexString(): string }).toHexString()),
  });
  if (deploymentDoc) {
    const deployment = toDeploymentContract(deploymentDoc);
    if (deployment.activeReleaseId) {
      const release = await store.findRelease(deployment.activeReleaseId);
      if (release) return release.snapshot as ReleaseSnapshot;
    }
  }
  return null;
}

/**
 * Fabrique PAR RUN de vrais handlers d'effets (US-J10-21 C1/C2) :
 * `ownerUserId`/`provider`/`model` résolus depuis le run (snapshot de release
 * ou `draftSnapshot` figé sur le run) et l'AgentInstance du nœud ;
 * `llmCaller` = proxy BFF `LLMOrchestrationProxy.complete` (zero-secret : jamais
 * de clé côté client ni dans les events) ; `allowedHosts` = allowlist web_fetch
 * du snapshot du run ; `workspace` = RunWorkspace du run. Le bundle porte le
 * `nodeContext` (systemPrompt + agentInstanceId) consommé par le worker pour
 * construire le transcript initial du nœud.
 */
export function createRealEffectHandlersFactory(
  deps: RealEffectHandlersFactoryDeps,
): (runId: string, workspace: RunWorkspace, context?: RunEffectContext, nodeId?: string) => Promise<EffectHandlersBundle> {
  const llmCaller: LlmCallerPort = deps.llmCaller ?? resolveDefaultLlmCaller();

  return async (runId, workspace, context, nodeId) => {
    const run = await deps.store.findRun(runId);
    if (!run) throw new Error(`run ${runId} introuvable`);
    const ownerUserId = run.ownerUserId.toHexString();
    const snapshot = await loadRunSnapshot(deps.store, run);
    if (!snapshot) throw new Error(`RUNTIME_NOT_RESOLVED: aucun snapshot (release ni draftSnapshot) pour le run ${runId}`);
    const node = resolveSnapshotNode(snapshot, nodeId);
    if (!node?.llm) {
      logger.warn('[J10 wiring] nœud agent sans llm dans le snapshot du run', { runId, nodeId });
      throw new Error(`RUNTIME_NOT_RESOLVED: aucun nœud agent avec llm dans le snapshot du run ${runId}`);
    }
    const agentInstanceId = await resolveAgentInstanceId(node.nodeId, ownerUserId);
    const systemPrompt = readSystemPrompt(node);
    const real = createRealAgentTurnEffectHandlers({
      runId,
      ownerUserId,
      provider: node.llm.provider,
      model: node.llm.model,
      workspace,
      llmCaller,
      allowedTool: 'web_fetch',
      allowedHosts: context?.allowedHosts,
      ...(deps.fetcher !== undefined ? { fetcher: deps.fetcher } : {}),
      ...(agentInstanceId !== undefined ? { agentInstanceId } : {}),
    });
    return {
      handlers: real.handlers,
      events: real.events,
      executedEffectKeys: real.executedEffectKeys,
      knownTools: real.knownTools,
      nodeContext: {
        provider: node.llm.provider,
        model: node.llm.model,
        ...(systemPrompt !== undefined ? { systemPrompt } : {}),
        ...(agentInstanceId !== undefined ? { agentInstanceId } : {}),
        allowedTools: real.knownTools,
      },
    };
  };
}

/**
 * Construit le transcript initial d'un nœud (US-J10-21 C2) : systemPrompt de
 * l'AgentInstance/nœud + entrées amont chaînées (contenu des artefacts, jamais
 * de chemin absolu) + liste des tools autorisés + `agentInstanceId`.
 */
export function buildNodeInitialTranscript(input: {
  systemPrompt?: string;
  agentInstanceId?: string;
  allowedTools: readonly string[];
  inputContents: { relativePath: string; sha256: string; content: string }[];
}): AgentTranscriptMessage[] {
  const messages: AgentTranscriptMessage[] = [];
  if (input.systemPrompt) {
    messages.push({ role: 'system', content: input.systemPrompt });
  }
  const parts: string[] = [];
  for (const artifact of input.inputContents) {
    parts.push(`[artifact ${artifact.relativePath} sha256:${artifact.sha256}]\n${artifact.content}`);
  }
  parts.push(`Outils autorisés: ${input.allowedTools.join(', ') || '(aucun)'}`);
  if (input.agentInstanceId) parts.push(`agentInstanceId: ${input.agentInstanceId}`);
  messages.push({ role: 'user', content: parts.join('\n\n') });
  return messages;
}
