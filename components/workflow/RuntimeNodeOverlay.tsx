/**
 * @file components/workflow/RuntimeNodeOverlay.tsx
 * @description Overlay runtime d'un nœud du canvas (US-J10-09/10 — ARC-1 #21/#27) :
 *   badges par nœud/run lus dans `useJ10RunOverlayStore` (keyed `runId` + `nodeId`,
 *   dé-dup `seq`) — `queued`, `running` (+ stage courant), `waiting_human` (mise en
 *   évidence + action de décision), `failed` (+ `errorCode`), `completed`, etc.
 *   Composant purement présentationnel — aucune logique runtime/métier dans
 *   V2AgentNode (inchangé, grep vérifié).
 *
 * Action `waiting_human` (US-J10-10) : panneau de décision approve/reject (+ input
 * optionnel) → `POST /api/j10/runs/:runId/human-input` ; erreur 409/422 affichée
 * lisiblement ; après réponse, l'overlay se met à jour via l'event socket suivant
 * (`run:progressed`) ou immédiatement par reconstitution REST (`hydrateRun`, dé-dup seq).
 *
 * Rendu 100 % texte React (échappé) — tout payload affiché passe par le wrapper
 * DOMPurify `sanitizeHtml` (aucun HTML dynamique, hors périmètre du gate
 * sanitized-render) ; les champs affichés sont la whitelist du store ( chaînes
 * tronquées à 200 caractères côté store).
 */

import React, { memo, useState } from 'react';

import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import { sanitizeHtml } from '../../utils/sanitizeHtml';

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

/** Classes néon par statut (design Blur — badge lisible sur canvas sombre). */
const STATUS_BADGE_CLASSES: Record<string, string> = {
  queued: 'border-slate-400/40 bg-slate-950/80 text-slate-300 shadow-[0_0_6px_rgba(148,163,184,0.25)]',
  running: 'border-cyan-400/50 bg-slate-950/80 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.45)] animate-pulse',
  waiting_human: 'border-amber-400/70 bg-amber-950/80 text-amber-200 font-semibold shadow-[0_0_14px_rgba(251,191,36,0.55)] animate-pulse',
  blocked: 'border-orange-400/50 bg-slate-950/80 text-orange-200 shadow-[0_0_8px_rgba(251,146,60,0.4)]',
  completed: 'border-emerald-400/50 bg-slate-950/80 text-emerald-200 shadow-[0_0_8px_rgba(52,211,153,0.4)]',
  failed: 'border-red-500/60 bg-red-950/80 text-red-200 shadow-[0_0_10px_rgba(239,68,68,0.5)]',
  cancelled: 'border-slate-500/40 bg-slate-950/80 text-slate-400 shadow-none',
  timed_out: 'border-red-400/50 bg-slate-950/80 text-red-300 shadow-[0_0_8px_rgba(248,113,113,0.35)]',
  quarantined: 'border-fuchsia-500/50 bg-slate-950/80 text-fuchsia-200 shadow-[0_0_8px_rgba(217,70,239,0.4)]',
};

const DEFAULT_BADGE_CLASSES = 'border-cyan-400/40 bg-slate-950/80 text-cyan-200 shadow-[0_0_8px_rgba(34,211,238,0.35)]';

/** Tout payload affiché passe par le wrapper DOMPurify (texte sans balise). */
function cleanText(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = sanitizeHtml(value).trim();
  return cleaned.length > 0 ? cleaned : null;
}

interface HumanDecisionPanelProps {
  runId: string;
  onClose: () => void;
}

/**
 * Panneau de décision `waiting_human` (US-J10-10) : approve/reject + input
 * optionnel → `POST /api/j10/runs/:runId/human-input`. Les erreurs 409/422 (et
 * autres) sont affichées lisiblement ; en cas de succès, reconstitution REST
 * immédiate (l'event socket suivra de toute façon).
 */
const HumanDecisionPanel: React.FC<HumanDecisionPanelProps> = ({ runId, onClose }) => {
  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState<null | 'approve' | 'reject'>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (decision: 'approve' | 'reject') => {
    setSubmitting(decision);
    setError(null);
    const trimmed = input.trim();
    const result = await j10RuntimeService.submitHumanInput(runId, {
      decision,
      ...(trimmed.length > 0 ? { input: trimmed.slice(0, 4000) } : {}),
    });
    setSubmitting(null);
    if (!result.ok) {
      // 409 RUN_NOT_WAITING_HUMAN / 422 INVALID_BODY / 401 / 403 — affiché tel quel (whitelisté serveur).
      const failure = result as Extract<typeof result, { ok: false }>;
      setError(
        cleanText(`${failure.kind}${failure.code ? ` (${failure.code})` : ''}${failure.message ? `: ${failure.message}` : ''}`) ?? 'Erreur',
      );
      return;
    }
    // Succès : reconstitution REST immédiate (dé-dup seq côté store) ; l'overlay
    // se met aussi à jour via l'event socket `run:progressed` suivant.
    const refreshed = await j10RuntimeService.getRun(runId);
    if (refreshed.ok && Array.isArray(refreshed.data.events)) {
      useJ10RunOverlayStore.getState().hydrateRun(runId, refreshed.data.events);
    }
    onClose();
  };

  return (
    <div
      data-testid={`human-decision-panel-${runId}`}
      className="pointer-events-auto absolute right-0 top-5 z-20 w-56 rounded-lg border border-amber-400/50 bg-slate-950/95 p-2 shadow-[0_0_16px_rgba(251,191,36,0.35)]"
    >
      <p className="mb-1 text-[10px] font-semibold text-amber-200">Décision requise</p>
      <textarea
        data-testid={`human-decision-input-${runId}`}
        className="mb-2 h-12 w-full resize-none rounded border border-slate-700 bg-slate-900 p-1 text-[10px] text-slate-200"
        placeholder="Instruction optionnelle…"
        value={input}
        onChange={(event) => setInput(event.target.value)}
        maxLength={4000}
      />
      <div className="flex gap-1">
        <button
          type="button"
          data-testid={`human-decision-approve-${runId}`}
          disabled={submitting !== null}
          onClick={() => void submit('approve')}
          className="flex-1 rounded bg-emerald-500/80 px-1 py-0.5 text-[10px] font-semibold text-emerald-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          {submitting === 'approve' ? '…' : 'Approuver'}
        </button>
        <button
          type="button"
          data-testid={`human-decision-reject-${runId}`}
          disabled={submitting !== null}
          onClick={() => void submit('reject')}
          className="flex-1 rounded bg-red-500/80 px-1 py-0.5 text-[10px] font-semibold text-red-950 hover:bg-red-400 disabled:opacity-50"
        >
          {submitting === 'reject' ? '…' : 'Rejeter'}
        </button>
      </div>
      {error && (
        <p data-testid={`human-decision-error-${runId}`} className="mt-1 text-[10px] text-red-300">
          {error}
        </p>
      )}
    </div>
  );
};

const RuntimeNodeOverlay: React.FC<RuntimeNodeOverlayProps> = ({ nodeId }) => {
  const runId = useJ10RunOverlayStore((state) => state.activeRunId);
  const overlay = useJ10RunOverlayStore((state) => (state.activeRunId ? state.runs[state.activeRunId]?.nodes[nodeId] : undefined));
  const [panelOpen, setPanelOpen] = useState(false);

  if (!runId || !overlay || (overlay.status === null && overlay.stage === null)) {
    return null;
  }

  const statusLabel = overlay.status ? (STATUS_LABELS[overlay.status] ?? overlay.status) : null;
  const badgeClasses = (overlay.status && STATUS_BADGE_CLASSES[overlay.status]) || DEFAULT_BADGE_CLASSES;
  const isWaitingHuman = overlay.status === 'waiting_human';
  const isFailed = overlay.status === 'failed';

  // Tooltip lisible depuis le payload whitelisté (message / errorCode), sanitizé DOMPurify.
  const tooltipParts = [cleanText(overlay.message), isFailed ? cleanText(overlay.errorCode) : null].filter(Boolean);
  const tooltip = tooltipParts.length > 0 ? tooltipParts.join(' — ') : undefined;

  return (
    <div
      data-testid={`runtime-node-overlay-${nodeId}`}
      title={tooltip}
      className={`pointer-events-none absolute -top-2 right-2 z-10 flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${badgeClasses}`}
    >
      {statusLabel && <span data-testid={`runtime-node-status-${nodeId}`}>{statusLabel}</span>}
      {overlay.stage && <span className="opacity-80">{cleanText(overlay.stage)}</span>}
      {isFailed && overlay.errorCode && (
        <span data-testid={`runtime-node-error-${nodeId}`} className="font-mono opacity-90">
          {cleanText(overlay.errorCode)}
        </span>
      )}
      {isWaitingHuman && (
        <button
          type="button"
          data-testid={`runtime-node-decide-${nodeId}`}
          className="pointer-events-auto ml-1 rounded-full border border-amber-300/70 bg-amber-400/20 px-1.5 py-0 text-[9px] font-bold text-amber-100 hover:bg-amber-400/40"
          onClick={() => setPanelOpen((open) => !open)}
        >
          Décider
        </button>
      )}
      {isWaitingHuman && panelOpen && <HumanDecisionPanel runId={runId} onClose={() => setPanelOpen(false)} />}
    </div>
  );
};

export default memo(RuntimeNodeOverlay);
