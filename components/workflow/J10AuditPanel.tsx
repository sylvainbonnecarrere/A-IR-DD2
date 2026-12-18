/**
 * @file components/workflow/J10AuditPanel.tsx
 * @description US-J10-25 (insight-25 prop. 3) — section « Audit » repliable DANS le
 *   panneau historique des runs (mode Historique de la carte, montée par
 *   J10AtelierRunControls) :
 *   - lecture bornée du journal append-only via `j10RuntimeService.getDeploymentAudit`
 *     (`GET /api/j10/workflows/:workflowId/deployments/audit`, défaut 50, max 100) ;
 *   - liste `j10-audit-item-<auditId>` : action (libellé i18n, repli sur la valeur brute),
 *     date, auteur (id tronqué), résumé lisible (`reason`) ;
 *   - filtre par action (toutes + actions présentes dans la liste chargée).
 *
 * REPLIÉE PAR DÉFAUT, DANS LE FLUX du panneau historique : toute overlay
 * absolutely-positionnée dans la bande droite intercepte les pointer events des
 * tests E2E (causes racines confirmées Playwright « intercepts pointer events » —
 * j10-deactivate-button du parcours Gate 1, puis bouton d'artefact US-J10-19).
 * La section ne change donc AUCUN overlay tant qu'elle n'est pas dépliée, et le
 * chargement est lazy (au premier dépli).
 *
 * Lecture SEULE — aucune action destructive depuis ce panneau. Tout payload affiché
 * passe par le wrapper DOMPurify `sanitizeHtml` (texte sans balise).
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { j10RuntimeService, type J10AuditEntry, type J10Result } from '../../services/j10RuntimeService';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { useLocalization } from '../../hooks/useLocalization';

/** Tout payload affiché passe par le wrapper DOMPurify (texte sans balise). */
function cleanText(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = sanitizeHtml(value).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function formatAuditDate(occurredAt: string): string {
  const date = new Date(occurredAt);
  return Number.isNaN(date.getTime()) ? occurredAt : date.toLocaleString();
}

export const J10AuditPanel: React.FC = () => {
  const { t } = useLocalization();
  const workflowId = useDesignStore((state) => state.currentWorkflowId);

  const [expanded, setExpanded] = useState(false);
  const [audits, setAudits] = useState<J10AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>('all');

  const loadAudits = useCallback(async () => {
    if (!workflowId) {
      setAudits([]);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await j10RuntimeService.getDeploymentAudit(workflowId);
    if (result.ok) {
      setAudits(Array.isArray(result.data.audits) ? result.data.audits : []);
    } else {
      const failure = result as Extract<J10Result<unknown>, { ok: false }>;
      setError(failure.message || t('j10_audit_error', 'Erreur de lecture de l’audit'));
    }
    setLoading(false);
  }, [workflowId, t]);

  // Chargement lazy au DÉPLIE (et re-chargement si le workflow scopé change).
  useEffect(() => {
    if (!expanded) return;
    void loadAudits();
  }, [expanded, loadAudits]);

  // Le filtre se reset au changement de workflow (pas à chaque rechargement).
  useEffect(() => {
    setActionFilter('all');
  }, [workflowId]);

  const actions = useMemo(() => Array.from(new Set(audits.map((entry) => entry.action))), [audits]);

  const visibleAudits = useMemo(
    () => (actionFilter === 'all' ? audits : audits.filter((entry) => entry.action === actionFilter)),
    [audits, actionFilter],
  );

  const actionLabel = useCallback((action: string) => cleanText(t(`j10_audit_action_${action}`, action)) ?? action, [t]);

  return (
    <div data-testid="j10-audit-section" className="mt-2 border-t border-slate-700 pt-2">
      <button
        type="button"
        data-testid="j10-audit-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center justify-between rounded px-1 py-0.5 text-left text-[10px] font-semibold text-slate-300 hover:bg-slate-800"
      >
        <span>{t('j10_audit_title', 'Audit')}</span>
        <span aria-hidden="true">{expanded ? '▲' : '▼'}</span>
      </button>
      {expanded && (
        <div data-testid="j10-audit-panel" className="mt-1">
          <div className="mb-1 flex items-center justify-between gap-2 px-1">
            <select
              data-testid="j10-audit-filter"
              value={actionFilter}
              onChange={(event) => setActionFilter(event.target.value)}
              aria-label={t('j10_audit_filter_label', 'Filtrer par action')}
              className="max-w-40 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300"
            >
              <option value="all">{t('j10_audit_filter_all', 'Toutes les actions')}</option>
              {actions.map((action) => (
                <option key={action} value={action}>
                  {actionLabel(action)}
                </option>
              ))}
            </select>
          </div>
          {loading && <p className="px-1 text-xs text-slate-400">{t('j10_audit_loading', 'Chargement…')}</p>}
          {error && (
            <p data-testid="j10-audit-error" className="px-1 text-xs text-red-300">
              {error}
            </p>
          )}
          {!loading && !error && visibleAudits.length === 0 && (
            <p className="px-1 text-xs text-slate-400">{t('j10_audit_empty', 'Aucune entrée d’audit.')}</p>
          )}
          <ul className="max-h-48 overflow-y-auto">
            {visibleAudits.map((entry) => (
              <li
                key={entry.auditId}
                data-testid={`j10-audit-item-${entry.auditId}`}
                className="rounded px-2 py-1 text-xs hover:bg-slate-800"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-200">{actionLabel(entry.action)}</span>
                  <span className="text-slate-500">{formatAuditDate(entry.occurredAt)}</span>
                </div>
                <div className="text-slate-500">
                  {t('j10_audit_author', 'Auteur')} : <span className="font-mono">{cleanText(entry.authorUserId?.slice(-8)) ?? '—'}</span>
                </div>
                {cleanText(entry.reason) && <div className="text-slate-400">{cleanText(entry.reason)}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default J10AuditPanel;
