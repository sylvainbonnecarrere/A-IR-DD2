/**
 * @file components/workflow/RuntimeNodeOverlay.tsx
 * @description Overlay runtime d'un nœud du canvas (US-J10-09/10 — ARC-1 #21/#27) :
 *   badge statut/stage du run actif pour CE nœud, lu dans `useJ10RunOverlayStore`
 *   (keyed `runId` + `nodeId`, dé-dup `seq`). Composant purement présentationnel —
 *   aucune logique runtime/métier (V2AgentNode reste inchangé côté logique).
 *
 * Rendu 100 % texte React (échappé) — aucun HTML dynamique, donc hors périmètre
 * du gate sanitized-render ; les champs affichés sont la whitelist du store
 * (status/stage/seq, chaînes tronquées à 200 caractères côté store).
 */

import React, { memo } from 'react';

import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';

interface RuntimeNodeOverlayProps {
  nodeId: string;
}

const STATUS_LABELS: Record<string, string> = {
  queued: 'En file',
  running: 'En cours',
  waiting_human: 'Attente humaine',
  blocked: 'Bloqué',
  completed: 'Terminé',
  failed: 'Échoué',
  cancelled: 'Annulé',
  timed_out: 'Délai dépassé',
  quarantined: 'Quarantaine',
};

const RuntimeNodeOverlay: React.FC<RuntimeNodeOverlayProps> = ({ nodeId }) => {
  const overlay = useJ10RunOverlayStore((state) => {
    const runId = state.activeRunId;
    if (!runId) return undefined;
    return state.runs[runId]?.nodes[nodeId];
  });

  if (!overlay || (overlay.status === null && overlay.stage === null)) {
    return null;
  }

  const statusLabel = overlay.status ? (STATUS_LABELS[overlay.status] ?? overlay.status) : null;

  return (
    <div
      data-testid={`runtime-node-overlay-${nodeId}`}
      className="pointer-events-none absolute -top-2 right-2 z-10 flex items-center gap-1 rounded-full border border-cyan-400/40 bg-slate-950/80 px-2 py-0.5 text-[10px] text-cyan-200 shadow-[0_0_8px_rgba(34,211,238,0.35)]"
    >
      {statusLabel && <span data-testid={`runtime-node-status-${nodeId}`}>{statusLabel}</span>}
      {overlay.stage && <span className="text-cyan-300/80">{overlay.stage}</span>}
    </div>
  );
};

export default memo(RuntimeNodeOverlay);
