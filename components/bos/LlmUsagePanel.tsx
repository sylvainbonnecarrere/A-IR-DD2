import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useLocalization } from '../../hooks/useLocalization';
import { getUsageSummary } from '../../services/llmProxyClient';
import { buildUsageCostSummary, formatUsd, type UsageCostSummary } from '../../utils/llmPricing';

/**
 * J8-SEC / US-SEC-10 (revue PR #55) : mini panneau READ-ONLY des m\u00e9triques
 * d'usage LLM sur la page Bos. Consomme `GET /api/llm/usage/summary` (US-SEC-09,
 * requireAuth, scop\u00e9 userId) : compteurs par jour/provider/model + totaux.
 * Le co\u00fbt est calcul\u00e9 C\u00d4T\u00c9 CLIENT \u00e0 partir des compteurs + grille tarifaire
 * (`utils/llmPricing.ts`) — jamais de `cost` stock\u00e9 ni renvoy\u00e9 par l'API
 * (insight-09 \u00a74). Aucune \u00e9criture, aucun secret.
 */
const LlmUsagePanel: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const { t } = useLocalization();
  const [summary, setSummary] = useState<UsageCostSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    getUsageSummary(30)
      .then((raw) => {
        if (!cancelled) setSummary(buildUsageCostSummary(raw));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Mode guest : les m\u00e9triques sont scop\u00e9es userId c\u00f4t\u00e9 serveur, rien \u00e0 afficher.
  if (!isAuthenticated) return null;

  return (
    <section
      className="m-4 rounded-lg border border-yellow-500/30 bg-gray-800/60 p-4"
      aria-label={t('bos_usage_panel_label', 'Usage LLM')}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-yellow-400">
          {t('bos_usage_panel_title', 'Usage LLM (30 derniers jours)')}
        </h2>
        <span className="text-xs text-gray-400">
          {t('bos_usage_panel_readonly', 'lecture seule — coût estimé côté client')}
        </span>
      </div>

      {loading && <p className="mt-3 text-sm text-gray-400">{t('loading', 'Chargement')}…</p>}

      {error && (
        <p className="mt-3 text-sm text-red-300">
          {t('bos_usage_panel_error', 'Métriques indisponibles')} : {error}
        </p>
      )}

      {summary && !loading && (
        <>
          <div className="mt-3 grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
            <div>
              <div className="text-xs text-gray-400">{t('bos_usage_tokens_in', 'Tokens in')}</div>
              <div className="font-mono text-gray-100">{summary.totals.tokensIn.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">{t('bos_usage_tokens_out', 'Tokens out')}</div>
              <div className="font-mono text-gray-100">{summary.totals.tokensOut.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">{t('bos_usage_tokens_total', 'Tokens total')}</div>
              <div className="font-mono text-gray-100">{summary.totals.totalTokens.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">{t('bos_usage_calls', 'Appels')}</div>
              <div className="font-mono text-gray-100">{summary.totals.calls.toLocaleString()}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400">{t('bos_usage_cost_est', 'Coût estimé')}</div>
              <div className="font-mono text-yellow-300">{formatUsd(summary.totals.estimatedCostUsd)}</div>
            </div>
          </div>

          {summary.items.length === 0 ? (
            <p className="mt-3 text-sm text-gray-400">{t('bos_usage_empty', 'Aucune utilisation sur la période.')}</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs text-left text-gray-300">
                <thead>
                  <tr className="border-b border-gray-700 text-gray-400">
                    <th className="py-1 pr-3">{t('bos_usage_date', 'Date')}</th>
                    <th className="py-1 pr-3">{t('bos_usage_provider', 'Provider')}</th>
                    <th className="py-1 pr-3">{t('bos_usage_model', 'Modèle')}</th>
                    <th className="py-1 pr-3 text-right">{t('bos_usage_tokens_in', 'Tokens in')}</th>
                    <th className="py-1 pr-3 text-right">{t('bos_usage_tokens_out', 'Tokens out')}</th>
                    <th className="py-1 pr-3 text-right">{t('bos_usage_calls', 'Appels')}</th>
                    <th className="py-1 text-right">{t('bos_usage_cost_est', 'Coût estimé')}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.items.map((item) => (
                    <tr key={`${item.date}-${item.provider}-${item.model}`} className="border-b border-gray-800">
                      <td className="py-1 pr-3 font-mono">{item.date}</td>
                      <td className="py-1 pr-3">{item.provider}</td>
                      <td className="py-1 pr-3 font-mono">{item.model}</td>
                      <td className="py-1 pr-3 text-right font-mono">{item.tokensIn.toLocaleString()}</td>
                      <td className="py-1 pr-3 text-right font-mono">{item.tokensOut.toLocaleString()}</td>
                      <td className="py-1 pr-3 text-right font-mono">{item.calls.toLocaleString()}</td>
                      <td className="py-1 text-right font-mono text-yellow-300">{formatUsd(item.estimatedCostUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default LlmUsagePanel;
