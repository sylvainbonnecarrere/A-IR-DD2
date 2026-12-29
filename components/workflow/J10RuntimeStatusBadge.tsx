/**
 * @file components/workflow/J10RuntimeStatusBadge.tsx
 * @description Bandeau global d'état du runtime J10 (US-EZIM-G1-04 — Gate 1),
 *   rattaché au statut RÉEL du backend (`GET /api/j10/runtime/status`, store
 *   `useJ10RuntimeStatusStore`, poll 30 s + focus) :
 *   - `Simulation` (handlers stub — gris/ambre) : « Ce processus exécute des
 *     handlers stub — aucune automatisation réelle » ;
 *   - `Runtime prêt` (wired + prérequis OK — vert) : « Runtime réel câblé (wired) » ;
 *   - `Runtime bloqué` (wired mais prérequis KO — rouge) + cause courte ;
 *   - `Statut runtime inconnu` (backend injoignable / jamais interrogé — gris) ;
 *   - dernier statut connu mais fetch KO → marqué « périmé ».
 *
 * Lien « Préparer le runtime » → panneau `J10RuntimePreparePanel` (doc 3 modes +
 * `runtime:check`). Mode invité : AUCUN badge (aucune route j10 en invité).
 * Accessibilité : `role="status"` + `aria-live="polite"`, testid
 * `j10-runtime-status-badge`.
 */

import React, { useState } from 'react';

import { useLocalization } from '../../hooks/useLocalization';

import { useJ10RuntimeStatusPolling, useJ10RuntimeStatusStore } from '../../hooks/useJ10RuntimeStatus';

import { readStoredAuthDataForSession } from '../../utils/authSessionService';

import type { J10RuntimeStatus } from '../../services/j10RuntimeService';

import { J10RuntimePreparePanel } from './J10RuntimePreparePanel';

type BadgeTone = 'simulation' | 'ready' | 'blocked' | 'unknown';

const TONE_CLASSES: Record<BadgeTone, string> = {
  simulation: 'border-amber-400/50 bg-amber-950/70 text-amber-300',
  ready: 'border-emerald-400/50 bg-emerald-950/70 text-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.35)]',
  blocked: 'border-red-400/50 bg-red-950/70 text-red-300 shadow-[0_0_10px_rgba(248,113,113,0.35)]',
  unknown: 'border-gray-500/50 bg-gray-800/70 text-gray-400',
};

type TranslateFn = (
  key: string,
  fallbackOrParams?: string | Record<string, string | number>,
  params?: Record<string, string | number>,
) => string;

function causeLabel(t: TranslateFn, status: J10RuntimeStatus, cause: string): string {
  if (cause === 'MONGO_VERSION_UNSUPPORTED') {
    // Seuil exposé par le backend (7 en prod/dedicated, 6 en local/embedded) —
    // le libellé i18n interpole {min} ; repli 7.0 si le champ manque (contrat ancien).
    const min = typeof status.mongoMinimumMajor === 'number' ? status.mongoMinimumMajor : 7;
    const base = t(`j10_runtime_cause_${cause}`, 'Mongo < {min}.0', { min });
    return status.mongoVersion ? `${base} (${status.mongoVersion})` : base;
  }
  return t(`j10_runtime_cause_${cause}`, cause);
}

export const J10RuntimeStatusBadge: React.FC = () => {
  const { t } = useLocalization();
  useJ10RuntimeStatusPolling();

  const status = useJ10RuntimeStatusStore((state) => state.status);
  const freshness = useJ10RuntimeStatusStore((state) => state.freshness);
  const [prepareOpen, setPrepareOpen] = useState(false);

  // Mode invité : aucun badge (aucune route j10 en invité) — même règle que
  // `WorkflowPilotageControls`.
  if (!readStoredAuthDataForSession()?.accessToken) {
    return null;
  }

  const tone: BadgeTone = status ? (status.status as BadgeTone) : 'unknown';
  const label = status ? t(`j10_runtime_badge_${status.status}`, status.label) : t('j10_runtime_badge_unknown', 'Statut runtime inconnu');
  const staleSuffix = status && freshness === 'stale' ? ` — ${t('j10_runtime_badge_stale', 'statut périmé')}` : '';
  const causes =
    status && status.status === 'blocked' && status.causes.length > 0
      ? ` — ${status.causes.map((cause) => causeLabel(t, status, cause)).join(', ')}`
      : '';
  const hint =
    status?.status === 'simulation'
      ? t('j10_runtime_hint_simulation', 'Ce processus exécute des handlers stub — aucune automatisation réelle')
      : status?.status === 'ready'
        ? t('j10_runtime_hint_ready', 'Runtime réel câblé (wired)')
        : undefined;

  return (
    <span className="relative inline-flex items-center gap-2">
      <span
        role="status"
        aria-live="polite"
        aria-label={t('j10_runtime_badge_aria', 'État du runtime J10')}
        data-testid="j10-runtime-status-badge"
        data-status={tone}
        data-freshness={freshness}
        title={hint}
        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONE_CLASSES[tone]}`}
      >
        {label}
        {causes}
        {staleSuffix}
      </span>
      <button
        type="button"
        onClick={() => setPrepareOpen((open) => !open)}
        aria-expanded={prepareOpen}
        data-testid="j10-runtime-prepare-open"
        className="rounded-full border border-gray-600 bg-gray-800/70 px-2 py-0.5 text-[10px] font-semibold text-gray-300 hover:bg-gray-700"
      >
        {t('j10_runtime_prepare_open', 'Préparer le runtime')}
      </button>
      {prepareOpen ? <J10RuntimePreparePanel onClose={() => setPrepareOpen(false)} /> : null}
    </span>
  );
};

export default J10RuntimeStatusBadge;
