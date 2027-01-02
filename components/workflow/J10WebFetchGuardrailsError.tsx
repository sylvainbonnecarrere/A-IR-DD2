import React, { useState } from 'react';

import { useLocalization } from '../../hooks/useLocalization';
import { useAuth } from '../../hooks/useAuth';
import { useDesignStore } from '../../stores/useDesignStore';
import { WebSearchParamsModal } from '../modals/WebSearchParamsModal';
import { persistInstanceWebSearchParams } from '../../services/webSearchParamsConfigService';
import type { J10WebFetchGuardrailIssue } from '../../services/j10RuntimeService';
import type { WebSearchParams } from '../../types';

/**
 * H6(b) — US-SEC lot H6 : rendu ACTIONNABLE du 422 `WEB_FETCH_GUARDRAILS_MISSING`
 * (pattern J10GraphIssuesError, insight-27 A2).
 *
 * Le backend renvoie `issues[].details` = { instanceId, instanceName, missing }.
 * Ce composant :
 * - explique le blocage (garde-fous web_fetch requis avant publication/activation) ;
 * - nomme l'agent concerné ;
 * - propose un bouton « Configurer les garde-fous web » qui ouvre le
 *   `WebSearchParamsModal` de l'instance (allowed_domains + max_uses) et persiste
 *   via `persistInstanceWebSearchParams` — même pattern que V2AgentNode.
 *
 * Si l'instance n'est pas résolvable dans le store design (ex. vue Supervision),
 * l'explication reste affichée sans le bouton (dégradation gracieuse).
 */
export interface J10WebFetchGuardrailsErrorProps {
  code?: string;
  message?: string;
  issues?: J10WebFetchGuardrailIssue[];
  testId?: string;
  className?: string;
}

export const WEB_FETCH_GUARDRAILS_MISSING_CODE = 'WEB_FETCH_GUARDRAILS_MISSING';
export const WEB_FETCH_INSTANCE_UNRESOLVED_CODE = 'WEB_FETCH_INSTANCE_UNRESOLVED';

export const J10WebFetchGuardrailsError: React.FC<J10WebFetchGuardrailsErrorProps> = ({
  code,
  message,
  issues,
  testId = 'j10-webfetch-guardrails-error',
  className = '',
}) => {
  const { t } = useLocalization();
  const { accessToken } = useAuth();
  const agentInstances = useDesignStore((state) => state.agentInstances);
  const updateInstanceConfig = useDesignStore((state) => state.updateInstanceConfig);
  const [modalInstanceId, setModalInstanceId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isGuardrailsMissing = code === WEB_FETCH_GUARDRAILS_MISSING_CODE;
  const guardrailIssues = isGuardrailsMissing && Array.isArray(issues) ? issues : [];

  const resolveInstance = (instanceId?: string) => (instanceId ? agentInstances.find((instance) => instance.id === instanceId) : undefined);

  const modalInstance = modalInstanceId ? resolveInstance(modalInstanceId) : undefined;

  const handleSaveWebSearchParams = async (webSearchParams: WebSearchParams) => {
    if (!modalInstance?.id || !modalInstance.configuration_json) {
      setModalInstanceId(null);
      return;
    }
    setIsSaving(true);
    try {
      const updatedConfig = { ...modalInstance.configuration_json, webSearchParams };
      await persistInstanceWebSearchParams({ ...modalInstance, configuration_json: updatedConfig }, webSearchParams, accessToken);
      updateInstanceConfig(modalInstance.id, updatedConfig);
      setModalInstanceId(null);
    } finally {
      setIsSaving(false);
    }
  };

  const summary = isGuardrailsMissing
    ? t('j10_webfetch_guardrails_missing', message || code || 'Garde-fous web_fetch manquants')
    : message || code || 'Erreur garde-fous web_fetch';

  return (
    <div data-testid={testId} className={`text-xs text-red-300 ${className}`.trim()}>
      <span className="font-medium">{summary}</span>
      {guardrailIssues.length > 0 && (
        <ul className="mt-1 list-disc pl-4 space-y-0.5 max-h-32 overflow-y-auto">
          {guardrailIssues.map((issue, index) => {
            const details = issue.details;
            if (issue.code === WEB_FETCH_INSTANCE_UNRESOLVED_CODE) {
              // R3 : instance supprimée après publication — message actionnable « republier », pas le bloc webSearchParams
              return (
                <li key={index}>
                  <strong>{t('j10_webfetch_instance_unresolved', issue.message || 'Instance non résolue — republier la release')}</strong>
                </li>
              );
            }
            const agentLabel = details?.instanceName || details?.instanceId || `#${index + 1}`;
            const missing = Array.isArray(details?.missing) ? details!.missing!.join(' + ') : '';
            const resolvable = resolveInstance(details?.instanceId);
            return (
              <li key={index} className="text-red-200/80 break-words">
                <span>
                  {t('j10_webfetch_guardrails_agent', `${agentLabel}${missing ? ` — garde-fous manquants : ${missing}` : ''}`, {
                    agent: agentLabel,
                    missing,
                  })}
                </span>
                {resolvable && (
                  <button
                    type="button"
                    data-testid={`j10-webfetch-configure-${details?.instanceId}`}
                    onClick={() => setModalInstanceId(details?.instanceId ?? null)}
                    className="ml-2 underline text-red-100 hover:text-white"
                  >
                    {t('j10_webfetch_configure_guardrails', 'Configurer les garde-fous web')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {modalInstance && (
        <WebSearchParamsModal
          isOpen
          agentName={modalInstance.name || modalInstance.id}
          initialParams={modalInstance.configuration_json?.webSearchParams}
          isSaving={isSaving}
          onClose={() => setModalInstanceId(null)}
          onSave={handleSaveWebSearchParams}
        />
      )}
    </div>
  );
};

export default J10WebFetchGuardrailsError;
