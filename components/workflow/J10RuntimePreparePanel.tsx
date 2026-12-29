/**
 * @file components/workflow/J10RuntimePreparePanel.tsx
 * @description Panneau « Préparer le runtime » (US-EZIM-G1-04 — Gate 1) :
 *   guide l'installation locale du runtime RÉEL sans lire le code — 3 modes
 *   (démo / local réel / prod), commande `runtime:check`, lien vers la doc
 *   des 3 modes (US-EZIM-G0-01, GATE-0-VALIDATION.md). Jamais de secret saisi
 *   ni affiché ; aucun chemin absolu (le contrat de statut n'en expose pas).
 *
 * Ouvert depuis le bandeau `J10RuntimeStatusBadge` (lien « Préparer le runtime »).
 */

import React from 'react';

import { useLocalization } from '../../hooks/useLocalization';

import { useJ10RuntimeStatusStore } from '../../stores/useJ10RuntimeStatusStore';

/** Doc des 3 modes runtime (US-EZIM-G0-01) — référence d'installation. */
const RUNTIME_MODES_DOC_URL =
  'https://github.com/sylvainbonnecarrere/A-IR-DD2/blob/main/Guides/Features/J10-RUNTIME/US-AGENTS/GATE-0-VALIDATION.md';

interface J10RuntimePreparePanelProps {
  onClose: () => void;
}

export const J10RuntimePreparePanel: React.FC<J10RuntimePreparePanelProps> = ({ onClose }) => {
  const { t } = useLocalization();
  const status = useJ10RuntimeStatusStore((state) => state.status);

  return (
    <div
      role="dialog"
      aria-label={t('j10_runtime_prepare_title', 'Préparer le runtime')}
      data-testid="j10-runtime-prepare-panel"
      className="fixed bottom-4 right-4 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-700 bg-gray-900/95 p-4 shadow-xl"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-100">{t('j10_runtime_prepare_title', 'Préparer le runtime')}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('j10_runtime_prepare_close', 'Fermer')}
          data-testid="j10-runtime-prepare-close"
          className="rounded px-2 py-0.5 text-xs text-gray-400 hover:bg-gray-800 hover:text-gray-200"
        >
          ✕
        </button>
      </div>

      {status ? (
        <dl className="mt-3 space-y-1 rounded-md border border-gray-800 bg-gray-950/60 p-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-gray-500">{t('j10_runtime_field_effectHandlers', "Handlers d'effets")}</dt>
            <dd className="font-mono text-gray-300" data-testid="j10-runtime-prepare-effectHandlers">
              {status.effectHandlers}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-gray-500">{t('j10_runtime_field_workerMode', 'Mode worker')}</dt>
            <dd className="font-mono text-gray-300">{status.workerMode}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-gray-500">{t('j10_runtime_field_storage', 'Stockage writable')}</dt>
            <dd className="font-mono text-gray-300">
              {status.storageWritable ? t('j10_runtime_value_yes', 'oui') : t('j10_runtime_value_no', 'non')}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-gray-500">{t('j10_runtime_field_mongo', 'Mongo')}</dt>
            <dd className="font-mono text-gray-300">{status.mongoVersion ?? t('j10_runtime_value_unknown', 'inconnu')}</dd>
          </div>
        </dl>
      ) : null}

      <div className="mt-3 space-y-2 text-xs text-gray-300">
        <section data-testid="j10-runtime-prepare-mode-demo">
          <h3 className="font-semibold text-gray-200">{t('j10_runtime_prepare_mode_demo_title', 'Mode démo (défaut sûr)')}</h3>
          <p className="text-gray-400">
            {t(
              'j10_runtime_prepare_mode_demo_desc',
              'Handlers stub : aucune automatisation réelle. Rien à installer — fail-closed (activation refusée 422).',
            )}
          </p>
        </section>
        <section data-testid="j10-runtime-prepare-mode-local">
          <h3 className="font-semibold text-gray-200">{t('j10_runtime_prepare_mode_local_title', 'Mode local réel')}</h3>
          <p className="text-gray-400">
            {t(
              'j10_runtime_prepare_mode_local_desc',
              'Dans backend/.env : J10_EFFECT_HANDLERS=wired, J10_WORKER_MODE=embedded, J10_STORAGE_ROOT writable, Mongo ≥ 6.0 (≥ 7.0 recommandé) + migration 010 (npm run migrate:j10-runtime).',
            )}
          </p>
        </section>
        <section data-testid="j10-runtime-prepare-mode-prod">
          <h3 className="font-semibold text-gray-200">{t('j10_runtime_prepare_mode_prod_title', 'Mode production')}</h3>
          <p className="text-gray-400">
            {t(
              'j10_runtime_prepare_mode_prod_desc',
              'J10_WORKER_MODE=dedicated + worker dédié (npm run worker:j10), wired, Mongo ≥ 7.0, egress contrôlé. Voir le runbook.',
            )}
          </p>
        </section>
      </div>

      <div className="mt-3 rounded-md border border-gray-800 bg-gray-950/60 p-2">
        <p className="text-xs text-gray-500">{t('j10_runtime_prepare_command_label', 'Vérifier la configuration :')}</p>
        <code className="mt-1 block font-mono text-xs text-emerald-300" data-testid="j10-runtime-prepare-command">
          cd backend &amp;&amp; npm run runtime:check
        </code>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <a
          href={RUNTIME_MODES_DOC_URL}
          target="_blank"
          rel="noreferrer noopener"
          data-testid="j10-runtime-prepare-doc-link"
          className="text-xs text-blue-400 underline hover:text-blue-300"
        >
          {t('j10_runtime_prepare_doc_link', 'Guide des 3 modes runtime (Gate 0)')}
        </a>
        <span className="text-[10px] text-gray-600">{t('j10_runtime_prepare_no_secret', 'Aucun secret saisi ni affiché ici.')}</span>
      </div>
    </div>
  );
};

export default J10RuntimePreparePanel;
