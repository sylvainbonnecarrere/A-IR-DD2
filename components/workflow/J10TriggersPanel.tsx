/**
 * @file components/workflow/J10TriggersPanel.tsx
 * @description UX H3 (2026-12-29) — Panneau « Webhooks » de la page
 * Triggers & Webhooks (/tim/triggers). Refonte complète :
 * - presenting simple comme les prototypes/POC : blocs créés par
 *   l'utilisateur avec bouton « Ajouter au workflow » ;
 * - création/modification/suppression des blocs WEBHOOKS uniquement —
 *   le CRON appartient EXCLUSIVEMENT à la page Scheduling (/tim/scheduling) ;
 * - formulaire SANS CRON : nom uniquement (le backend .strict() n'accepte
 *   pas de description — US backend séparée pour la persister) ;
 * - JARGON SUPPRIMÉ (enabled/deployed/breakpoint) : affichage UX simple
 *   (diode armé/désarmé + libellés lisibles) ;
 * - webhooks : nom + explication métier puis URL publique en lecture seule
 *   avec copie/test après création — JAMAIS de secret.
 *
 * Le composant est utilisé par TimEventsPage (/tim/triggers). Les triggers
 * CRON sont gérés par TimSchedulingPage (/tim/scheduling).
 */

import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import {
  isValidJ10WorkflowId,
  j10RuntimeService,
  type J10CreateTriggerInput,
  type J10Result,
  type J10WorkflowTrigger,
} from '../../services/j10RuntimeService';
import { syncJ10TriggerNode, buildJ10TriggerV2Node } from '../../services/j10TriggerNode';
import { WorkflowNodeService } from '../../services/workflowService';
import { readStoredAuthDataForSession } from '../../utils/authSessionService';
import { Modal, Button } from '../UI';
import { EditIcon, TrashIcon } from '../Icons';

interface J10TriggersPanelProps {
  workflowId?: string | null;
  defaultCreateOpen?: boolean;
  onTriggerCreated?: (trigger: J10WorkflowTrigger) => void;
  /** H3 : contrôle externe de la modale de création (bouton dans le header
   *  de TimEventsPage). Si non fourni, le panel gère son propre état. */
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
}

type Notice = { kind: 'ok' | 'error'; text: string } | null;
type Failure = Extract<J10Result<unknown>, { ok: false }>;

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('copy failed');
}

export const J10TriggersPanel: React.FC<J10TriggersPanelProps> = ({
  workflowId: workflowIdProp,
  defaultCreateOpen = false,
  onTriggerCreated,
  createOpen: createOpenProp,
  onCreateOpenChange,
}) => {
  const { t } = useLocalization();
  const storeWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflowId = workflowIdProp === undefined ? (storeWorkflowId ?? '') : (workflowIdProp ?? '');
  const validId = isValidJ10WorkflowId(workflowId);
  const [triggers, setTriggers] = useState<J10WorkflowTrigger[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [internalCreateOpen, setInternalCreateOpen] = useState(defaultCreateOpen);
  // Contrôle externe (H3) ou interne.
  const createOpen = createOpenProp !== undefined ? createOpenProp : internalCreateOpen;
  const setCreateOpen = (open: boolean) => {
    if (onCreateOpenChange) onCreateOpenChange(open);
    else setInternalCreateOpen(open);
  };
  const [editing, setEditing] = useState<J10WorkflowTrigger | null>(null);
  const [name, setName] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  // US-QA-TIM point 2 : modale « Ajouter au workflow » — nom d'instance.
  const [instanceTarget, setInstanceTarget] = useState<J10WorkflowTrigger | null>(null);
  const [instanceName, setInstanceName] = useState('');

  const failureText = useCallback(
    (failure: Failure, fallback: string) => {
      if (failure.code === 'DEPLOYMENT_NOT_ACTIVE') return t('j10_trigger_error_deployment_inactive');
      if (failure.code === 'TRIGGER_DISARMED') return t('j10_trigger_disarmed_no_run');
      if (failure.code === 'VAULT_UNAVAILABLE') return t('j10_trigger_error_vault');
      return failure.message || t(fallback);
    },
    [t],
  );

  const refresh = useCallback(async () => {
    if (!validId) {
      setTriggers([]);
      return;
    }
    setLoading(true);
    const result = await j10RuntimeService.listTriggers(workflowId);
    if (result.ok) {
      // H3 : la page Triggers & Webhooks n'affiche QUE les webhooks —
      // les triggers CRON sont gérés par la page Scheduling.
      const all = Array.isArray(result.data.triggers) ? result.data.triggers : [];
      setTriggers(all.filter((trigger) => trigger.kind === 'webhook'));
    } else {
      const failure = result as Failure;
      setNotice({ kind: 'error', text: failureText(failure, 'j10_trigger_error_list') });
    }
    setLoading(false);
  }, [failureText, validId, workflowId]);

  useEffect(() => {
    setTriggers([]);
    setNotice(null);
    void refresh();
  }, [refresh]);

  const openEdit = (trigger: J10WorkflowTrigger) => {
    setEditing(trigger);
    setName(trigger.name ?? '');
    setCreateOpen(true);
  };

  const saveWebhook = async (event: FormEvent) => {
    event.preventDefault();
    if (!validId || busyKey) return;
    if (!name.trim()) {
      setNotice({ kind: 'error', text: t('j10_webhook_name_required', 'Le nom est obligatoire.') });
      return;
    }
    setBusyKey('save');
    setNotice(null);
    try {
      if (editing) {
        // Backend : updateTriggerBodySchema est .strict() — SEULS name /
        // cronExpression / timezone / missedRuns sont acceptés. PAS de
        // description (US backend séparée pour la persister).
        const result = await j10RuntimeService.updateTrigger(workflowId, editing.triggerKey, {
          name: name.trim(),
        });
        if (result.ok) {
          setTriggers((current) =>
            current.map((candidate) => (candidate.triggerKey === result.data.trigger.triggerKey ? result.data.trigger : candidate)),
          );
          setNotice({ kind: 'ok', text: t('j10_webhook_updated', 'Webhook mis à jour') });
          setCreateOpen(false);
        } else {
          setNotice({ kind: 'error', text: failureText(result as Failure, 'j10_trigger_error_update') });
        }
      } else {
        // Backend : createTriggerBodySchema webhook est .strict() — SEULS
        // kind + name sont acceptés. PAS de description (rejetée en 400).
        const input: J10CreateTriggerInput = { kind: 'webhook', name: name.trim() };
        const result = await j10RuntimeService.createTrigger(workflowId, input);
        if (result.ok) {
          const trigger = result.data.trigger;
          setTriggers((current) => [...current.filter((c) => c.triggerKey !== trigger.triggerKey), trigger]);
          syncJ10TriggerNode(trigger, workflowId);
          onTriggerCreated?.(trigger);
          setNotice({ kind: 'ok', text: t('j10_webhook_created', 'Webhook créé — URL publique disponible ci-dessous') });
          setCreateOpen(false);
        } else {
          setNotice({ kind: 'error', text: failureText(result as Failure, 'j10_trigger_error_create') });
        }
      }
    } finally {
      setBusyKey(null);
    }
  };

  const deleteWebhook = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    if (!window.confirm(t('j10_webhook_delete_confirm', `Supprimer le webhook « ${trigger.name} » ?`))) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = await j10RuntimeService.deleteTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      setTriggers((current) => current.filter((candidate) => candidate.triggerKey !== trigger.triggerKey));
      setNotice({ kind: 'ok', text: t('j10_webhook_deleted', 'Webhook supprimé') });
    } else {
      setNotice({ kind: 'error', text: failureText(result as Failure, 'j10_trigger_error_delete') });
    }
    setBusyKey(null);
  };

  const toggleArmed = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = trigger.armed
      ? await j10RuntimeService.disarmTrigger(workflowId, trigger.triggerKey)
      : await j10RuntimeService.armTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      setTriggers((current) =>
        current.map((candidate) => (candidate.triggerKey === result.data.trigger.triggerKey ? result.data.trigger : candidate)),
      );
      setNotice({
        kind: 'ok',
        text: result.data.trigger.armed ? t('j10_trigger_armed') : t('j10_trigger_disarmed_no_run'),
      });
    } else {
      const failure = result as Failure;
      setNotice({ kind: 'error', text: failureText(failure, 'j10_trigger_error_arm') });
      if (failure.code === 'TRIGGER_ALREADY_ARMED' || failure.code === 'TRIGGER_ALREADY_DISARMED') await refresh();
    }
    setBusyKey(null);
  };

  const testWebhook = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = await j10RuntimeService.testTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      setNotice({
        kind: 'ok',
        text: t('j10_webhook_test_ok', 'Test webhook envoyé (202)') + ` — ${result.data.testDeliveryId ?? result.data.runId ?? ''}`,
      });
    } else {
      setNotice({ kind: 'error', text: failureText(result as Failure, 'j10_trigger_error_test') });
    }
    setBusyKey(null);
  };

  const copyWebhookUrl = async (trigger: J10WorkflowTrigger) => {
    if (!trigger.webhookUrl) return;
    try {
      await copyText(trigger.webhookUrl);
      setCopiedKey(trigger.triggerKey);
      setNotice({ kind: 'ok', text: t('j10_trigger_webhook_copied') });
    } catch {
      setNotice({ kind: 'error', text: t('j10_trigger_error_copy') });
    }
  };

  // US-QA-TIM point 2 (étape 1) : ouvrir la modale de nom d'instance avant
  // l'ajout au workflow. Défaut = nom du trigger + suffixe numérique si des
  // instances du même trigger sont déjà sur la carte.
  const addToWorkflow = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    const auth = readStoredAuthDataForSession();
    if (!auth?.accessToken) {
      setNotice({ kind: 'error', text: t('j10_trigger_error_auth_required', 'Connexion requise.') });
      return;
    }
    let defaultName = trigger.name;
    try {
      const nodes = await WorkflowNodeService.getNodesByWorkflow(workflowId, {
        isAuthenticated: true,
        token: auth.accessToken,
      });
      const sameKey = nodes.filter((node) => node.data?.triggerKey === trigger.triggerKey).length;
      if (sameKey > 0) defaultName = `${trigger.name} ${sameKey + 1}`;
    } catch {
      // repli : nom du trigger sans suffixe
    }
    setInstanceName(defaultName);
    setInstanceTarget(trigger);
  };

  // US-QA-TIM point 2 (étape 2) : création effective du node avec le nom
  // d'instance (data.name, additif optionnel sans défaut zod).
  const confirmAddToWorkflow = async () => {
    let trigger = instanceTarget;
    if (!trigger || !validId || busyKey) return;
    const trimmedName = instanceName.trim() || trigger.name;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    try {
      const auth = readStoredAuthDataForSession();
      if (!auth?.accessToken) {
        setNotice({ kind: 'error', text: t('j10_trigger_error_auth_required', 'Connexion requise.') });
        return;
      }
      // H4 : tout webhook/scheduler ajouté au workflow est DÉSARMÉ par
      // défaut — l'utilisateur propose ensuite le bouton « Armer » sur le
      // node carte. On désarme le trigger backend si nécessaire.
      if (trigger.armed) {
        const disarmResult = await j10RuntimeService.disarmTrigger(workflowId, trigger.triggerKey);
        if (disarmResult.ok) {
          trigger = disarmResult.data.trigger;
        }
      }
      const node = buildJ10TriggerV2Node(trigger, workflowId, { x: 240, y: 80 }, trimmedName);
      await WorkflowNodeService.createNode(node, { isAuthenticated: true, token: auth.accessToken }, workflowId);
      setInstanceTarget(null);
      setTriggers((current) => current.map((c) => (c.triggerKey === trigger.triggerKey ? trigger : c)));
      setNotice({
        kind: 'ok',
        text: t('j10_webhook_added_to_workflow', 'Webhook ajouté au workflow (désarmé — cliquez « Armer » sur le node pour l’activer)'),
      });
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : t('j10_trigger_error_add') });
    } finally {
      setBusyKey(null);
    }
  };

  if (!validId) {
    return (
      <section data-testid="j10-triggers-panel" className="rounded-lg border border-gray-700 bg-gray-900 p-4 text-sm text-gray-400">
        {t('j10_trigger_invalid_workflow')}
      </section>
    );
  }

  return (
    <section data-testid="j10-triggers-panel" className="text-gray-100" data-webhooks-only>
      {/* H3 : boutons de création dans le header à gauche (TimEventsPage
          les monte aussi — ici en fallback si le panel est utilisé seul). */}
      {/* QA 2026-12-30 : un seul bouton Créer (header de TimEventsPage) — plus de doublon ici. */}
      <div className="flex flex-wrap items-center justify-end gap-3 mb-4">
        <button
          type="button"
          data-testid="j10-trigger-refresh"
          onClick={() => void refresh()}
          disabled={loading || Boolean(busyKey)}
          className="rounded border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 disabled:opacity-50"
        >
          {t('j10_trigger_refresh', 'Recharger')}
        </button>
      </div>

      {/* Modale de création / modification — SANS CRON (nom + explication). */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editing ? t('j10_webhook_edit_title', 'Modifier le webhook') : t('j10_webhook_create_title', 'Créer un webhook')}
        size="md"
      >
        <form onSubmit={saveWebhook} className="space-y-4" data-testid="j10-webhook-form">
          <div>
            <label htmlFor="webhook-name" className="block text-sm font-medium text-gray-300 mb-1">
              {t('name', 'Nom')}
            </label>
            <input
              id="webhook-name"
              data-testid="j10-webhook-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              required
              className="w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-red-500"
              placeholder={t('j10_webhook_name_placeholder', 'Ex. Notification clients')}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('cancel', 'Annuler')}
            </Button>
            <Button type="submit" variant="primary" tone="red" data-testid="j10-webhook-save" disabled={Boolean(busyKey)}>
              {editing ? t('save', 'Enregistrer') : t('create', 'Créer')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* US-QA-TIM point 2 : modale « Ajouter au workflow » — nom d'instance
          (défaut = nom du trigger + suffixe numérique). */}
      <Modal
        isOpen={instanceTarget !== null}
        onClose={() => setInstanceTarget(null)}
        title={t('j10_instance_name_title', 'Ajouter au workflow')}
        size="md"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void confirmAddToWorkflow();
          }}
          className="space-y-4"
          data-testid="j10-instance-name-form"
        >
          <div>
            <label htmlFor="instance-name" className="block text-sm font-medium text-gray-300 mb-1">
              {t('j10_instance_name_label', 'Nom de l’instance sur la carte')}
            </label>
            <input
              id="instance-name"
              data-testid="j10-instance-name-input"
              type="text"
              value={instanceName}
              onChange={(event) => setInstanceName(event.target.value)}
              maxLength={100}
              required
              className="w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-red-500"
              placeholder={t('j10_instance_name_placeholder', 'Ex. Notification clients 2')}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setInstanceTarget(null)}>
              {t('cancel', 'Annuler')}
            </Button>
            <Button type="submit" variant="primary" tone="red" data-testid="j10-instance-name-confirm" disabled={Boolean(busyKey)}>
              {t('j10_instance_name_confirm', 'Ajouter au workflow')}
            </Button>
          </div>
        </form>
      </Modal>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="j10-trigger-message"
          className={`mb-4 rounded border px-3 py-2 text-sm ${
            notice.kind === 'ok' ? 'border-emerald-700 bg-emerald-950/50 text-emerald-200' : 'border-red-700 bg-red-950/50 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {loading && triggers.length === 0 ? (
        <div data-testid="j10-triggers-loading" className="py-6 text-center text-sm text-gray-400">
          {t('loading')}
        </div>
      ) : triggers.length === 0 ? (
        <div data-testid="j10-triggers-empty" className="py-6 text-center text-sm text-gray-400">
          <p className="mb-3">{t('j10_webhook_empty', 'Aucun webhook configuré.')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="j10-webhook-list">
          {triggers.map((trigger) => (
            <article
              key={trigger.triggerId}
              data-testid={`j10-trigger-item-${trigger.triggerKey}`}
              className="rounded-lg border border-gray-700 bg-gray-950/50 p-4"
            >
              {/* Header du bloc : nom + diode armé/désarmé + icônes Modifier/Supprimer */}
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    data-testid={`j10-webhook-diode-${trigger.triggerKey}`}
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${trigger.armed ? 'bg-emerald-400' : 'bg-gray-500'}`}
                  />
                  <h3 className="font-medium text-white truncate">{trigger.name}</h3>
                  <span className="text-[10px] text-gray-500 flex-shrink-0">
                    {trigger.armed ? t('j10_webhook_active', 'Actif') : t('j10_webhook_inactive', 'Inactif')}
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(trigger)}
                    data-testid={`j10-webhook-edit-${trigger.triggerKey}`}
                    className="p-1 text-gray-400 hover:text-red-300 transition-colors"
                    title={t('j10_scheduler_edit', 'Modifier')}
                    aria-label={t('j10_scheduler_edit', 'Modifier')}
                  >
                    <EditIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteWebhook(trigger)}
                    data-testid={`j10-webhook-delete-${trigger.triggerKey}`}
                    className="p-1 text-gray-400 hover:text-red-400 transition-colors"
                    title={t('delete', 'Supprimer')}
                    aria-label={t('j10_webhook_delete', 'Supprimer le webhook')}
                  >
                    <TrashIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* URL publique en lecture seule + copie/test (jamais de secret). */}
              {trigger.webhookUrl && (
                <div className="flex flex-col gap-2 sm:flex-row mb-2">
                  <input
                    data-testid="j10-webhook-url"
                    data-trigger-key={trigger.triggerKey}
                    aria-label={t('j10_trigger_webhook_url', 'URL publique du webhook')}
                    readOnly
                    value={trigger.webhookUrl}
                    onFocus={(event) => event.currentTarget.select()}
                    className="min-w-0 flex-1 rounded border border-gray-700 bg-gray-900 px-3 py-2 font-mono text-xs text-gray-300"
                  />
                  <button
                    type="button"
                    data-testid={`j10-webhook-copy-${trigger.triggerKey}`}
                    onClick={() => void copyWebhookUrl(trigger)}
                    className="rounded border border-gray-600 px-3 py-2 text-xs text-gray-200 hover:bg-gray-800"
                  >
                    {copiedKey === trigger.triggerKey ? t('j10_trigger_webhook_copied') : t('j10_trigger_copy_url', 'Copier')}
                  </button>
                  <button
                    type="button"
                    data-testid={`j10-trigger-test-${trigger.triggerKey}`}
                    onClick={() => void testWebhook(trigger)}
                    disabled={Boolean(busyKey)}
                    className="rounded bg-cyan-800 px-3 py-2 text-xs text-cyan-100 hover:bg-cyan-700 disabled:opacity-50"
                  >
                    {t('j10_webhook_test', 'Tester')}
                  </button>
                </div>
              )}

              {/* Actions du bloc : Armer/Désarmer + Ajouter au workflow. */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-800">
                <button
                  type="button"
                  data-testid={`j10-trigger-arm-toggle-${trigger.triggerKey}`}
                  aria-pressed={trigger.armed}
                  onClick={() => void toggleArmed(trigger)}
                  disabled={Boolean(busyKey)}
                  className={`rounded px-3 py-1.5 text-xs disabled:opacity-50 ${
                    trigger.armed ? 'bg-emerald-800 text-emerald-100' : 'bg-gray-700 text-gray-200'
                  }`}
                >
                  {trigger.armed ? t('j10_trigger_disarm', 'Désactiver') : t('j10_trigger_arm', 'Activer')}
                </button>
                <button
                  type="button"
                  data-testid={`j10-webhook-add-${trigger.triggerKey}`}
                  onClick={() => void addToWorkflow(trigger)}
                  disabled={Boolean(busyKey)}
                  className="rounded border border-red-600/60 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950/60 disabled:opacity-50"
                >
                  {t('j10_webhook_add_to_workflow', 'Ajouter au workflow')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default J10TriggersPanel;
