import React from 'react';

import { useLocalization } from '../../hooks/useLocalization';

/**
 * US-J10-26 (insight-27 A2) : affichage lisible des issues de snapshot bloquantes
 * renvoyées par le backend en 422 (RUN_GRAPH_INVALID / RELEASE_GRAPH_INVALID /
 * GRAPH_CYCLE). Le message synthesé est localisé ; la liste des issues techniques
 * est affichée en dessous pour diagnostic.
 */
export interface J10GraphIssuesErrorProps {
  code?: string;
  message?: string;
  details?: string[];
  testId?: string;
  className?: string;
}

const GRAPH_ERROR_I18N_KEY: Record<string, string> = {
  GRAPH_CYCLE: 'j10_graph_cycle',
  RUN_GRAPH_INVALID: 'j10_graph_invalid_run',
  RELEASE_GRAPH_INVALID: 'j10_graph_invalid_release',
};

export const J10GraphIssuesError: React.FC<J10GraphIssuesErrorProps> = ({
  code,
  message,
  details,
  testId = 'j10-graph-issues-error',
  className = '',
}) => {
  const { t } = useLocalization();
  const i18nKey = code ? GRAPH_ERROR_I18N_KEY[code] : undefined;
  const summary = i18nKey ? t(i18nKey, message || code || 'Erreur graphe') : message || code || 'Erreur graphe';
  const hasDetails = Array.isArray(details) && details.length > 0;

  return (
    <div data-testid={testId} className={`text-xs text-red-300 ${className}`.trim()}>
      <span className="font-medium">{summary}</span>
      {hasDetails && (
        <ul className="mt-1 list-disc pl-4 space-y-0.5 max-h-32 overflow-y-auto">
          {details!.map((issue, index) => (
            <li key={index} className="text-red-200/80 break-words">
              {issue}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
