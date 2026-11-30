import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useLocalization } from '@/hooks/useLocalization';
import { CloseIcon, EyeIcon, DownloadIcon, TrashIcon } from '@/components/Icons';
import { Button } from '@/components/UI';
import { sanitizeUrl } from '@/utils/sanitizeHtml';
import {
  workflowMediaExplorerService,
  WorkflowMediaExplorerItem,
  WorkflowMediaProvenance,
  WorkflowMediaSortBy,
  WorkflowMediaSortOrder,
  WorkflowMediaStorageMode,
} from '@/services/workflowMediaExplorerService';

interface BosMediaModalProps {
  isOpen: boolean;
  workflowId: string | null;
  workflowName?: string | null;
  onClose: () => void;
}

type MediaAction = 'preview' | 'download' | 'delete';
type OrphanFilterValue = 'exclude' | 'include' | 'only';
type SortField = 'name' | 'mimeType' | 'source' | 'size' | 'agent' | 'updatedAt';

interface SortState {
  field: SortField;
  order: WorkflowMediaSortOrder;
}

interface PreviewState {
  item: WorkflowMediaExplorerItem;
  objectUrl: string;
  textContent: string | null;
  mimeType: string;
}

const EMPTY_COUNTS: Record<WorkflowMediaStorageMode, number> = {
  db: 0,
  workspace: 0,
  cloud: 0,
};

const DEFAULT_SORT_STATE: SortState = {
  field: 'updatedAt',
  order: 'desc',
};

function formatBytes(size: number): string {
  if (size < 1024) {
    return `${size} o`;
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} Ko`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} Mo`;
}

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

function getAgentLabel(item: WorkflowMediaExplorerItem, fallbackLabel: string): string {
  return item.lastModifiedByAgentName || item.createdByAgentName || fallbackLabel;
}

function getSourceSortValue(item: WorkflowMediaExplorerItem): string {
  return [item.provenance ?? '', item.sourceExecutionId ?? '', item.canonicalLocator].filter(Boolean).join(' ');
}

/** Tronque une chaîne en gardant les 30 derniers caractères (préfixe « … » si tronqué). */
function truncateTail(value: string, max = 30): string {
  if (value.length <= max) return value;
  return `…${value.slice(-max)}`;
}

/** Sélectionne le texte de l'élément cliqué (colonne Source). */
function selectTextOnClick(event: React.MouseEvent<HTMLElement>) {
  const target = event.currentTarget;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(target);
  selection.removeAllRanges();
  selection.addRange(range);
}

function getSourceLabel(item: WorkflowMediaExplorerItem, t: ReturnType<typeof useLocalization>['t']): string | null {
  const provenanceLabelMap: Record<WorkflowMediaProvenance, string> = {
    user: t('bos_media_source_user', 'Ajout utilisateur'),
    agent: t('bos_media_source_agent', 'Media agent'),
    function: t('bos_media_source_function', 'Sortie de fonction'),
    import: t('bos_media_source_import', 'Import'),
    runtime_output: t('bos_media_source_runtime_output', 'Artefact runtime'),
  };

  return item.provenance ? provenanceLabelMap[item.provenance] : null;
}

function compareStrings(left: string, right: string): number {
  return left.localeCompare(right, undefined, { sensitivity: 'base' });
}

function canRenderPreview(mimeType: string): boolean {
  return (
    mimeType.startsWith('image/') ||
    mimeType.startsWith('video/') ||
    mimeType.startsWith('audio/') ||
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/pdf'
  );
}

function isTextLikeMimeType(mimeType: string): boolean {
  return mimeType.startsWith('text/') || mimeType === 'application/json';
}

async function readBlobAsText(blob: Blob): Promise<string> {
  const blobWithText = blob as Blob & {
    text?: () => Promise<string>;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  };

  if (typeof blobWithText.text === 'function') {
    return blobWithText.text();
  }

  if (typeof blobWithText.arrayBuffer === 'function') {
    const buffer = await blobWithText.arrayBuffer();
    return new TextDecoder().decode(buffer);
  }

  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error ?? new Error('Unable to read text preview.'));
      reader.readAsText(blob);
    });
  }

  throw new Error('Text preview not supported for this environment.');
}

const BosMediaModal: React.FC<BosMediaModalProps> = ({ isOpen, workflowId, workflowName, onClose }) => {
  const { t } = useLocalization();
  const { isAuthenticated, accessToken } = useAuth();
  const [activeTab, setActiveTab] = useState<WorkflowMediaStorageMode>('workspace');
  const [search, setSearch] = useState('');
  const [mimeFilter, setMimeFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [orphanFilter, setOrphanFilter] = useState<OrphanFilterValue>('include');
  const [sortState, setSortState] = useState<SortState>(DEFAULT_SORT_STATE);
  const [items, setItems] = useState<WorkflowMediaExplorerItem[]>([]);
  const [counts, setCounts] = useState<Record<WorkflowMediaStorageMode, number>>(EMPTY_COUNTS);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<{ itemId: string; action: MediaAction } | null>(null);
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setActiveTab('workspace');
    setSearch('');
    setMimeFilter('');
    setAgentFilter('');
    setOrphanFilter('include');
    setSortState(DEFAULT_SORT_STATE);
    setFeedback(null);
    setPreviewState(null);
  }, [isOpen, workflowId]);

  useEffect(() => {
    return () => {
      if (previewState?.objectUrl) {
        window.URL.revokeObjectURL(previewState.objectUrl);
      }
    };
  }, [previewState]);

  useEffect(() => {
    if (!isOpen || !workflowId) {
      return;
    }

    if (!isAuthenticated || !accessToken) {
      setItems([]);
      setCounts(EMPTY_COUNTS);
      setError(t('bos_media_auth_required', 'Connexion requise pour consulter les medias du workflow.'));
      return;
    }

    let isCancelled = false;

    const loadMedia = async () => {
      setIsLoading(true);
      setError(null);
      setFeedback(null);

      const sortBy: WorkflowMediaSortBy = sortState.field === 'name' ? 'name' : sortState.field === 'size' ? 'size' : 'updatedAt';
      const sortOrder: WorkflowMediaSortOrder = sortState.order;

      try {
        const response = await workflowMediaExplorerService.getWorkflowMedia(workflowId, {
          token: accessToken,
          q: search,
          mimeType: mimeFilter,
          agentName: agentFilter,
          includeOrphans: orphanFilter !== 'exclude',
          sortBy,
          sortOrder,
        });

        if (isCancelled) {
          return;
        }

        setItems(response.data);
        setCounts(response.meta.counts ?? EMPTY_COUNTS);
      } catch (err) {
        if (isCancelled) {
          return;
        }

        const errorMessage = err instanceof Error ? err.message : t('bos_media_loading_error', 'Chargement des medias impossible.');

        setItems([]);
        setCounts(EMPTY_COUNTS);
        setError(errorMessage);
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    loadMedia();

    return () => {
      isCancelled = true;
    };
  }, [
    accessToken,
    agentFilter,
    isAuthenticated,
    isOpen,
    mimeFilter,
    orphanFilter,
    search,
    sortState.field,
    sortState.order,
    t,
    workflowId,
  ]);

  const handleSort = (field: SortField) => {
    setSortState((currentSort) => {
      if (currentSort.field === field) {
        return {
          field,
          order: currentSort.order === 'asc' ? 'desc' : 'asc',
        };
      }

      const defaultOrder: WorkflowMediaSortOrder = field === 'size' || field === 'updatedAt' ? 'desc' : 'asc';
      return { field, order: defaultOrder };
    });
  };

  const replacePreview = (nextPreview: PreviewState | null) => {
    setPreviewState((currentPreview) => {
      if (currentPreview?.objectUrl) {
        window.URL.revokeObjectURL(currentPreview.objectUrl);
      }

      return nextPreview;
    });
  };

  const handlePreview = async (item: WorkflowMediaExplorerItem) => {
    if (!accessToken) {
      setFeedback(t('bos_media_auth_required', 'Connexion requise pour consulter les medias du workflow.'));
      return;
    }

    setActiveAction({ itemId: item.mediaId, action: 'preview' });
    setFeedback(null);

    try {
      const blob = await workflowMediaExplorerService.getMediaBlob(item.mediaId, { token: accessToken });
      const mimeType = blob.type || item.mimeType;
      const objectUrl = window.URL.createObjectURL(blob);
      const textContent = isTextLikeMimeType(mimeType) ? await readBlobAsText(blob) : null;

      replacePreview({
        item,
        objectUrl,
        textContent,
        mimeType,
      });
    } catch (err) {
      replacePreview(null);
      setFeedback(err instanceof Error ? err.message : t('bos_media_preview_error', 'Aperçu indisponible.'));
    } finally {
      setActiveAction(null);
    }
  };

  const handleDownload = async (item: WorkflowMediaExplorerItem) => {
    if (!accessToken) {
      setFeedback(t('bos_media_auth_required', 'Connexion requise pour consulter les medias du workflow.'));
      return;
    }

    setActiveAction({ itemId: item.mediaId, action: 'download' });
    setFeedback(null);

    try {
      const blob = await workflowMediaExplorerService.getMediaBlob(item.mediaId, {
        token: accessToken,
        download: true,
      });
      const objectUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = sanitizeUrl(objectUrl);
      anchor.download = item.originalName || item.displayName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t('bos_media_download_error', 'Telechargement impossible.'));
    } finally {
      setActiveAction(null);
    }
  };

  const handleDelete = async (item: WorkflowMediaExplorerItem) => {
    if (!accessToken) {
      setFeedback(t('bos_media_auth_required', 'Connexion requise pour consulter les medias du workflow.'));
      return;
    }

    const confirmed = window.confirm(t('bos_media_delete_confirm', `Supprimer définitivement ${item.originalName} ?`));

    if (!confirmed) {
      return;
    }

    setActiveAction({ itemId: item.mediaId, action: 'delete' });
    setFeedback(null);

    try {
      const response = await workflowMediaExplorerService.deleteMedia(item.mediaId, { token: accessToken });
      setItems((currentItems) => currentItems.filter((candidate) => candidate.mediaId !== item.mediaId));
      setCounts((currentCounts) => ({
        ...currentCounts,
        [item.storageMode]: Math.max(0, (currentCounts[item.storageMode] ?? 0) - 1),
      }));
      if (previewState?.item.mediaId === item.mediaId) {
        replacePreview(null);
      }
      const successMessage = t('bos_media_delete_success', 'Media supprimé du catalogue et de son stockage primaire.');
      const warningMessage = response.warnings?.[0]?.message?.trim();
      setFeedback(warningMessage ? `${successMessage} ${warningMessage}` : successMessage);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t('bos_media_delete_error', 'Suppression impossible.'));
    } finally {
      setActiveAction(null);
    }
  };

  const renderPreviewContent = () => {
    if (!previewState) {
      return null;
    }

    if (previewState.mimeType.startsWith('image/')) {
      return (
        <img
          src={sanitizeUrl(previewState.objectUrl)}
          alt={previewState.item.originalName}
          className="h-auto max-h-[80vh] max-w-full rounded-xl object-contain"
        />
      );
    }

    if (previewState.mimeType.startsWith('video/')) {
      return <video src={sanitizeUrl(previewState.objectUrl)} controls className="h-auto max-h-[80vh] w-full rounded-xl bg-black" />;
    }

    if (previewState.mimeType.startsWith('audio/')) {
      return <audio src={sanitizeUrl(previewState.objectUrl)} controls className="w-full" />;
    }

    if (previewState.mimeType === 'application/pdf') {
      return (
        <iframe
          src={sanitizeUrl(previewState.objectUrl)}
          title={previewState.item.originalName}
          className="h-[80vh] w-full rounded-xl bg-white"
        />
      );
    }

    if (previewState.textContent !== null) {
      return <pre className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-200">{previewState.textContent}</pre>;
    }

    return (
      <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950 p-6 text-sm text-slate-400">
        {t('bos_media_preview_not_supported', 'Aperçu intégré indisponible pour ce type de fichier.')}
      </div>
    );
  };

  const visibleItems = useMemo(() => {
    if (!isOpen || !workflowId) {
      return [];
    }

    return items
      .filter((item) => {
        if (item.storageMode !== activeTab) {
          return false;
        }

        if (orphanFilter === 'exclude') {
          return !item.isOrphan;
        }

        if (orphanFilter === 'only') {
          return item.isOrphan;
        }

        return true;
      })
      .sort((left, right) => {
        const leftAgentLabel = getAgentLabel(left, t('bos_media_unknown_agent', 'Inconnu'));
        const rightAgentLabel = getAgentLabel(right, t('bos_media_unknown_agent', 'Inconnu'));
        let comparison = 0;

        switch (sortState.field) {
          case 'name':
            comparison = compareStrings(left.originalName || left.displayName, right.originalName || right.displayName);
            break;
          case 'mimeType':
            comparison = compareStrings(left.mimeType, right.mimeType);
            break;
          case 'source':
            comparison = compareStrings(getSourceSortValue(left), getSourceSortValue(right));
            break;
          case 'size':
            comparison = left.size - right.size;
            break;
          case 'agent':
            comparison = compareStrings(leftAgentLabel, rightAgentLabel);
            break;
          case 'updatedAt':
          default:
            comparison = new Date(left.updatedAt).getTime() - new Date(right.updatedAt).getTime();
            break;
        }

        if (comparison === 0) {
          comparison = compareStrings(left.originalName || left.displayName, right.originalName || right.displayName);
        }

        return sortState.order === 'asc' ? comparison : -comparison;
      });
  }, [activeTab, isOpen, items, orphanFilter, sortState.field, sortState.order, t, workflowId]);

  if (!isOpen || !workflowId) {
    return null;
  }

  const visibleOrphanCount = visibleItems.filter((item) => item.isOrphan).length;
  const tabs: Array<{ id: WorkflowMediaStorageMode; label: string }> = [
    { id: 'db', label: t('bos_media_tab_db', 'BDD') },
    { id: 'workspace', label: t('bos_media_tab_workspace', 'Workspace') },
    { id: 'cloud', label: t('bos_media_tab_cloud', 'Cloud') },
  ];
  const orphanFilterSummary =
    orphanFilter === 'only'
      ? t('bos_media_orphan_filter_only_summary', 'Vue orphelins uniquement')
      : orphanFilter === 'include'
        ? t('bos_media_orphan_filter_include_summary', 'Orphelins inclus')
        : t('bos_media_orphan_filter_exclude_summary', 'Orphelins masques');

  const renderSortIndicator = (field: SortField) => {
    if (sortState.field !== field) {
      return <span className="text-slate-600">↕</span>;
    }

    return <span className="text-cyan-300">{sortState.order === 'asc' ? '↑' : '↓'}</span>;
  };

  const renderColumnHeader = (field: SortField, label: string, align: 'left' | 'right' = 'left') => (
    <button
      type="button"
      onClick={() => handleSort(field)}
      className={`inline-flex w-full items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300 transition hover:text-white ${align === 'right' ? 'justify-end' : 'justify-start'}`}
    >
      <span>{label}</span>
      {renderSortIndicator(field)}
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      {/* ⭐ 2026-11-21 : modale un peu plus large (max-w-[88rem]) et beaucoup plus haute (h-[95vh])
          pour des aperçus de fichiers/images confortables */}
      <div className="flex h-[95vh] w-full max-w-[88rem] flex-col overflow-hidden rounded-2xl border border-cyan-500/20 bg-slate-950 shadow-[0_32px_120px_rgba(15,23,42,0.55)]">
        <div className="border-b border-slate-800 bg-slate-900/90 px-6 py-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.32em] text-cyan-300/70">{t('bos_media_kicker', 'Livraison BOS Media')}</p>
              <h2 className="mt-2 text-2xl font-semibold text-slate-50">{t('bos_media_title', 'Media du workflow')}</h2>
              <p className="mt-1 text-sm text-slate-400">
                {workflowName
                  ? `${t('bos_media_workflow_label', 'Workflow actif')} : ${workflowName}`
                  : t('bos_media_workflow_missing', 'Aucun workflow actif selectionne.')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('bos_media_close', 'Fermer')}
              title={t('bos_media_close', 'Fermer')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-rose-400/45 bg-rose-500/15 text-rose-100 transition hover:border-rose-300 hover:bg-rose-500/25 hover:text-white"
            >
              <CloseIcon width={18} height={18} />
            </button>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-full border px-4 py-2 text-sm transition ${
                  activeTab === tab.id
                    ? 'border-cyan-400 bg-cyan-500/15 text-cyan-100'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                {tab.label} ({counts[tab.id] ?? 0})
              </button>
            ))}
          </div>
        </div>

        <div className="border-b border-slate-800 bg-slate-900/60 px-6 py-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto]">
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('bos_media_search_placeholder', 'Rechercher un media, un agent ou un type MIME')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-400"
            />
            <input
              type="search"
              value={mimeFilter}
              aria-label={t('bos_media_mime_filter_label', 'Filtre type MIME')}
              onChange={(event) => setMimeFilter(event.target.value)}
              placeholder={t('bos_media_mime_filter_placeholder', 'Filtrer par type MIME')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-400"
            />
            <input
              type="search"
              value={agentFilter}
              aria-label={t('bos_media_agent_filter_label', 'Filtre agent')}
              onChange={(event) => setAgentFilter(event.target.value)}
              placeholder={t('bos_media_agent_filter_placeholder', 'Filtrer par agent')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-400"
            />
            <select
              value={orphanFilter}
              aria-label={t('bos_media_orphan_filter_label', 'Filtre orphelins')}
              onChange={(event) => setOrphanFilter(event.target.value as OrphanFilterValue)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-400"
            >
              <option value="exclude">{t('bos_media_orphan_filter_exclude', 'Masquer les orphelins')}</option>
              <option value="include">{t('bos_media_orphan_filter_include', 'Inclure les orphelins')}</option>
              <option value="only">{t('bos_media_orphan_filter_only', 'Seulement les orphelins')}</option>
            </select>
            <div className="mt-3 flex items-center justify-end rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-300 xl:mt-0">
              {t('bos_media_sort_hint', 'Colonnes triables')}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-100">
              {orphanFilterSummary}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-300">
              {visibleOrphanCount} {t('bos_media_orphan_visible_count', 'orphelin(s) visible(s)')}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {feedback ? (
            <div className="mb-4 rounded-2xl border border-cyan-500/20 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-50">{feedback}</div>
          ) : null}
          {isLoading ? (
            <div className="flex h-48 items-center justify-center text-sm text-slate-400">
              {t('bos_media_loading', 'Chargement du catalogue media...')}
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</div>
          ) : visibleItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 px-6 py-10 text-center text-sm text-slate-400">
              {t('bos_media_empty_state', 'Aucun media ne correspond a cet onglet pour le moment.')}
            </div>
          ) : (
            <div
              data-testid="bos-media-table-scroll"
              className="overflow-auto rounded-2xl border border-slate-800 bg-slate-900/70 shadow-[0_16px_40px_rgba(15,23,42,0.22)]"
            >
              <table className="min-w-full table-fixed border-collapse text-sm text-slate-200">
                <thead className="sticky top-0 z-[1] bg-slate-950/95 backdrop-blur">
                  <tr className="border-b border-slate-800">
                    {/* ⭐ Actions en PREMIERE colonne, icônes seules (intitulés en infobulle) */}
                    <th className="w-[110px] px-3 py-3 text-left">
                      <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">
                        {t('bos_media_col_actions', 'Actions')}
                      </span>
                    </th>
                    <th className="w-[20%] px-4 py-3 text-left">{renderColumnHeader('name', t('bos_media_col_name', 'Nom'))}</th>
                    <th className="w-[12%] px-4 py-3 text-left">{renderColumnHeader('mimeType', t('bos_media_col_mime', 'Type MIME'))}</th>
                    {/* ⭐ Source : largeur fixe, contenu tronqué aux 30 derniers caractères */}
                    <th className="w-[200px] px-4 py-3 text-left">{renderColumnHeader('source', t('bos_media_col_source', 'Source'))}</th>
                    <th className="w-[9%] px-4 py-3 text-right">
                      {renderColumnHeader('size', t('bos_media_col_size', 'Taille'), 'right')}
                    </th>
                    <th className="w-[13%] px-4 py-3 text-left">{renderColumnHeader('agent', t('bos_media_col_agent', 'Agent'))}</th>
                    <th className="w-[14%] px-4 py-3 text-left">
                      {renderColumnHeader('updatedAt', t('bos_media_col_updated', 'Mise a jour'))}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((item) => {
                    const agentLabel = getAgentLabel(item, t('bos_media_unknown_agent', 'Inconnu'));
                    const sourceLabel = getSourceLabel(item, t);
                    const rowActionLoading = activeAction?.itemId === item.mediaId;
                    const previewActionLabel = t('bos_media_action_preview', canRenderPreview(item.mimeType) ? 'Apercu' : 'Ouvrir');
                    const downloadActionLabel = t('bos_media_action_download', 'Telecharger');
                    const deleteActionLabel = t('bos_media_action_delete', 'Supprimer');
                    const loadingLabel = t('bos_media_action_loading', 'Traitement...');
                    return (
                      <tr key={item.mediaId} className="border-b border-slate-800/80 align-top last:border-b-0 hover:bg-slate-900/90">
                        {/* ⭐ Actions en PREMIERE colonne : icônes seules, intitulés en infobulle standard (.info-bubble) */}
                        <td className="w-[110px] px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePreview(item)}
                              disabled={rowActionLoading}
                              aria-label={previewActionLabel}
                              data-testid={`bos-media-action-preview-${item.mediaId}`}
                              className="group relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-cyan-500/30 bg-cyan-500/10 text-cyan-100 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <EyeIcon width={15} height={15} />
                              <span className="info-bubble info-bubble-sm">
                                {rowActionLoading && activeAction?.action === 'preview' ? loadingLabel : previewActionLabel}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(item)}
                              disabled={rowActionLoading}
                              aria-label={downloadActionLabel}
                              data-testid={`bos-media-action-download-${item.mediaId}`}
                              className="group relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-700 bg-slate-950 text-slate-200 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <DownloadIcon width={15} height={15} />
                              <span className="info-bubble info-bubble-sm">
                                {rowActionLoading && activeAction?.action === 'download' ? loadingLabel : downloadActionLabel}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              disabled={rowActionLoading}
                              aria-label={deleteActionLabel}
                              data-testid={`bos-media-action-delete-${item.mediaId}`}
                              className="group relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-100 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <TrashIcon width={15} height={15} />
                              <span className="info-bubble info-bubble-sm">
                                {rowActionLoading && activeAction?.action === 'delete' ? loadingLabel : deleteActionLabel}
                              </span>
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-50" title={item.originalName}>
                              {item.originalName}
                            </p>
                            {item.isOrphan ? (
                              <p className="mt-1 truncate text-xs text-amber-200" title={item.orphanReason || undefined}>
                                {t('bos_media_orphan_badge', 'Orphelin')}
                                {item.orphanReason ? ` · ${item.orphanReason}` : ''}
                              </p>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="truncate text-slate-300" title={item.mimeType}>
                            {item.mimeType}
                          </p>
                        </td>
                        {/* ⭐ Source : largeur fixe (w-[200px]), contenu tronqué aux 30 derniers caractères ;
                            clic sur la case = sélection du texte */}
                        <td className="w-[200px] px-4 py-3">
                          <div className="min-w-0 space-y-1">
                            {sourceLabel ? (
                              <p className="truncate text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200" title={sourceLabel}>
                                {sourceLabel}
                              </p>
                            ) : null}
                            {item.sourceExecutionId ? (
                              <p className="truncate text-xs text-slate-400" title={item.sourceExecutionId}>
                                {t('bos_media_source_execution', 'Execution')} : {item.sourceExecutionId}
                              </p>
                            ) : null}
                            <p
                              className="truncate text-slate-300 cursor-pointer"
                              onClick={selectTextOnClick}
                              data-testid={`bos-media-source-${item.mediaId}`}
                            >
                              {truncateTail(item.canonicalLocator, 30)}
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right text-slate-300">{formatBytes(item.size)}</td>
                        <td className="px-4 py-3">
                          <p className="truncate text-slate-300" title={agentLabel}>
                            {agentLabel}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-300">{formatDate(item.updatedAt)}</p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {previewState ? (
          <div className="border-t border-slate-800 bg-slate-950/95 px-6 py-5">
            {/* ⭐ 2026-11-21 : le bouton « Fermer l'aperçu » passe à GAUCHE, à la place du kicker
                « Aperçu actif » (supprimé). Bouton conforme charte : composant partagé `Button`,
                `variant="outline" tone="red"` (action de fermeture = rouge), `data-testid` dédié. */}
            <div className="mb-4 flex items-center gap-4">
              <Button
                type="button"
                variant="outline"
                tone="red"
                onClick={() => replacePreview(null)}
                data-testid="bos-media-preview-close"
                className="flex-shrink-0"
              >
                {t('bos_media_preview_close', "Fermer l'apercu")}
              </Button>
              <div>
                <h3 className="text-lg font-semibold text-slate-50">{previewState.item.originalName}</h3>
                <p className="mt-1 text-sm text-slate-400">{previewState.mimeType}</p>
              </div>
            </div>
            {/* ⭐ 2026-11-21 : 80vh pour accompagner la modale h-[95vh] (aperçus plein écran confortables) */}
            <div
              data-testid="bos-media-preview-scroll"
              className="max-h-[80vh] overflow-auto rounded-2xl border border-slate-800 bg-slate-950/60 p-4"
            >
              <div className="flex min-h-full items-start justify-center">{renderPreviewContent()}</div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default BosMediaModal;
