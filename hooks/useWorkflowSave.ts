/**
 * @file hooks/useWorkflowSave.ts
 * @description Hook de sauvegarde unifié (US-J10-E05 — Jalon 2).
 *
 * Branché sur `useDesignStore` (source unique du graphe V2) :
 * - suit les changements nodes/edges → `isDirty` ;
 * - auto-save avec debounce 1–5 s quand `saveMode === 'auto'` ;
 * - `flushSave()` : annule le debounce en attente + sauvegarde immédiate si
 *   dirty (utilisé par `flushBeforePublish`) ;
 * - émet les toasts via `NotificationContext` unifié (dédup clé `workflow-save`).
 *
 * Le hook ne fait AUCUNE requête en mode invité / backend down / état non
 * modifiable (zero-secret + règle « zéro requête j10 en invité »).
 */

import { useCallback, useEffect, useRef } from 'react';

import { useDesignStore } from '../stores/useDesignStore';
import { useWorkflowSaveStore } from '../stores/useWorkflowSaveStore';
import { useAuth } from '../contexts/AuthContext';
import { useNotificationsOptional } from '../contexts/NotificationContext';
import { useLocalization } from '../hooks/useLocalization';
import { useSaveMode } from '../hooks/useSaveMode';
import { PersistenceService } from '../services/persistenceService';
import { isBackendDown } from '../utils/backendReachability';
import type { V2WorkflowNode, V2WorkflowEdge } from '../types';

const INVALID_WORKFLOW_IDS = new Set(['default-workflow', 'new-workflow', 'temp-workflow', 'placeholder', '']);

function isValidWorkflowId(workflowId: string | null | undefined): workflowId is string {
  return !!workflowId && !INVALID_WORKFLOW_IDS.has(workflowId.toLowerCase()) && /^[a-f\d]{24}$/i.test(workflowId);
}

interface UseWorkflowSaveOptions {
  workflowId: string | null | undefined;
  workflowName?: string;
  /** Vrai si l'état courant permet l'édition (workshop / publish_failed). */
  editable: boolean;
  /** Debounce auto-save en ms (défaut 2000, borné 1000–5000 — audit §4.2). */
  debounceMs?: number;
  canvasState?: { zoom: number; panX: number; panY: number };
}

interface UseWorkflowSaveReturn {
  /** Sauvegarde immédiate (annule le debounce). Retourne true si succès. */
  flushSave: () => Promise<boolean>;
  /** Sauvegarde manuelle (clic sur S). */
  saveManual: () => Promise<boolean>;
}

export function useWorkflowSave({
  workflowId,
  workflowName,
  editable,
  debounceMs = 2000,
  canvasState,
}: UseWorkflowSaveOptions): UseWorkflowSaveReturn {
  const { t } = useLocalization();
  const notifications = useNotificationsOptional();
  const { isAuthenticated, accessToken } = useAuth();
  // US-QA point 4 : charger la préférence persistée de mode de sauvegarde AU
  // MONTAGE du canvas (sinon elle n'est lue que lorsque Settings est ouvert) ;
  // useSaveMode propage le mode à useWorkflowSaveStore (bouton S + auto-save)
  // sans rechargement. En invité : lecture localStorage uniquement, aucune requête.
  useSaveMode();
  const nodes = useDesignStore((state) => state.nodes);
  const edges = useDesignStore((state) => state.edges);
  const designWorkflowId = useDesignStore((state) => state.currentWorkflowId);

  const { saveMode, isDirty, setDirty, setSaving, markSaved, markError, setIndicator, registerSaveHandlers } = useWorkflowSaveStore();

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevHashRef = useRef<string>('');
  const isSavingRef = useRef(false);

  const effectiveWorkflowId = workflowId || designWorkflowId;
  const canSave = isAuthenticated && !!accessToken && isValidWorkflowId(effectiveWorkflowId) && editable && !isBackendDown();

  const toast = useCallback(
    (tone: 'green' | 'orange' | 'red', message: string, duration?: number) => {
      // Title court + message détaillé — éviter le doublon visuel.
      const title =
        tone === 'green'
          ? t('j10_toast_success', 'Succès')
          : tone === 'orange'
            ? t('j10_toast_warning', 'Attention')
            : t('j10_toast_error', 'Erreur');
      notifications?.addNotification({
        id: 'workflow-save', // déduplication : un seul toast de sauvegarde à la fois
        tone,
        title,
        message,
        duration: duration ?? (tone === 'red' ? 0 : 4000),
      });
    },
    [notifications, t],
  );

  const performSave = useCallback(async (): Promise<boolean> => {
    if (isSavingRef.current || !canSave) return false;
    isSavingRef.current = true;
    setSaving(true);
    setIndicator('saving');
    toast('orange', t('j10_save_auto_in_progress', 'Enregistrement automatique…'), 3000);

    try {
      const result = await PersistenceService.saveWorkflow(
        {
          id: effectiveWorkflowId as string,
          name: workflowName,
          canvasState,
          nodes: nodes.map((n: V2WorkflowNode) => ({
            id: n.id,
            type: n.type,
            position: n.position,
            data: n.data as Record<string, unknown>,
          })),
          edges: edges.map((e: V2WorkflowEdge) => ({
            id: e.id,
            source: e.source,
            target: e.target,
            type: e.type,
          })),
        },
        { isAuthenticated, accessToken: accessToken || undefined },
      );

      if (result.success) {
        markSaved();
        toast('green', t('j10_save_auto_done', 'Modifications enregistrées automatiquement'));
        return true;
      }
      markError(result.error || t('j10_deploy_error'));
      toast('red', t('j10_save_error', 'Échec de la sauvegarde — modifications non enregistrées'));
      return false;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      markError(message);
      toast('red', t('j10_save_error', 'Échec de la sauvegarde — modifications non enregistrées'));
      return false;
    } finally {
      isSavingRef.current = false;
      setSaving(false);
    }
  }, [
    canSave,
    effectiveWorkflowId,
    workflowName,
    canvasState,
    nodes,
    edges,
    isAuthenticated,
    accessToken,
    setSaving,
    setIndicator,
    markSaved,
    markError,
    toast,
    t,
  ]);

  // Watch design store changes → dirty tracking + auto-save scheduling.
  useEffect(() => {
    const hash = JSON.stringify({
      nodes: nodes.map((n) => ({ id: n.id, position: n.position, data: n.data })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    });
    if (hash === prevHashRef.current) return;
    const hadPrevious = prevHashRef.current !== '';
    prevHashRef.current = hash;
    if (!hadPrevious || !canSave) return;

    setDirty(true);

    if (saveMode === 'auto' && editable) {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      setIndicator('saving');
      toast('orange', t('j10_save_auto_in_progress', 'Enregistrement automatique…'), 3000);
      debounceTimerRef.current = setTimeout(
        () => {
          debounceTimerRef.current = null;
          void performSave();
        },
        Math.min(Math.max(debounceMs, 1000), 5000),
      );
    }
  }, [nodes, edges, canSave, saveMode, editable, debounceMs, setDirty, setIndicator, toast, t, performSave]);

  // Cleanup debounce on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  // Reset dirty tracking when workflow changes.
  useEffect(() => {
    prevHashRef.current = '';
    setDirty(false);
  }, [effectiveWorkflowId, setDirty]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    // Annule le debounce en attente (US-J10-E05 §4.3).
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!isDirty || !canSave) return true; // rien à sauvegarder
    return performSave();
  }, [isDirty, canSave, performSave]);

  const saveManual = useCallback(async (): Promise<boolean> => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!canSave) return false;
    setSaving(true);
    setIndicator('saving');
    const ok = await performSave();
    if (ok) {
      toast('green', t('j10_save_manual_done', 'Workflow enregistré'));
    } else {
      toast('red', t('j10_save_error', 'Échec de la sauvegarde — modifications non enregistrées'));
    }
    return ok;
  }, [canSave, performSave, setSaving, setIndicator, toast, t]);

  // US-J10-E05 : expose flushSave/saveManual au store pour flushBeforePublish
  // (menu de publication) et le bouton S (WorkflowSaveButton).
  // Utilise des refs pour éviter les boucles de re-rendu : les handlers sont
  // mis à jour dans une ref, le store n'est appelé qu'une fois au mount.
  const handlersRef = useRef({ flushSave, saveManual });
  handlersRef.current = { flushSave, saveManual };

  useEffect(() => {
    registerSaveHandlers({
      flushSave: (...args) => handlersRef.current.flushSave(...args),
      saveManual: (...args) => handlersRef.current.saveManual(...args),
    });
    return () => registerSaveHandlers({ flushSave: async () => true, saveManual: async () => false });
  }, [registerSaveHandlers]);

  return { flushSave, saveManual };
}

export default useWorkflowSave;
