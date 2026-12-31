/**
 * @file components/workflow/J10PublishReleaseControls.tsx
 * @description US-EZIM-G1-02 — bouton « Publier » de l'ATELIER : fige le brouillon
 * courant en release immuable via `j10RuntimeService.createRelease` (POST
 * /api/j10/workflows/:id/releases). Visible uniquement en Atelier ; en
 * Supervision, c'est `J10DeploymentControls` qui pilote le cycle.
 *
 * Règles : gating backend-down/guest hérité du client j10 (zéro requête) ;
 * erreurs métier typées affichées (jamais de succès sur 4xx/5xx) ; testid
 * `j10-publish-button`.
 */

import React, { useCallback, useState } from 'react';

import { useCanvasViewStore, isCanvasReadOnly } from '../../stores/useCanvasViewStore';
import { useDesignStore } from '../../stores/useDesignStore';
import { j10RuntimeService, type J10WebFetchGuardrailIssue } from '../../services/j10RuntimeService';
import { useLocalization } from '../../hooks/useLocalization';
import { J10WebFetchGuardrailsError, WEB_FETCH_GUARDRAILS_MISSING_CODE } from './J10WebFetchGuardrailsError';

export const J10PublishReleaseControls: React.FC = () => {
  const { t } = useLocalization();
  const viewMode = useCanvasViewStore((state) => state.viewMode);
  const workflowId = useDesignStore((state) => state.currentWorkflowId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  // H6(b) : échec 422 WEB_FETCH_GUARDRAILS_MISSING typé — rendu actionnable (explication + lien config).
  const [guardrailFailure, setGuardrailFailure] = useState<{
    code?: string;
    message?: string;
    issues?: J10WebFetchGuardrailIssue[];
  } | null>(null);

  const publish = useCallback(async () => {
    if (!workflowId || busy) return;
    setBusy(true);
    setMessage(null);
    setGuardrailFailure(null);
    try {
      const result = await j10RuntimeService.createRelease(workflowId, {});
      if (result.ok) {
        const release = result.data?.release;
        setMessage({
          kind: 'ok',
          text: t('j10_deploy_published_toast', {
            version: String(release?.version ?? '?'),
            hash: String(release?.contentHash ?? '').slice(0, 12),
          }),
        });
      } else {
        const failure = result as Extract<typeof result, { ok: false }>;
        if (failure.code === WEB_FETCH_GUARDRAILS_MISSING_CODE) {
          setGuardrailFailure({ code: failure.code, message: failure.message, issues: failure.issues });
        } else {
          setMessage({ kind: 'error', text: failure.message || t('j10_deploy_error') });
        }
      }
    } finally {
      setBusy(false);
    }
  }, [busy, t, workflowId]);

  if (isCanvasReadOnly(viewMode)) {
    return null;
  }

  return (
    <div className="flex items-center gap-2" data-testid="j10-publish-controls">
      <button
        type="button"
        onClick={publish}
        disabled={!workflowId || busy}
        data-testid="j10-publish-button"
        className="px-2 py-1.5 rounded-md text-sm bg-indigo-700/70 text-indigo-100 hover:bg-indigo-600/70 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? t('j10_deploy_publishing') : t('j10_deploy_publish')}
      </button>
      {message && (
        <span
          role="status"
          aria-live="polite"
          data-testid="j10-publish-message"
          className={`text-xs ${message.kind === 'ok' ? 'text-emerald-300' : 'text-red-300'}`}
        >
          {message.text}
        </span>
      )}
      {guardrailFailure && (
        <J10WebFetchGuardrailsError
          code={guardrailFailure.code}
          message={guardrailFailure.message}
          issues={guardrailFailure.issues}
          testId="j10-publish-guardrails-error"
        />
      )}
    </div>
  );
};

export default J10PublishReleaseControls;
