/**
 * @file stores/useJ10RunOverlayStore.ts
 * @description Store Zustand de l'overlay runtime J10 (US-J10-09/10 — ARC-1 #8/#21/#27)
 * @domain J10-RUNTIME — overlay par nœud, keyed `runId` + `nodeId`
 *
 * Contrat :
 * - `applyEvent(envelope)` : consomme un `runtime:event` (`run:progressed` etc.) reçu du socket —
 *   dé-dup par `seq` strictement croissant par run (un event rejoué/reçu 2× est ignoré) ;
 * - `hydrateRun(runId, events)` : reconstitution après reconnexion socket via
 *   `GET /api/j10/runs/:runId` (events séquencés `seq`) — replay idempotent grâce au même dé-dup ;
 * - `getNodeState(runId, nodeId)` : statut/stage/dernier seq pour un nœud du canvas ;
 * - aucun payload brut stocké tel quel : seuls les champs whitelistés (status/stage/nodeId/seq) le sont.
 */

import { create } from 'zustand';

import type { RuntimeEventEnvelope, RuntimeEventPayloadKey } from '../types/runtimeEvent.generated';

export type J10NodeRuntimeStatus =
  'queued' | 'running' | 'waiting_human' | 'blocked' | 'completed' | 'failed' | 'cancelled' | 'timed_out' | 'quarantined' | string;

export interface J10NodeOverlayState {
  status: J10NodeRuntimeStatus | null;
  stage: string | null;
  /** Code d'erreur whitelisté (payload `errorCode`) — badge `failed` (US-J10-10). */
  errorCode: string | null;
  /** Message whitelisté (payload `message`) — tooltip lisible (US-J10-10). */
  message: string | null;
  lastSeq: number;
}

export interface J10RunOverlayState {
  /** Dernier seq appliqué par run — dé-dup fail-closed (seq <= lastSeq ignoré). */
  lastSeq: number;
  /** Par nodeId → état overlay du nœud. */
  nodes: Record<string, J10NodeOverlayState>;
  /** Statut global du run (payload.status des events run:*). */
  runStatus: J10NodeRuntimeStatus | null;
}

interface J10RunOverlayStoreState {
  runs: Record<string, J10RunOverlayState>;
  /** Run actuellement supervisé (badges affichés sur le canvas). */
  activeRunId: string | null;
  setActiveRunId: (runId: string | null) => void;
  applyEvent: (event: RuntimeEventEnvelope) => boolean;
  hydrateRun: (runId: string, events: { seq: number; type: string; payload: Record<string, unknown> }[]) => number;
  clearRun: (runId: string) => void;
  resetAll: () => void;
}

const PAYLOAD_KEYS: ReadonlySet<string> = new Set<RuntimeEventPayloadKey>([
  'status',
  'stage',
  'progress',
  'message',
  'attempt',
  'retryAfterMs',
  'errorCode',
  'durationMs',
  'resultCount',
  'agentId',
  'workflowId',
  'runId',
  'taskId',
  'seq',
  'nodeId',
  'lockHeld',
  'reason',
  'operationId',
  'recoveryAttemptCount',
  'newRunId',
]);

function readPayloadString(payload: Record<string, unknown>, key: RuntimeEventPayloadKey): string | null {
  if (!PAYLOAD_KEYS.has(key)) return null;
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null;
}

function readPayloadSeq(payload: Record<string, unknown>): number | null {
  const value = payload.seq;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function emptyRunState(): J10RunOverlayState {
  return { lastSeq: 0, nodes: {}, runStatus: null };
}

/**
 * Applique un event runtime au store. Retourne `true` si l'event a été appliqué
 * (nouveau seq), `false` s'il a été ignoré (dé-dup seq, type non run, envelope sans seq valide).
 */
function applyEventToState(state: J10RunOverlayStoreState, event: RuntimeEventEnvelope): boolean {
  if (event.aggregateType !== 'run') {
    return false;
  }
  const runId = event.aggregateId;
  const seq = readPayloadSeq(event.payload);
  if (seq === null) {
    return false;
  }
  const run = state.runs[runId] ?? emptyRunState();
  if (seq <= run.lastSeq) {
    // Déjà appliqué (rejeu socket / reconstitution) — idempotent.
    return false;
  }
  const nodeId = readPayloadString(event.payload, 'nodeId');
  const status = readPayloadString(event.payload, 'status');
  const stage = readPayloadString(event.payload, 'stage');
  const errorCode = readPayloadString(event.payload, 'errorCode');
  const message = readPayloadString(event.payload, 'message');

  const nextNodes = { ...run.nodes };
  if (nodeId) {
    nextNodes[nodeId] = {
      status: status ?? nextNodes[nodeId]?.status ?? null,
      stage: stage ?? nextNodes[nodeId]?.stage ?? null,
      errorCode: errorCode ?? nextNodes[nodeId]?.errorCode ?? null,
      message: message ?? nextNodes[nodeId]?.message ?? null,
      lastSeq: seq,
    };
  }
  state.runs[runId] = {
    lastSeq: seq,
    nodes: nextNodes,
    runStatus: status ?? run.runStatus,
  };
  return true;
}

export const useJ10RunOverlayStore = create<J10RunOverlayStoreState>((set, get) => ({
  runs: {},
  activeRunId: null,

  setActiveRunId: (runId) => {
    if (get().activeRunId === runId) return;
    set({ activeRunId: runId });
  },

  applyEvent: (event) => {
    let applied = false;
    set((state) => {
      const next: J10RunOverlayStoreState = { ...state, runs: { ...state.runs } };
      applied = applyEventToState(next, event);
      return applied ? next : state;
    });
    return applied;
  },

  hydrateRun: (runId, events) => {
    let applied = 0;
    set((state) => {
      const next: J10RunOverlayStoreState = { ...state, runs: { ...state.runs } };
      for (const event of events) {
        if (
          applyEventToState(next, {
            id: `hydrate-${runId}-${event.seq}`,
            type: event.type as RuntimeEventEnvelope['type'],
            version: 1,
            aggregateType: 'run',
            aggregateId: runId,
            workspaceId: '00000000000000000000000000',
            occurredAt: new Date().toISOString(),
            payload: event.payload,
          })
        ) {
          applied += 1;
        }
      }
      return next;
    });
    return applied;
  },

  clearRun: (runId) => {
    set((state) => {
      if (!(runId in state.runs)) return state;
      const runs = { ...state.runs };
      delete runs[runId];
      return { ...state, runs };
    });
  },

  resetAll: () => {
    set({ runs: {}, activeRunId: null });
  },
}));

/** Sélecteur : état overlay d'un nœud pour un run donné (undefined si aucun event). */
export function getNodeOverlayState(runId: string, nodeId: string): J10NodeOverlayState | undefined {
  return useJ10RunOverlayStore.getState().runs[runId]?.nodes[nodeId];
}

export function getRunOverlayState(runId: string): J10RunOverlayState | undefined {
  return useJ10RunOverlayStore.getState().runs[runId];
}
