/**
 * US-J9-08 — Bannières d'état du modèle pilotées par le `ModelDescriptor` :
 *
 * - `ModelDeprecatedBanner` : modèle déprécié + `replacedBy` (action de migration) ;
 * - `InferredModelNotice` : `provenance: 'inferred'` = UI prudente (capacités
 *   inconnues, aucun ajustement imposé) ;
 * - `NormalizationAdjustmentsBanner` : ajustements de normalisation (US-J9-04)
 *   affichés à l'utilisateur avec actions accepter / corriger (jamais silencieux).
 *
 * Style : APP_DESIGN §7 — `#FFD700` highlights (dépréciation), `#FF4500` alertes,
 * sobre, contraste AA.
 */

import React from 'react';

import { useLocalization } from '../../hooks/useLocalization';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import type { ConfigAdjustment } from '../../utils/llm/reconcileConfigWithDescriptor';
import type { NormalizationAdjustment } from '../../services/llmProxyClient';

export interface ModelDeprecatedBannerProps {
  descriptor: ModelDescriptor;
  onMigrate?: (replacedBy: string) => void;
  className?: string;
}

export const ModelDeprecatedBanner: React.FC<ModelDeprecatedBannerProps> = ({ descriptor, onMigrate, className = '' }) => {
  const { t } = useLocalization();
  if (descriptor.status !== 'deprecated') return null;
  return (
    <div
      data-testid="llm-banner-deprecated"
      role="alert"
      className={`rounded-lg border border-yellow-500/60 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-200 ${className}`}
    >
      <p className="font-medium">{t('llmBanner_deprecated_title', { model: descriptor.displayName || descriptor.id })}</p>
      {descriptor.replacedBy && (
        <p className="mt-1 text-yellow-200/90">
          {t('llmBanner_deprecated_replacedBy', { replacedBy: descriptor.replacedBy })}
          {onMigrate && (
            <button
              type="button"
              data-testid="llm-banner-deprecated-migrate"
              onClick={() => onMigrate(descriptor.replacedBy as string)}
              className="ml-2 underline decoration-dotted hover:text-yellow-100 focus:outline-none focus:ring-2 focus:ring-yellow-400"
            >
              {t('llmBanner_deprecated_migrateAction')}
            </button>
          )}
        </p>
      )}
    </div>
  );
};

export interface InferredModelNoticeProps {
  descriptor: ModelDescriptor;
  className?: string;
}

export const InferredModelNotice: React.FC<InferredModelNoticeProps> = ({ descriptor, className = '' }) => {
  const { t } = useLocalization();
  if (descriptor.provenance !== 'inferred') return null;
  return (
    <div
      data-testid="llm-banner-inferred"
      className={`rounded-lg border border-cyan-500/50 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-200 ${className}`}
    >
      {t('llmBanner_inferred_notice', { model: descriptor.displayName || descriptor.id })}
    </div>
  );
};

const formatAdjustmentValue = (value: unknown): string => {
  if (value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

export interface NormalizationAdjustmentsBannerProps {
  model: string;
  adjustments: Array<ConfigAdjustment | NormalizationAdjustment>;
  onAccept?: () => void;
  onCorrect?: () => void;
  className?: string;
}

export const NormalizationAdjustmentsBanner: React.FC<NormalizationAdjustmentsBannerProps> = ({
  model,
  adjustments,
  onAccept,
  onCorrect,
  className = '',
}) => {
  const { t } = useLocalization();
  if (adjustments.length === 0) return null;
  return (
    <div
      data-testid="llm-banner-normalization"
      role="alert"
      className={`rounded-lg border border-orange-500/60 bg-orange-500/10 px-4 py-3 text-sm text-orange-200 ${className}`}
    >
      <p className="font-medium">{t('llmBanner_normalization_title', { model })}</p>
      <ul className="mt-2 list-disc pl-5 space-y-1">
        {adjustments.map((a, index) => (
          <li key={`${a.field}-${index}`} data-testid={`llm-banner-normalization-item-${a.field}`}>
            <span className="font-mono">{a.field}</span> : {formatAdjustmentValue(a.previousValue)} →{' '}
            {a.newValue === undefined ? t('llmBanner_normalization_removed') : formatAdjustmentValue(a.newValue)} ({a.reason})
          </li>
        ))}
      </ul>
      {(onAccept || onCorrect) && (
        <div className="mt-3 flex gap-2">
          {onAccept && (
            <button
              type="button"
              data-testid="llm-banner-normalization-accept"
              onClick={onAccept}
              className="px-3 py-1 rounded border border-cyan-500/60 text-cyan-200 hover:bg-cyan-500/20 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              {t('llmBanner_normalization_accept')}
            </button>
          )}
          {onCorrect && (
            <button
              type="button"
              data-testid="llm-banner-normalization-correct"
              onClick={onCorrect}
              className="px-3 py-1 rounded border border-orange-400/60 text-orange-100 hover:bg-orange-500/20 focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              {t('llmBanner_normalization_correct')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
