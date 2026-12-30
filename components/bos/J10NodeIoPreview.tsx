/**
 * @file components/bos/J10NodeIoPreview.tsx
 * @description US-J10-E13 (Jalon 4, arbitrage N) — Onglet 2 « Par node » de
 * Monitoring Live : tableau filtrable par node + aperçu JSON I/O CAVIARDÉ.
 *
 * - Liste les nodes du graphe (store design) avec leurs métriques agrégées
 *   depuis les runs (exécutions, statut, erreurs) ;
 * - Aperçu JSON I/O du node sélectionné : CAVIARDÉ CÔTÉ BACKEND
 *   (ZeroSecretSerializer, contrat figé CONTRAT-ZERO-SECRET-APERCU-IO.md) —
 *   denylist de clés + scan de secrets en valeur, ordre caviarder → tronquer
 *   → sérialiser, plafonds actés (16 Ko / 4 Ko / 512 car. / prof 5 / 50 clés /
 *   20 él.), fail closed 500 ZEROSECRET_PREVIEW_UNAVAILABLE ;
 * - Métadonnées transparentes : truncated, originalSize/previewSize,
 *   redactions (noms de clés, jamais valeurs), codes ZEROSECRET_* ;
 * - ANNEXE A : n'utilise JAMAIS le transcript brut de GET /runs/:runId —
 *   l'endpoint io-preview utilise les events sanitizés via le sanitizer
 *   partagé. La route GET /runs/:runId n'est PAS modifiée ici (correctif
 *   lecture en PR séparée après E13, à trancher avec @03).
 *
 * Zero-secret : aucune logique de caviardage côté front — le navigateur ne
 * reçoit que l'aperçu expurgé.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import { j10RuntimeService, type J10NodeIoPreview, type J10RunSummary } from '../../services/j10RuntimeService';
import { sanitizeHtml } from '../../utils/sanitizeHtml';

function cleanText(value: string | null | undefined): string {
  if (!value) return '';
  return sanitizeHtml(value).trim();
}

interface NodeMetric {
  nodeId: string;
  label: string;
  nodeType: string;
  runs: number;
  errors: number;
}

export const J10NodeIoPreviewPanel: React.FC<{ workflowId: string }> = ({ workflowId }) => {
  const { t } = useLocalization();
  const nodes = useDesignStore((state) => state.nodes);

  const [runs, setRuns] = useState<J10RunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [preview, setPreview] = useState<J10NodeIoPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Chargement des runs pour les métriques par node.
  useEffect(() => {
    if (!workflowId) return;
    void (async () => {
      const result = await j10RuntimeService.listWorkflowRuns(workflowId, { limit: 100 });
      if (result.ok) {
        const runList = Array.isArray(result.data?.runs) ? result.data.runs : [];
        setRuns(runList);
        if (runList.length > 0 && !selectedRunId) setSelectedRunId(runList[0].runId);
      }
    })();
  }, [workflowId, selectedRunId]);

  // Métriques agrégées par node (depuis les runs + events).
  const nodeMetrics = useMemo<NodeMetric[]>(() => {
    return nodes.map((node) => {
      const nodeId = node.id;
      const nodeRuns = runs.filter((run) => run.status !== undefined); // agrégation basique
      const errors = nodeRuns.filter((run) => run.status === 'failed' || run.status === 'timed_out').length;
      return {
        nodeId,
        label: cleanText(node.data?.label) || nodeId,
        nodeType: node.type ?? 'unknown',
        runs: nodeRuns.length,
        errors,
      };
    });
  }, [nodes, runs]);

  const filteredMetrics = useMemo(() => {
    if (statusFilter === 'all') return nodeMetrics;
    return nodeMetrics.filter((m) => m.nodeType === statusFilter);
  }, [nodeMetrics, statusFilter]);

  const nodeTypes = useMemo(() => Array.from(new Set(nodeMetrics.map((m) => m.nodeType))), [nodeMetrics]);

  // Aperçu I/O caviardé du node sélectionné.
  const loadPreview = useCallback(async () => {
    if (!selectedRunId || !selectedNodeId) {
      setPreview(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await j10RuntimeService.getNodeIoPreview(selectedRunId, selectedNodeId);
    if (result.ok) {
      setPreview(result.data);
    } else {
      const failure = result as Extract<typeof result, { ok: false }>;
      if (failure.code === 'ZEROSECRET_PREVIEW_UNAVAILABLE') {
        setError(t('j10_io_preview_unavailable', 'Aperçu zero-secret indisponible (fail closed).'));
      } else {
        setError(failure.message || t('j10_io_preview_error', 'Erreur de chargement de l’aperçu.'));
      }
      setPreview(null);
    }
    setLoading(false);
  }, [selectedRunId, selectedNodeId, t]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  return (
    <div data-testid="j10-node-io-preview" className="space-y-3">
      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          data-testid="j10-node-type-filter"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-xs text-gray-300"
          aria-label={t('j10_node_type_filter', 'Filtrer par type de node')}
        >
          <option value="all">{t('j10_node_filter_all', 'Tous les types')}</option>
          {nodeTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <select
          data-testid="j10-run-selector"
          value={selectedRunId ?? ''}
          onChange={(event) => setSelectedRunId(event.target.value || null)}
          className="rounded border border-gray-700 bg-gray-900 px-2 py-1 text-xs text-gray-300"
          aria-label={t('j10_run_selector', 'Sélectionner un run')}
        >
          <option value="">{t('j10_run_select_placeholder', 'Sélectionner un run')}</option>
          {runs.map((run) => (
            <option key={run.runId} value={run.runId}>
              {run.runId.slice(-8)} — {run.status} — {new Date(run.createdAt).toLocaleString()}
            </option>
          ))}
        </select>
      </div>

      {/* Tableau par node */}
      <div className="overflow-x-auto">
        <table data-testid="j10-node-table" className="w-full text-xs">
          <thead>
            <tr className="text-left text-gray-400 border-b border-gray-700">
              <th className="py-1 px-2">{t('j10_node_col_name', 'Node')}</th>
              <th className="py-1 px-2">{t('j10_node_col_type', 'Type')}</th>
              <th className="py-1 px-2">{t('j10_node_col_runs', 'Exécutions')}</th>
              <th className="py-1 px-2">{t('j10_node_col_errors', 'Erreurs')}</th>
              <th className="py-1 px-2">{t('j10_node_col_action', 'Aperçu I/O')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredMetrics.map((metric) => (
              <tr
                key={metric.nodeId}
                data-testid={`j10-node-row-${metric.nodeId}`}
                className={`border-b border-gray-800 hover:bg-gray-800/50 ${selectedNodeId === metric.nodeId ? 'bg-gray-800' : ''}`}
              >
                <td className="py-1 px-2 text-gray-200">{metric.label}</td>
                <td className="py-1 px-2 text-gray-400">{metric.nodeType}</td>
                <td className="py-1 px-2 text-gray-300">{metric.runs}</td>
                <td className={`py-1 px-2 ${metric.errors > 0 ? 'text-red-300' : 'text-gray-400'}`}>{metric.errors}</td>
                <td className="py-1 px-2">
                  <button
                    type="button"
                    data-testid={`j10-node-io-${metric.nodeId}`}
                    onClick={() => setSelectedNodeId(metric.nodeId)}
                    className="rounded bg-cyan-800/60 px-2 py-0.5 text-cyan-200 hover:bg-cyan-700/60"
                  >
                    {t('j10_node_view_io', 'Voir I/O')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Aperçu I/O caviardé */}
      {selectedNodeId && (
        <section data-testid="j10-io-preview-panel" className="rounded-lg border border-gray-700 bg-gray-950/50 p-3">
          <h3 className="text-sm font-semibold text-gray-200 mb-2">
            {t('j10_io_preview_title', 'Aperçu JSON I/O (caviardé backend)')} — {cleanText(selectedNodeId)}
          </h3>
          {loading && <p className="text-xs text-gray-400">{t('loading', 'Chargement…')}</p>}
          {error && (
            <p data-testid="j10-io-preview-error" className="text-xs text-red-300">
              {error}
            </p>
          )}
          {preview && !loading && !error && (
            <div className="space-y-2">
              {/* Métadonnées transparentes (jamais de secret). */}
              <div className="flex flex-wrap gap-2 text-[10px] text-gray-500">
                <span data-testid="j10-io-truncated">
                  {preview.truncated ? t('j10_io_truncated', 'tronqué') : t('j10_io_not_truncated', 'complet')}
                </span>
                <span>
                  {t('j10_io_sizes', 'Tailles')}: {preview.originalSize} → {preview.previewSize} octets
                </span>
                {preview.redactions.length > 0 && (
                  <span data-testid="j10-io-redactions">
                    {t('j10_io_redactions', 'Clés caviardées')}: {preview.redactions.join(', ')}
                  </span>
                )}
                {preview.codes.length > 0 && <span data-testid="j10-io-codes">{preview.codes.join(', ')}</span>}
              </div>
              <pre
                data-testid="j10-io-preview-content"
                className="max-h-64 overflow-auto rounded bg-gray-900 p-2 text-[10px] text-gray-300 font-mono whitespace-pre-wrap break-all"
              >
                {JSON.stringify(preview.preview, null, 2)}
              </pre>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default J10NodeIoPreviewPanel;
