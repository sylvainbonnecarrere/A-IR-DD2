/**
 * @file components/TimSchedulingPage.tsx
 * @description US-J10-23 — première page réelle de TIM « Scheduling » (charte
 * TIM = dominante ROUGE) : gestion des schedulers/triggers du workflow courant.
 *
 * - header avec bouton « Créer un scheduler » (`j10-scheduler-create`) ;
 * - schedulers affichés PAR BLOC (`j10-scheduler-block-<triggerKey>`) : nom,
 *   expression CRON lisible + brute, déployé ou non (release active), nombre de
 *   runs, lien webhook copiable (jamais le secret), activité (armé/désarmé,
 *   dernier run, prochain lancement) ;
 * - boutons par bloc : modifier (`j10-scheduler-edit-<key>`), supprimer
 *   (`j10-scheduler-delete-<key>`), « ajouter au workflow »
 *   (`j10-scheduler-add-<key>` — synchronise dans le store le nœud V2 LIÉ au
 *   trigger, auto-créé à la création (#147, `trigger.nodeId`), relu du graphe
 *   V2 canonique — jamais de doublon ; création en repli si absent du graphe),
 *   armer/désarmer, tester ;
 * - formulaire création/modification (`j10-scheduler-form`) : nom OBLIGATOIRE
 *   (zod `min(1).max(120)` client + contrat), saisie CRON simplifiée par presets
 *   (`utils/j10CronPresets.ts`) → expression générée + affichée lisible,
 *   timezone affichée ;
 * - liste vide : état explicite + CTA « Créer un scheduler` ;
 * - `?edit=<triggerKey>` dans l'URL ouvre le formulaire pré-rempli (bouton
 *   « éditer » du node CRON rouge sur la carte) ;
 * - US-J10-25 (insight-25 prop. 2) : sélecteur multi-workflow en header quand
 *   l'utilisateur possède plusieurs workflows — la page scope triggers/runs sur
 *   le workflow CHOISI (défaut = workflow courant du canvas) ; « ajouter au
 *   workflow » est désactivé hors workflow canvas (nœuds du store design).
 *
 * L'API garde l'expression CRON + timezone — les presets sont générés côté
 * client uniquement (règle notée, insight 25).
 */

import React, { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import { z } from 'zod';

import { RobotId, type V2WorkflowNode } from '../types';
import { LIFECYCLE_UI, type WorkflowLifecycleState } from '../types/workflow/lifecycle.contract';
import { useDesignStore } from '../stores/useDesignStore';
import { useAppShellStore } from '../stores/useAppShellStore';
import { useLocalization } from '../hooks/useLocalization';
import { Button, Card, Modal } from './UI';
import { RobotIndicator } from './RobotPageChrome';
import { PlusIcon, ClockIcon, CloseIcon, EditIcon } from './Icons';
import { isValidJ10WorkflowId, j10RuntimeService, type J10Result, type J10WorkflowTrigger } from '../services/j10RuntimeService';
import { buildJ10TriggerV2Node } from '../services/j10TriggerNode';
import { WorkflowNodeService, type PersistenceOptions } from '../services/workflowService';
import { readStoredAuthDataForSession } from '../utils/authSessionService';
import { buildCronFromPreset, describeCronExpression, type CronPresetKind } from '../utils/j10CronPresets';

interface TimSchedulingPageProps {
  onNavigateToWorkflow?: () => void;
}

type Notice = { kind: 'ok' | 'error'; text: string } | null;
type Failure = Extract<J10Result<unknown>, { ok: false }>;

const schedulerNameSchema = z.string().trim().min(1).max(120);

type SchedulerFormState = {
  mode: 'create' | 'edit';
  triggerKey?: string;
  kind: 'cron' | 'webhook';
  name: string;
  preset: CronPresetKind;
  value: string;
  datetimeLocal: string;
  timezone: string;
};

function initialForm(timezone: string): SchedulerFormState {
  return { mode: 'create', kind: 'cron', name: '', preset: 'minutes', value: '15', datetimeLocal: '', timezone };
}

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

export const TimSchedulingPage: React.FC<TimSchedulingPageProps> = ({ onNavigateToWorkflow }) => {
  const { t } = useLocalization();
  const storeWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  // US-J10-E03 (audit v3 §2.1) : le workflow scopé EST le workflow courant du
  // store design — le sélecteur multi-workflows est RETIRÉ (source unique de
  // changement = « Gérer ses workflows »). Tous les appels ci-dessous sont
  // donc automatiquement scopés au workflow courant.
  const workflowId = storeWorkflowId ?? '';
  const validId = isValidJ10WorkflowId(workflowId);
  // Le workflow scopé est par construction celui du canvas.
  const isCanvasWorkflow = true;

  const defaultTimezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);

  const [triggers, setTriggers] = useState<J10WorkflowTrigger[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [form, setForm] = useState<SchedulerFormState>(() => initialForm(defaultTimezone));
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // US-QA-TIM point 3 : nodes V2 du workflow courant (comptage des instances
  // par trigger sur la carte) + état de publication résolu serveur (header).
  const [canvasNodes, setCanvasNodes] = useState<V2WorkflowNode[]>([]);
  const [lifecycleState, setLifecycleState] = useState<WorkflowLifecycleState | null>(null);
  // US-QA-TIM point 2 : modale « Ajouter au workflow » — nom d'instance
  // (aussi sur la page Scheduling, comme le panel Triggers & Webhooks).
  const [instanceTarget, setInstanceTarget] = useState<J10WorkflowTrigger | null>(null);
  const [instanceName, setInstanceName] = useState('');

  const failureText = useCallback(
    (failure: Failure, fallback: string) => {
      if (failure.code === 'INVALID_CRON_EXPRESSION') return t('j10_trigger_error_invalid_cron');
      if (failure.code === 'INVALID_TIMEZONE') return t('j10_trigger_error_invalid_timezone');
      if (failure.code === 'DEPLOYMENT_NOT_ACTIVE') return t('j10_trigger_error_deployment_inactive');
      if (failure.code === 'TRIGGER_DISARMED') return t('j10_trigger_disarmed_no_run');
      if (failure.code === 'VAULT_UNAVAILABLE') return t('j10_trigger_error_vault');
      if (failure.code === 'RUN_NOT_TERMINAL') return t('workflow.j10.deleteRunNotTerminal', 'Run non terminal');
      return failure.message || t(fallback);
    },
    [t],
  );

  const refresh = useCallback(async () => {
    if (!validId) {
      setTriggers([]);
      setCanvasNodes([]);
      setLifecycleState(null);
      return;
    }
    setLoading(true);
    const auth = readStoredAuthDataForSession();
    // US-QA-TIM point 3 : lecture parallèle triggers + graphe V2 (instances
    // par trigger sur la carte) + état de deployment (lifecycleState). Un
    // échec de lecture graphe/deployment ne bloque pas la liste des triggers.
    const [result, nodes, deploymentResult] = await Promise.all([
      j10RuntimeService.listTriggers(workflowId),
      auth?.accessToken
        ? WorkflowNodeService.getNodesByWorkflow(workflowId, { isAuthenticated: true, token: auth.accessToken }).catch(
            () => [] as V2WorkflowNode[],
          )
        : Promise.resolve([] as V2WorkflowNode[]),
      j10RuntimeService.getDeployment(workflowId),
    ]);
    setCanvasNodes(nodes);
    if (deploymentResult.ok) {
      setLifecycleState(deploymentResult.data.deployment?.lifecycleState ?? null);
    }
    if (result.ok) {
      setTriggers(Array.isArray(result.data.triggers) ? result.data.triggers : []);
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

  // Polling automatique : lastRunAt / nextRunAt évoluent côté serveur
  // (exécutions CRON) sans interaction utilisateur. Sans refresh périodique,
  // les blocs Scheduling restent figés sur les données du montage.
  useEffect(() => {
    if (!validId) return;
    const interval = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(interval);
  }, [validId, refresh]);

  // ?edit=<triggerKey> (navigation SPA via useAppShellStore) : le bouton
  // « éditer » du node CRON rouge ouvre le formulaire Scheduling pré-rempli.
  // Le param est CONSOMMÉ (retour à /tim/scheduling) pour ne pas rouvrir le
  // formulaire à chaque refresh de la liste.
  const currentPath = useAppShellStore((state) => state.currentPath);
  useEffect(() => {
    if (!validId || triggers.length === 0) return;
    const editKey = new URLSearchParams(currentPath.split('?')[1] ?? '').get('edit');
    if (!editKey) return;
    const trigger = triggers.find((candidate) => candidate.triggerKey === editKey);
    if (!trigger) return;
    useAppShellStore.getState().setCurrentPath('/tim/scheduling');
    setForm({
      mode: 'edit',
      triggerKey: trigger.triggerKey,
      kind: trigger.kind,
      name: trigger.name,
      preset: 'minutes',
      value: '15',
      datetimeLocal: '',
      timezone: trigger.timezone || defaultTimezone,
    });
    setFormError(null);
    setFormOpen(true);
  }, [validId, triggers, defaultTimezone, currentPath]);

  const replaceTrigger = (trigger: J10WorkflowTrigger) => {
    setTriggers((current) => current.map((candidate) => (candidate.triggerKey === trigger.triggerKey ? trigger : candidate)));
  };

  const openCreateForm = () => {
    setForm(initialForm(defaultTimezone));
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (trigger: J10WorkflowTrigger) => {
    setForm({
      mode: 'edit',
      triggerKey: trigger.triggerKey,
      kind: trigger.kind,
      name: trigger.name,
      preset: 'minutes',
      value: '15',
      datetimeLocal: '',
      timezone: trigger.timezone || defaultTimezone,
    });
    setFormError(null);
    setFormOpen(true);
  };

  // Expression CRON générée depuis les presets (aperçu temps réel du formulaire).
  const generatedCron = useMemo(() => {
    if (form.preset === 'fixe') {
      return form.datetimeLocal ? buildCronFromPreset('fixe', 0, form.datetimeLocal) : null;
    }
    const value = Number(form.value);
    if (!Number.isFinite(value)) return null;
    return buildCronFromPreset(form.preset, value, form.datetimeLocal);
  }, [form.preset, form.value, form.datetimeLocal]);
  const generatedCronError = generatedCron && generatedCron.ok === false ? generatedCron.error : null;

  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!validId || busyKey) return;

    const nameResult = schedulerNameSchema.safeParse(form.name);
    if (!nameResult.success) {
      setFormError(t('j10_scheduler_name_required', 'Le nom est obligatoire (120 caractères maximum).'));
      return;
    }
    // Édition d'un webhook : nom seul (l'API refuse les champs CRON sur un webhook).
    const isWebhookEdit = form.mode === 'edit' && form.kind === 'webhook';
    if (!isWebhookEdit && (!generatedCron || !generatedCron.ok)) {
      setFormError(
        generatedCronError
          ? t(`j10_scheduler_preset_error_${generatedCronError}`, generatedCronError)
          : t('j10_scheduler_preset_required', 'Choisissez un preset de planification.'),
      );
      return;
    }

    setBusyKey('form');
    setNotice(null);
    const result =
      form.mode === 'edit' && form.triggerKey
        ? await j10RuntimeService.updateTrigger(
            workflowId,
            form.triggerKey,
            isWebhookEdit || !generatedCron || !generatedCron.ok
              ? { name: nameResult.data }
              : {
                  name: nameResult.data,
                  cronExpression: generatedCron.expression,
                  timezone: form.timezone.trim() || defaultTimezone,
                },
          )
        : await j10RuntimeService.createTrigger(workflowId, {
            kind: 'cron',
            name: nameResult.data,
            cronExpression: (generatedCron as { ok: true; expression: string }).expression,
            timezone: form.timezone.trim() || defaultTimezone,
            missedRuns: 'skip',
          });
    if (result.ok) {
      const trigger = result.data.trigger;
      if (form.mode === 'edit') {
        replaceTrigger(trigger);
      } else {
        setTriggers((current) => [...current.filter((candidate) => candidate.triggerKey !== trigger.triggerKey), trigger]);
      }
      setNotice({ kind: 'ok', text: t('j10_scheduler_saved', 'Scheduler enregistré.') });
      setFormOpen(false);
    } else {
      const failure = result as Failure;
      setFormError(failureText(failure, 'j10_trigger_error_create'));
    }
    setBusyKey(null);
  };

  const deleteScheduler = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    const confirmed = window.confirm(t('j10_scheduler_delete_confirm', `Supprimer le scheduler « ${trigger.name} » ?`));
    if (!confirmed) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = await j10RuntimeService.deleteTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      setTriggers((current) => current.filter((candidate) => candidate.triggerKey !== trigger.triggerKey));
      setNotice({ kind: 'ok', text: t('j10_scheduler_deleted', 'Scheduler supprimé.') });
    } else {
      const failure = result as Failure;
      setNotice({ kind: 'error', text: failureText(failure, 'j10_trigger_error_delete') });
    }
    setBusyKey(null);
  };

  // H2 : les actions Armer/Désarmer/Tester sont retirées de la page
  // (elles appartiennent au node scheduleur sur la carte du workflow).
  // Les fonctions toggleArmed/testTrigger sont supprimées.

  // « ajouter au workflow » : le nœud V2 LIÉ au trigger est AUTO-CRÉÉ à la
  // création du trigger (#147, lié par `trigger.nodeId`) — le récupérer du
  // graphe V2 canonique et le synchroniser dans le store plutôt que d'en
  // créer un DOUBLON (bug exposé par l'hydratation US-J10-24 au reload, qui
  // restaurait les DEUX nœuds). Ne créer via POST /v2/nodes qu'en repli si le
  // nœud lié est absent du graphe.
  // US-QA-TIM point 2 (étape 1) : ouvrir la modale de nom d'instance avant
  // l'ajout au workflow — même comportement que le panel Triggers & Webhooks
  // (défaut = nom du trigger + suffixe numérique si des instances existent).
  const addToWorkflow = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    if (!isCanvasWorkflow) {
      setNotice({ kind: 'error', text: t('j10_scheduler_add_other_workflow', 'Passez le canvas sur ce workflow pour y ajouter le nœud.') });
      return;
    }
    const state = useDesignStore.getState();
    const existing = state.nodes.find((node) => node.id === trigger.nodeId || node.data?.triggerKey === trigger.triggerKey);
    if (existing) {
      setNotice({ kind: 'ok', text: t('j10_scheduler_already_on_graph', 'Ce scheduler est déjà sur la carte du workflow.') });
      return;
    }
    const auth = readStoredAuthDataForSession();
    if (!auth?.accessToken) {
      setNotice({ kind: 'error', text: t('j10_scheduler_auth_required', 'Connexion requise pour modifier le graphe.') });
      return;
    }
    const sameKey = state.nodes.filter((node) => node.data?.triggerKey === trigger.triggerKey).length;
    setInstanceName(sameKey > 0 ? `${trigger.name} ${sameKey + 1}` : trigger.name);
    setInstanceTarget(trigger);
  };

  // US-QA-TIM point 2 (étape 2) : ajout effectif avec le nom d'instance
  // (data.name additif — le nœud lié du graphe V2 reçoit aussi le nom via
  // PUT /v2/nodes/:nodeId pour que prototype et instance soient différenciés).
  const confirmAddToWorkflow = async () => {
    const target = instanceTarget;
    if (!target || !validId || busyKey) return;
    let trigger = target;
    const trimmedName = instanceName.trim() || trigger.name;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    try {
      const auth = readStoredAuthDataForSession();
      if (!auth?.accessToken) {
        setNotice({ kind: 'error', text: t('j10_scheduler_auth_required', 'Connexion requise pour modifier le graphe.') });
        return;
      }
      // H4 : tout scheduler ajouté au workflow est DÉSARMÉ par défaut —
      // l'utilisateur active via le bouton « Armer » sur le node carte.
      if (trigger.armed) {
        const disarmResult = await j10RuntimeService.disarmTrigger(workflowId, trigger.triggerKey);
        if (disarmResult.ok) trigger = disarmResult.data.trigger;
      }
      const options: PersistenceOptions = { isAuthenticated: true, token: auth.accessToken };
      const graphNodes = await WorkflowNodeService.getNodesByWorkflow(workflowId, options);
      const linkedNode = graphNodes.find((node) => node.id === trigger.nodeId || node.data?.triggerKey === trigger.triggerKey);
      if (linkedNode) {
        const renamed =
          linkedNode.data?.name !== trimmedName
            ? await WorkflowNodeService.updateNode(linkedNode.id, { data: { ...linkedNode.data, name: trimmedName } }, options, workflowId)
            : linkedNode;
        const nodes = useDesignStore
          .getState()
          .nodes.filter((node) => node.id !== renamed.id && node.data?.triggerKey !== trigger.triggerKey);
        useDesignStore.getState().setNodes([...nodes, renamed]);
        setInstanceTarget(null);
        setNotice({ kind: 'ok', text: t('j10_scheduler_added_to_workflow', 'Nœud trigger ajouté au workflow.') });
        return;
      }
      // Repli : création si le nœud lié est absent du graphe V2.
      const triggerCount = useDesignStore.getState().nodes.filter((node) => node.type === 'trigger').length;
      const draft = buildJ10TriggerV2Node(trigger, workflowId, { x: 240, y: 80 + triggerCount * 140 }, trimmedName);
      const persisted = await WorkflowNodeService.createNode(draft, options, workflowId);
      const nodes = useDesignStore.getState().nodes.filter((node) => node.data?.triggerKey !== trigger.triggerKey);
      useDesignStore.getState().setNodes([...nodes, persisted]);
      setInstanceTarget(null);
      setNotice({ kind: 'ok', text: t('j10_scheduler_added_to_workflow', 'Nœud trigger ajouté au workflow.') });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : t('j10_trigger_error_create'),
      });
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

  if (!validId) {
    return (
      <div className="h-full bg-gray-900 text-gray-100 p-6">
        <Card className="p-6 border border-red-600/60 bg-red-950/20">
          <p className="text-sm text-red-300">{t('j10_trigger_invalid_workflow')}</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="h-full bg-gray-900 text-gray-100" data-testid="j10-scheduling-page" data-workflow-id={workflowId || undefined}>
      {/* Header — charte TIM dominante ROUGE */}
      <div className="p-4 border-b border-red-900/60">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <ClockIcon className="w-6 h-6 text-red-400" />
            <div>
              <h1 className="text-xl font-bold text-white">{t('tim_scheduling', 'Scheduling')}</h1>
              <p className="text-gray-400 text-sm">{t('tim_scheduling_desc', 'Planifier exécutions récurrentes')}</p>
              {/* US-QA-TIM point 3 : statut en cours du workflow (état de
                  publication résolu serveur, diode Publication du modèle
                  confirmé) dans le header de page. */}
              {lifecycleState && (
                <span
                  data-testid="j10-scheduling-workflow-status"
                  className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-gray-700 bg-gray-800 px-2 py-0.5 text-xs text-gray-300"
                >
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full ${
                      { green: 'bg-emerald-400', orange: 'bg-orange-400', red: 'bg-red-500', gray: 'bg-gray-500' }[
                        LIFECYCLE_UI[lifecycleState].diode
                      ]
                    }`}
                  />
                  {t(LIFECYCLE_UI[lifecycleState].labelKey, LIFECYCLE_UI[lifecycleState].labelFallback)}
                </span>
              )}
            </div>
            {/* US-J10-E03 : plus de sélecteur multi-workflow — le bandeau global
                « Workflow Actuel : <Nom> » (lecture seule) porte l'info. */}
          </div>
          <RobotIndicator color="red" robotId={RobotId.Tim} subtitle={t('temporal_specialist')} />
        </div>
      </div>

      {/* Actions bar */}
      <div className="p-6 border-b border-red-900/40">
        <div className="flex items-center justify-between">
          <div className="text-sm text-gray-400">{t('j10_scheduler_count', { count: triggers.length })}</div>
          <div className="flex space-x-3">
            {onNavigateToWorkflow && (
              <Button onClick={onNavigateToWorkflow} className="flex items-center space-x-2" variant="secondary">
                <span>🗺️</span>
                <span>{t('view_workflows')}</span>
              </Button>
            )}
            <Button
              onClick={openCreateForm}
              data-testid="j10-scheduler-create"
              className="flex items-center space-x-2 bg-red-600 hover:bg-red-700 text-white"
              variant="primary"
              tone="red"
            >
              <PlusIcon className="w-4 h-4" />
              <span>{t('j10_scheduler_create', 'Créer un scheduler')}</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* REPRISE : formulaire création / modification en MODALE (modèle
            utilisateur — TIM formulaires en modale). */}
        <Modal
          isOpen={formOpen}
          onClose={() => setFormOpen(false)}
          title={
            form.mode === 'edit'
              ? t('j10_scheduler_edit_title', 'Modifier le scheduler')
              : t('j10_scheduler_create_title', 'Créer un scheduler')
          }
          size="lg"
        >
          <form data-testid="j10-scheduler-form" onSubmit={(event) => void submitForm(event)} className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-medium text-gray-300">
              {t('j10_scheduler_name', 'Nom (obligatoire)')}
              <input
                type="text"
                data-testid="j10-scheduler-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                maxLength={120}
                required
                className="mt-1 w-full px-3 py-2 bg-gray-800 border border-red-900/60 rounded text-white placeholder-gray-400 focus:outline-none focus:border-red-500"
                placeholder={t('j10_scheduler_name_placeholder', 'Ex. Rapport de nuit')}
              />
            </label>

            {/* Édition d'un webhook : nom seul, pas de champs CRON. */}
            {form.mode === 'create' || form.kind === 'cron' ? (
              <>
                <label className="block text-sm font-medium text-gray-300">
                  {t('j10_scheduler_preset', 'Planification')}
                  <select
                    data-testid="j10-scheduler-preset"
                    value={form.preset}
                    onChange={(event) => setForm({ ...form, preset: event.target.value as CronPresetKind })}
                    className="mt-1 w-full px-3 py-2 bg-gray-800 border border-red-900/60 rounded text-white focus:outline-none focus:border-red-500"
                  >
                    <option value="minutes">{t('j10_scheduler_preset_minutes', 'Toutes les XXX minutes')}</option>
                    <option value="heures">{t('j10_scheduler_preset_heures', 'Toutes les XXX heures')}</option>
                    {/* US-J10-E03 / P1 : la contrainte est visible AVANT soumission. */}
                    <option value="secondes">{`${t('j10_scheduler_preset_secondes', 'Toutes les XXX secondes')} — ${t('j10_scheduler_preset_seconds_hint', 'multiple de 60 — précision à la minute')}`}</option>
                    {/* US-J10-E03 / P1b (option A) : récurrence annuelle explicite. */}
                    <option value="fixe">{`${t('j10_scheduler_preset_fixe', 'Date/heure fixe')} — ${t('j10_scheduler_preset_fixed_recurrence', 'répétée chaque année')}`}</option>
                  </select>
                </label>

                {/* Rappels de contrainte sous le preset sélectionné (v3 §2.1). */}
                {form.preset === 'secondes' && (
                  <p data-testid="j10-scheduler-seconds-hint" className="md:col-span-2 text-xs text-amber-300">
                    {t('j10_scheduler_preset_seconds_hint', 'multiple de 60 — précision à la minute')}
                  </p>
                )}
                {form.preset === 'fixe' && (
                  <p data-testid="j10-scheduler-fixed-hint" className="md:col-span-2 text-xs text-amber-300">
                    {t('j10_scheduler_preset_fixed_recurrence', 'répétée chaque année')}
                  </p>
                )}

                {form.preset !== 'fixe' ? (
                  <label className="block text-sm font-medium text-gray-300">
                    {t('j10_scheduler_preset_value', 'XXX (valeur)')}
                    <input
                      type="number"
                      data-testid="j10-scheduler-preset-value"
                      value={form.value}
                      onChange={(event) => setForm({ ...form, value: event.target.value })}
                      min="1"
                      className="mt-1 w-full px-3 py-2 bg-gray-800 border border-red-900/60 rounded text-white focus:outline-none focus:border-red-500"
                    />
                  </label>
                ) : (
                  <label className="block text-sm font-medium text-gray-300">
                    {t('j10_scheduler_datetime', 'Date et heure')}
                    <input
                      type="datetime-local"
                      data-testid="j10-scheduler-datetime"
                      value={form.datetimeLocal}
                      onChange={(event) => setForm({ ...form, datetimeLocal: event.target.value })}
                      className="mt-1 w-full px-3 py-2 bg-gray-800 border border-red-900/60 rounded text-white focus:outline-none focus:border-red-500"
                    />
                  </label>
                )}

                <label className="block text-sm font-medium text-gray-300">
                  {t('j10_trigger_timezone', 'Timezone IANA')}
                  <input
                    type="text"
                    data-testid="j10-scheduler-timezone"
                    value={form.timezone}
                    onChange={(event) => setForm({ ...form, timezone: event.target.value })}
                    required
                    className="mt-1 w-full px-3 py-2 bg-gray-800 border border-red-900/60 rounded text-white focus:outline-none focus:border-red-500"
                  />
                </label>

                {/* Expression CRON générée + lisible */}
                <div
                  className="md:col-span-2 rounded border border-red-900/60 bg-gray-950/60 px-3 py-2"
                  data-testid="j10-scheduler-cron-preview"
                >
                  {generatedCron && generatedCron.ok ? (
                    <p className="text-sm text-gray-200">
                      <span className="text-red-300">{generatedCron.lisible}</span>
                      <span className="ml-2 font-mono text-xs text-gray-400">{generatedCron.expression}</span>
                      <span className="ml-2 text-xs text-gray-500">{form.timezone || defaultTimezone}</span>
                    </p>
                  ) : (
                    <p className="text-sm text-gray-500">
                      {generatedCronError
                        ? t(`j10_scheduler_preset_error_${generatedCronError}`, generatedCronError)
                        : t('j10_scheduler_cron_preview_hint', 'L’expression CRON sera générée depuis le preset.')}
                    </p>
                  )}
                </div>
              </>
            ) : null}

            {formError && (
              <p data-testid="j10-scheduler-form-error" className="md:col-span-2 text-sm text-red-300">
                {formError}
              </p>
            )}

            <div className="md:col-span-2 flex justify-end space-x-3">
              <Button variant="secondary" onClick={() => setFormOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                data-testid="j10-scheduler-submit"
                className="bg-red-600 hover:bg-red-700 text-white"
                disabled={busyKey === 'form'}
              >
                {form.mode === 'edit' ? t('j10_scheduler_save', 'Enregistrer') : t('j10_scheduler_create_submit', 'Créer le scheduler')}
              </Button>
            </div>
          </form>
        </Modal>

        {/* US-QA-TIM point 2 : modale « Ajouter au workflow » — nom d'instance
            (mêmes testids que le panel Triggers & Webhooks). */}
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
              <label htmlFor="scheduler-instance-name" className="block text-sm font-medium text-gray-300 mb-1">
                {t('j10_instance_name_label', 'Nom de l’instance sur la carte')}
              </label>
              <input
                id="scheduler-instance-name"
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
            data-testid="j10-scheduler-message"
            className={`rounded border px-3 py-2 text-sm ${
              notice.kind === 'ok' ? 'border-emerald-700 bg-emerald-950/50 text-emerald-200' : 'border-red-700 bg-red-950/50 text-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Liste des schedulers par bloc */}
        {loading && triggers.length === 0 ? (
          <div data-testid="j10-scheduling-loading" className="py-6 text-center text-sm text-gray-400">
            {t('loading')}
          </div>
        ) : triggers.length === 0 ? (
          <Card className="p-8 text-center text-gray-400" data-testid="j10-scheduler-empty">
            <ClockIcon className="w-16 h-16 mx-auto mb-4 text-red-900" />
            <h3 className="text-lg font-medium text-gray-300 mb-2">{t('j10_scheduler_empty_title', 'Aucun scheduler configuré')}</h3>
            <p className="mb-4">
              {t('j10_scheduler_empty_desc', 'Créez votre premier scheduler pour planifier des exécutions récurrentes.')}
            </p>
            <Button onClick={openCreateForm} className="bg-red-600 hover:bg-red-700 text-white">
              <PlusIcon className="w-4 h-4 mr-2" />
              {t('j10_scheduler_create', 'Créer un scheduler')}
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {triggers.map((trigger) => (
              <Card
                key={trigger.triggerId}
                data-testid={`j10-scheduler-block-${trigger.triggerKey}`}
                className="p-4 border-l-4 border-red-600 bg-gray-950/50"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center space-x-2 min-w-0">
                    <span className="text-2xl">{trigger.kind === 'cron' ? '⏰' : '🪝'}</span>
                    <div className="min-w-0">
                      <h3 className="font-medium text-white truncate">{trigger.name}</h3>
                      <p className="text-xs text-gray-500 break-all font-mono">{trigger.triggerKey}</p>
                    </div>
                  </div>
                  {/* H2 : actions Modifier + Supprimer en ICONES dans le header
                      du bloc (modèle cartes prototypes ARCHI). */}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => openEditForm(trigger)}
                      data-testid={`j10-scheduler-edit-${trigger.triggerKey}`}
                      className="p-1 text-gray-400 hover:text-red-300 transition-colors"
                      title={t('j10_scheduler_edit', 'Modifier')}
                      aria-label={t('j10_scheduler_edit', 'Modifier')}
                    >
                      <EditIcon className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void deleteScheduler(trigger)}
                      data-testid={`j10-scheduler-delete-${trigger.triggerKey}`}
                      className="p-1 text-gray-400 hover:text-red-400 transition-colors"
                      title={t('delete', 'Supprimer')}
                      aria-label={t('j10_scheduler_delete', 'Supprimer le scheduler')}
                    >
                      <CloseIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-1 rounded text-xs font-medium border ${
                        trigger.status === 'armed'
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60'
                          : trigger.status === 'blocked'
                            ? 'bg-red-950/60 text-red-300 border-red-700/60'
                            : 'bg-gray-800 text-gray-300 border-gray-700'
                      }`}
                      data-testid={`j10-scheduler-status-${trigger.triggerKey}`}
                    >
                      {t(`j10_trigger_status_${trigger.status}`)}
                    </span>
                    {/* US-QA-TIM point 3 : « Déployé sur la carte : N » (nodes
                        V2 portant ce triggerKey via GET /v2/graph) + « Armés :
                        N » (parmi ces instances — l'armement est porté par le
                        trigger backend, toutes les instances suivent son état).
                        Remplace le badge Déployé/Non déployé (release). */}
                    <span
                      className="px-2 py-1 rounded text-xs font-medium border bg-gray-800 text-gray-300 border-gray-700"
                      data-testid={`j10-scheduler-deployed-on-canvas-${trigger.triggerKey}`}
                    >
                      {t('j10_scheduler_deployed_on_canvas', 'Déployé sur la carte')}
                      {' : '}
                      {canvasNodes.filter((node) => node.data?.triggerKey === trigger.triggerKey).length}
                    </span>
                    <span
                      className="px-2 py-1 rounded text-xs font-medium border bg-gray-800 text-gray-300 border-gray-700"
                      data-testid={`j10-scheduler-armed-count-${trigger.triggerKey}`}
                    >
                      {t('j10_scheduler_armed_count', 'Armés')}
                      {' : '}
                      {trigger.armed ? canvasNodes.filter((node) => node.data?.triggerKey === trigger.triggerKey).length : 0}
                    </span>
                    <span className="px-2 py-1 rounded text-xs bg-gray-800 text-gray-300 border border-gray-700">
                      {t('j10_scheduler_run_count', 'Runs')}: {trigger.runCount ?? 0}
                    </span>
                  </div>

                  {trigger.kind === 'cron' && trigger.schedule && (
                    <div>
                      <span className="text-gray-400 text-xs">{t('j10_scheduler_schedule', 'Planification')}:</span>
                      <p className="text-red-300 text-sm">{describeCronExpression(trigger.schedule)}</p>
                      <p className="text-gray-500 font-mono text-xs">
                        {trigger.schedule} · {trigger.timezone}
                      </p>
                    </div>
                  )}

                  <div className="text-xs text-gray-500 space-y-1">
                    <div>
                      {t('j10_trigger_armed_runtime', 'Armé')}: {trigger.armed ? t('j10_runtime_value_yes') : t('j10_runtime_value_no')}
                    </div>
                    {trigger.lastRunAt && (
                      <div data-testid={`j10-scheduler-last-run-${trigger.triggerKey}`}>
                        {t('j10_trigger_last_run')}: {new Date(trigger.lastRunAt).toLocaleString()}
                      </div>
                    )}
                    {trigger.nextRunAt && (
                      <div data-testid={`j10-scheduler-next-run-${trigger.triggerKey}`}>
                        {t('j10_trigger_next_run')}: {new Date(trigger.nextRunAt).toLocaleString()}
                      </div>
                    )}
                  </div>

                  {trigger.kind === 'webhook' && trigger.webhookUrl && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        data-testid="j10-webhook-url"
                        data-trigger-key={trigger.triggerKey}
                        aria-label={t('j10_trigger_webhook_url')}
                        readOnly
                        value={trigger.webhookUrl}
                        onFocus={(event) => event.currentTarget.select()}
                        className="min-w-0 flex-1 rounded border border-red-900/60 bg-gray-900 px-3 py-2 font-mono text-xs text-gray-300"
                      />
                      <button
                        type="button"
                        data-testid={`j10-scheduler-copy-${trigger.triggerKey}`}
                        onClick={() => void copyWebhookUrl(trigger)}
                        className="rounded border border-red-600/60 px-3 py-2 text-xs text-red-300 hover:bg-red-950/60"
                      >
                        {copiedKey === trigger.triggerKey ? t('j10_trigger_webhook_copied') : t('j10_trigger_copy_url')}
                      </button>
                    </div>
                  )}

                  {/* H2 : les actions Armer/Désarmer/Tester appartiennent au
                      NODE scheduleur sur la carte du workflow uniquement —
                      retirées de la page. Seule « Ajouter au workflow »
                      reste en bas du bloc. */}
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-800">
                    <button
                      type="button"
                      data-testid={`j10-scheduler-add-${trigger.triggerKey}`}
                      onClick={() => void addToWorkflow(trigger)}
                      disabled={Boolean(busyKey) || !isCanvasWorkflow}
                      title={
                        !isCanvasWorkflow
                          ? t('j10_scheduler_add_other_workflow', 'Passez le canvas sur ce workflow pour y ajouter le nœud.')
                          : undefined
                      }
                      className="rounded border border-red-600/60 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950/60 disabled:opacity-50"
                    >
                      {t('j10_scheduler_add_to_workflow', 'Ajouter au workflow')}
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TimSchedulingPage;
