/**
 * @file components/workflow/J10RunSupervisionPanel.tsx
 * @description US-EZIM-G2-01 (Gate 2) — Supervision fidèle d'un run historique :
 *   - badge release EXACTE du run : « release active » quand `run.releaseId` =
 *     `deployment.activeReleaseId`, sinon « release <hash court> (historique) » ;
 *     run interactif (sans release) → badge « brouillon » ;
 *   - bloc par nœud du graphe V2 de la release figée (section REPLIABLE DANS LE
 *     FLUX — règle A2, jamais d'overlay absolu) : nom, état, I/O résumés,
 *     artefacts `ArtifactRef` cliquables (résolver existant), durée, erreur lisible.
 *
 * Lecture SEULE — aucune ré-exécution depuis la trace. Tout payload affiché
 * passe par le wrapper DOMPurify `sanitizeHtml` (texte sans balise).
 * i18n ×6 via `useLocalization`.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { RefreshCwIcon } from '../Icons';

import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { j10RuntimeService, type J10FrozenRelease, type J10RunNodeTrace, type J10RunArtifact } from '../../services/j10RuntimeService';
import { getArtifactMimeType, getArtifactPath, getArtifactSize } from '../../types/workflow/artifactRef.contract';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { useLocalization } from '../../hooks/useLocalization';
import { useNotificationsOptional } from '../../contexts/NotificationContext';

/** Tout payload affiché passe par le wrapper DOMPurify (texte sans balise). */
function cleanText(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = sanitizeHtml(value).trim();
  return cleaned.length > 0 ? cleaned : null;
}

const NODE_STATUS_LABELS: Record<string, string> = {
  running: 'en cours',
  completed: 'terminé',
  failed: 'échoué',
};

interface J10RunSupervisionPanelProps {
  runId: string;
  workflowId: string;
}

export const J10RunSupervisionPanel: React.FC<J10RunSupervisionPanelProps> = ({ runId, workflowId }) => {
  const { t } = useLocalization();
  const notify = useNotificationsOptional();

  const [release, setRelease] = useState<J10FrozenRelease | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [activeReleaseId, setActiveReleaseId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<J10RunNodeTrace[]>([]);
  const [artifacts, setArtifacts] = useState<J10RunArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nodesExpanded, setNodesExpanded] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [replayedFrom, setReplayedFrom] = useState<{ runId: string; hash?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [runResult, traceResult, deploymentResult, artifactsResult] = await Promise.all([
      j10RuntimeService.getRun(runId),
      j10RuntimeService.getRunTrace(runId),
      j10RuntimeService.getDeployment(workflowId),
      j10RuntimeService.listRunArtifacts(runId),
    ]);
    if (!runResult.ok) {
      const failure = runResult as Extract<typeof runResult, { ok: false }>;
      setError(cleanText(`${failure.kind}${failure.code ? ` (${failure.code})` : ''}`) ?? 'Erreur');
      setLoading(false);
      return;
    }
    setRelease(runResult.data.release ?? null);
    setReleaseId(runResult.data.releaseId ?? null);
    if (deploymentResult.ok && deploymentResult.data.deployment) {
      setActiveReleaseId(deploymentResult.data.deployment.activeReleaseId);
    }
    if (traceResult.ok && Array.isArray(traceResult.data.nodes)) {
      setNodes(traceResult.data.nodes);
    }
    if (artifactsResult.ok) {
      setArtifacts(artifactsResult.data.artifacts);
    }
    setLoading(false);
  }, [runId, workflowId]);

  useEffect(() => {
    void load();
  }, [load]);

  // US-EZIM-G2-02 : « Rejouer à l'identique » sur un run historique (release non active).
  // → replayRun → nouveau run ouvert en Supervision, badge « rejoué de <runId> ».
  const handleReplay = useCallback(async () => {
    if (replaying) return;
    setReplaying(true);
    setError(null);
    const result = await j10RuntimeService.replayRun(runId);
    setReplaying(false);
    if (!result.ok) {
      const failure = result as Extract<typeof result, { ok: false }>;
      setError(
        cleanText(`${failure.kind}${failure.code ? ` (${failure.code})` : ''}${failure.message ? `: ${failure.message}` : ''}`) ?? 'Erreur',
      );
      return;
    }
    const shortHash = release?.contentHash?.slice(0, 8);
    setReplayedFrom({ runId: result.data.replayOf, ...(shortHash ? { hash: shortHash } : {}) });
    useJ10RunOverlayStore.getState().setActiveRunId(result.data.runId);
    notify?.addNotification({
      type: 'success',
      title: t('workflow.j10.supervisionReplayIdenticalDone', 'Run rejoué'),
      message: t('workflow.j10.supervisionReplayIdenticalDoneMessage', 'Le run a été rejoué à l’identique depuis la release figée.'),
      duration: 3000,
    });
  }, [runId, replaying, release, t, notify]);

  // Badge release : active vs historique vs brouillon.
  const releaseBadge = useMemo(() => {
    if (!releaseId) {
      return {
        key: 'workflow.j10.releaseBadgeDraft',
        fallback: 'Run interactif (brouillon)',
        tone: 'slate' as const,
      };
    }
    if (activeReleaseId && releaseId === activeReleaseId) {
      return {
        key: 'workflow.j10.releaseBadgeActive',
        fallback: 'release active',
        tone: 'cyan' as const,
      };
    }
    const shortHash = release?.contentHash?.slice(0, 8) ?? releaseId.slice(0, 8);
    return {
      key: 'workflow.j10.releaseBadgeHistorical',
      fallback: `release ${shortHash} (historique)`,
      tone: 'amber' as const,
      hash: shortHash,
    };
  }, [releaseId, activeReleaseId, release]);

  const toneClasses: Record<string, string> = {
    slate: 'border-slate-400/40 bg-slate-900/70 text-slate-300',
    cyan: 'border-cyan-400/40 bg-cyan-950/70 text-cyan-200',
    amber: 'border-amber-400/40 bg-amber-950/70 text-amber-200',
  };

  // Artefacts par nœud : les artefacts du run sont globaux, on les affiche dans
  // la section nœuds repliable avec leur chemin relatif.
  const artifactsByNode = useMemo(() => {
    const map = new Map<string, J10RunArtifact[]>();
    for (const artifact of artifacts) {
      const path = getArtifactPath(artifact);
      // Heuristique : les artefacts de nœud sont sous `output/nodes/<nodeId>/`.
      const match = path.match(/^output\/nodes\/([^/]+)\//);
      const nodeId = match?.[1];
      if (nodeId) {
        const list = map.get(nodeId) ?? [];
        list.push(artifact);
        map.set(nodeId, list);
      }
    }
    return map;
  }, [artifacts]);

  if (loading) {
    return (
      <div data-testid="j10-run-supervision-panel" className="px-1 py-2 text-xs text-slate-400">
        {t('workflow.j10.supervisionLoading', 'Chargement de la supervision…')}
      </div>
    );
  }

  if (error) {
    return (
      <div data-testid="j10-run-supervision-panel" className="px-1 py-2 text-xs text-red-300">
        {error}
      </div>
    );
  }

  return (
    <div data-testid="j10-run-supervision-panel" className="mt-1 border-t border-slate-800 px-1 pt-1">
      {/* Badge release exacte du run */}
      <div className="mb-1">
        <span
          data-testid="j10-run-release-badge"
          data-release-tone={releaseBadge.tone}
          className={`inline-block rounded-full border px-2 py-0.5 text-[10px] ${toneClasses[releaseBadge.tone]}`}
        >
          {releaseBadge.hash
            ? t('workflow.j10.releaseBadgeHistorical', `release ${releaseBadge.hash} (historique)`)
            : t(releaseBadge.key, releaseBadge.fallback)}
        </span>
        {release && (
          <span className="ml-2 text-[10px] text-slate-500">
            {t('workflow.j10.releaseVersion', 'v{version}', { version: release.version })}
          </span>
        )}
      </div>

      {/* US-EZIM-G2-02 : bouton « Rejouer à l'identique » sur un run historique
          (release non active). Action de run dans le flux — pas d'overlay. */}
      {releaseId && activeReleaseId !== releaseId && (
        <div className="mb-1 flex items-center gap-2">
          <button
            type="button"
            data-testid={`j10-run-replay-identical-${runId}`}
            onClick={() => void handleReplay()}
            disabled={replaying}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors duration-200 disabled:cursor-not-allowed disabled:bg-gray-600"
            title={t('workflow.j10.supervisionReplayIdenticalTitle', "Rejouer à l'identique : même release figée, nouveau runId")}
          >
            <RefreshCwIcon className="w-3 h-3" />
            {replaying
              ? t('workflow.j10.supervisionReplaying', 'Rejeu…')
              : t('workflow.j10.supervisionReplayIdentical', "Rejouer à l'identique")}
          </button>
          {replayedFrom && (
            <span
              data-testid="j10-run-replayed-from-badge"
              className="inline-block rounded-full border border-indigo-400/40 bg-indigo-950/70 px-2 py-0.5 text-[10px] text-indigo-200"
            >
              {t('workflow.j10.supervisionReplayedFrom', 'rejoué de {runId}', { runId: replayedFrom.runId.slice(-8) })}
              {replayedFrom.hash && ` (release ${replayedFrom.hash})`}
            </span>
          )}
        </div>
      )}

      {/* Section repliable : détail par nœud (règle A2 — dans le flux, pas d'overlay) */}
      <div data-testid="j10-run-nodes-section" className="mt-1">
        <button
          type="button"
          data-testid="j10-run-nodes-toggle"
          aria-expanded={nodesExpanded}
          onClick={() => setNodesExpanded((current) => !current)}
          className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left text-[10px] font-semibold text-slate-300 hover:bg-slate-800"
        >
          <span>{t('workflow.j10.nodesTitle', 'Détail par nœud')}</span>
          <span aria-hidden="true">{nodesExpanded ? '▲' : '▼'}</span>
        </button>
        {nodesExpanded && (
          <div data-testid="j10-run-nodes-panel" className="mt-1">
            {nodes.length === 0 ? (
              <p className="px-1 text-xs text-slate-400">{t('workflow.j10.nodesEmpty', 'Aucun nœud tracé.')}</p>
            ) : (
              <ul className="max-h-48 overflow-y-auto">
                {nodes.map((node) => {
                  const nodeArtifacts = artifactsByNode.get(node.nodeId) ?? [];
                  const rawNodeName = release?.snapshot?.nodes?.find((n) => n.nodeId === node.nodeId)?.name;
                  const nodeName = typeof rawNodeName === 'string' ? rawNodeName : node.nodeId;
                  return (
                    <li
                      key={node.nodeId}
                      data-testid={`j10-run-node-${node.nodeId}`}
                      className="rounded px-2 py-1 text-xs hover:bg-slate-800"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-200">{cleanText(nodeName) ?? node.nodeId}</span>
                        {node.status && (
                          <span
                            data-testid={`j10-run-node-status-${node.nodeId}`}
                            className={`text-[10px] ${node.status === 'failed' ? 'text-red-300' : node.status === 'completed' ? 'text-emerald-300' : 'text-cyan-300'}`}
                          >
                            {t(`workflow.j10.nodeStatus_${node.status}`, NODE_STATUS_LABELS[node.status] ?? node.status)}
                          </span>
                        )}
                        {node.durationMs > 0 && (
                          <span className="text-[10px] text-slate-500">
                            {t('workflow.j10.nodeDuration', '{ms} ms', { ms: node.durationMs })}
                          </span>
                        )}
                      </div>
                      {(node.tokensIn > 0 || node.tokensOut > 0 || node.costUsd > 0) && (
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {node.tokensIn > 0 && <span className="mr-2">↑{node.tokensIn}</span>}
                          {node.tokensOut > 0 && <span className="mr-2">↓{node.tokensOut}</span>}
                          {node.costUsd > 0 && <span>${node.costUsd.toFixed(4)}</span>}
                        </div>
                      )}
                      {node.error && (
                        <div data-testid={`j10-run-node-error-${node.nodeId}`} className="mt-0.5 text-[10px] text-red-300">
                          {cleanText(node.error.message) ?? t('workflow.j10.nodeErrorGeneric', 'Erreur nœud')}
                          {node.error.errorClass && <span className="ml-1 font-mono opacity-80">({cleanText(node.error.errorClass)})</span>}
                        </div>
                      )}
                      {nodeArtifacts.length > 0 && (
                        <div className="mt-0.5">
                          {nodeArtifacts.map((artifact) => {
                            const artifactPath = getArtifactPath(artifact);
                            const size = getArtifactSize(artifact);
                            return (
                              <div
                                key={artifact.sha256}
                                data-testid={`j10-run-node-artifact-${node.nodeId}-${artifact.sha256.slice(0, 8)}`}
                                className="flex items-center gap-2 py-0.5 font-mono text-[10px] text-slate-400"
                              >
                                <span className="truncate">{cleanText(artifactPath)}</span>
                                <span className="text-slate-500">{getArtifactMimeType(artifact) ?? 'file'}</span>
                                <span>{size !== undefined ? `${size} B` : '—'}</span>
                                <span>{artifact.sha256.slice(0, 8)}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default J10RunSupervisionPanel;
