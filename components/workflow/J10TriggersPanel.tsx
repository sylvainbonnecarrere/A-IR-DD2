import React, { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useDesignStore } from '../../stores/useDesignStore';
import { useLocalization } from '../../hooks/useLocalization';
import {
  isValidJ10WorkflowId,
  j10RuntimeService,
  type J10CreateTriggerInput,
  type J10Result,
  type J10TriggerKind,
  type J10WorkflowTrigger,
} from '../../services/j10RuntimeService';
import { syncJ10TriggerNode } from '../../services/j10TriggerNode';
import { NodePalette, type NodeTemplate } from './NodePalette';
import { Modal } from '../UI';

interface J10TriggersPanelProps {
  workflowId?: string | null;
  defaultCreateOpen?: boolean;
  onTriggerCreated?: (trigger: J10WorkflowTrigger) => void;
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
}) => {
  const { t } = useLocalization();
  const storeWorkflowId = useDesignStore((state) => state.currentWorkflowId);
  const workflowId = workflowIdProp === undefined ? (storeWorkflowId ?? '') : (workflowIdProp ?? '');
  const validId = isValidJ10WorkflowId(workflowId);
  const [triggers, setTriggers] = useState<J10WorkflowTrigger[]>([]);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(defaultCreateOpen);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [kind, setKind] = useState<J10TriggerKind>('cron');
  const [name, setName] = useState('');
  const [cronExpression, setCronExpression] = useState('* * * * *');
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [missedRuns, setMissedRuns] = useState<'skip' | 'runOnce'>('skip');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const failureText = useCallback(
    (failure: Failure, fallback: string) => {
      if (failure.code === 'INVALID_CRON_EXPRESSION') return t('j10_trigger_error_invalid_cron');
      if (failure.code === 'INVALID_TIMEZONE') return t('j10_trigger_error_invalid_timezone');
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
      setTriggers(Array.isArray(result.data.triggers) ? result.data.triggers : []);
      setStale(false);
    } else {
      const failure = result as Failure;
      setStale(true);
      setNotice({ kind: 'error', text: failureText(failure, 'j10_trigger_error_list') });
    }
    setLoading(false);
  }, [failureText, validId, workflowId]);

  useEffect(() => {
    setTriggers([]);
    setNotice(null);
    setStale(false);
    void refresh();
  }, [refresh]);

  const replaceTrigger = (trigger: J10WorkflowTrigger) => {
    setTriggers((current) => current.map((candidate) => (candidate.triggerKey === trigger.triggerKey ? trigger : candidate)));
  };

  const createTriggerWithInput = async (input: J10CreateTriggerInput): Promise<boolean> => {
    if (!validId || busyKey) return false;
    setBusyKey('create');
    setNotice(null);
    const result = await j10RuntimeService.createTrigger(workflowId, input);
    if (result.ok) {
      const trigger = result.data.trigger;
      setTriggers((current) => [...current.filter((candidate) => candidate.triggerKey !== trigger.triggerKey), trigger]);
      syncJ10TriggerNode(trigger, workflowId);
      onTriggerCreated?.(trigger);
      setNotice({ kind: 'ok', text: t('j10_trigger_created') });
      setName('');
      setCreateOpen(false);
      setPaletteOpen(false);
    } else {
      setNotice({ kind: 'error', text: failureText(result as Failure, 'j10_trigger_error_create') });
    }
    setBusyKey(null);
    return result.ok;
  };

  const createTrigger = async (event: FormEvent) => {
    event.preventDefault();
    const input: J10CreateTriggerInput =
      kind === 'cron'
        ? {
            kind,
            name: name.trim() || undefined,
            cronExpression: cronExpression.trim(),
            timezone: timezone.trim(),
            missedRuns,
          }
        : { kind, name: name.trim() || undefined };
    await createTriggerWithInput(input);
  };

  const addFromPalette = async (template: NodeTemplate) => {
    if (template.id !== 'tim-trigger') return;
    await createTriggerWithInput({
      kind: 'cron',
      cronExpression: '* * * * *',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      missedRuns: 'skip',
    });
  };

  const toggleArmed = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = trigger.armed
      ? await j10RuntimeService.disarmTrigger(workflowId, trigger.triggerKey)
      : await j10RuntimeService.armTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      replaceTrigger(result.data.trigger);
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

  const testTrigger = async (trigger: J10WorkflowTrigger) => {
    if (!validId || busyKey) return;
    setBusyKey(trigger.triggerKey);
    setNotice(null);
    const result = await j10RuntimeService.testTrigger(workflowId, trigger.triggerKey);
    if (result.ok) {
      setNotice({
        kind: 'ok',
        text: `${t(trigger.kind === 'webhook' ? 'j10_trigger_test_webhook_ok' : 'j10_trigger_test_cron_ok')} ${
          result.data.runId ?? result.data.testDeliveryId
        }`,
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

  if (!validId) {
    return (
      <section data-testid="j10-triggers-panel" className="rounded-lg border border-gray-700 bg-gray-900 p-4 text-sm text-gray-400">
        {t('j10_trigger_invalid_workflow')}
      </section>
    );
  }

  return (
    <section data-testid="j10-triggers-panel" className="rounded-lg border border-amber-500/30 bg-gray-900 p-4 text-gray-100 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-amber-300">{t('j10_trigger_title')}</h2>
          <p className="mt-1 max-w-2xl text-xs text-gray-400">{t('j10_trigger_distinctions')}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            data-testid="j10-trigger-refresh"
            onClick={() => void refresh()}
            disabled={loading || Boolean(busyKey)}
            className="rounded border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:bg-gray-800 disabled:opacity-50"
          >
            {t('j10_trigger_refresh')}
          </button>
          <button
            type="button"
            data-testid="j10-trigger-palette-open"
            onClick={() => setPaletteOpen(true)}
            className="rounded border border-amber-600 px-3 py-1.5 text-xs text-amber-300 hover:bg-amber-950"
          >
            {t('j10_trigger_palette_open')}
          </button>
          <button
            type="button"
            data-testid="j10-trigger-create-open"
            onClick={() => setCreateOpen((current) => !current)}
            className="rounded bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
          >
            {t('j10_trigger_create_open')}
          </button>
        </div>
      </div>

      {paletteOpen && (
        <NodePalette
          isOpen
          templateIds={['tim-trigger']}
          onToggle={() => setPaletteOpen(false)}
          onNodeAdd={(template) => void addFromPalette(template)}
        />
      )}

      {/* REPRISE : création de trigger/webhook en MODALE (modèle utilisateur).
          Webhooks : nom + kind, puis URL publique en lecture seule avec copie/
          test après création (déjà géré par la liste — jamais de secret). */}
      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title={t('j10_trigger_create_open', 'Créer un trigger')} size="md">
        <form onSubmit={createTrigger} className="grid gap-3 md:grid-cols-2" data-testid="j10-trigger-create-form">
          <label className="text-xs text-gray-300">
            {t('j10_trigger_kind')}
            <select
              data-testid="j10-trigger-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as J10TriggerKind)}
              className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white"
            >
              <option value="cron">{t('j10_trigger_kind_cron')}</option>
              <option value="webhook">{t('j10_trigger_kind_webhook')}</option>
            </select>
          </label>
          <label className="text-xs text-gray-300">
            {t('j10_trigger_name')}
            <input
              data-testid="j10-trigger-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white"
            />
          </label>
          {kind === 'cron' && (
            <>
              <label className="text-xs text-gray-300">
                {t('j10_trigger_cron_expression')}
                <input
                  data-testid="j10-trigger-cron-expression"
                  value={cronExpression}
                  onChange={(event) => setCronExpression(event.target.value)}
                  required
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 font-mono text-sm text-white"
                />
              </label>
              <label className="text-xs text-gray-300">
                {t('j10_trigger_timezone')}
                <input
                  data-testid="j10-trigger-timezone"
                  value={timezone}
                  onChange={(event) => setTimezone(event.target.value)}
                  required
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="text-xs text-gray-300">
                {t('j10_trigger_missed_runs')}
                <select
                  data-testid="j10-trigger-missed-runs"
                  value={missedRuns}
                  onChange={(event) => setMissedRuns(event.target.value as 'skip' | 'runOnce')}
                  className="mt-1 w-full rounded border border-gray-600 bg-gray-800 px-3 py-2 text-sm text-white"
                >
                  <option value="skip">{t('j10_trigger_missed_skip')}</option>
                  <option value="runOnce">{t('j10_trigger_missed_run_once')}</option>
                </select>
              </label>
            </>
          )}
          <div className="flex items-end justify-end gap-2 md:col-span-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded border border-gray-600 px-3 py-2 text-xs text-gray-300"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              data-testid="j10-trigger-create-submit"
              disabled={Boolean(busyKey)}
              className="rounded bg-amber-600 px-4 py-2 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-50"
            >
              {t('j10_trigger_create_submit')}
            </button>
          </div>
        </form>
      </Modal>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="j10-trigger-message"
          className={`mt-4 rounded border px-3 py-2 text-sm ${
            notice.kind === 'ok' ? 'border-emerald-700 bg-emerald-950/50 text-emerald-200' : 'border-red-700 bg-red-950/50 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}
      {stale && triggers.length > 0 && <div className="mt-3 text-xs text-amber-300">{t('j10_trigger_stale')}</div>}
      {loading && triggers.length === 0 ? (
        <div data-testid="j10-triggers-loading" className="py-6 text-center text-sm text-gray-400">
          {t('loading')}
        </div>
      ) : triggers.length === 0 ? (
        <div data-testid="j10-triggers-empty" className="py-6 text-center text-sm text-gray-400">
          {t('j10_trigger_empty')}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {triggers.map((trigger) => (
            <article
              key={trigger.triggerId}
              data-testid={`j10-trigger-item-${trigger.triggerKey}`}
              data-status={trigger.status}
              className="rounded border border-gray-700 bg-gray-950/50 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium text-white">{trigger.name}</h3>
                    <span className="rounded-full bg-gray-800 px-2 py-0.5 text-[10px] uppercase text-gray-300">
                      {t(`j10_trigger_kind_${trigger.kind}`)}
                    </span>
                    <span
                      data-testid={`j10-trigger-status-${trigger.triggerKey}`}
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        trigger.status === 'armed'
                          ? 'bg-emerald-950 text-emerald-300'
                          : trigger.status === 'disarmed'
                            ? 'bg-gray-800 text-gray-300'
                            : trigger.status === 'blocked'
                              ? 'bg-red-950 text-red-300'
                              : 'bg-amber-950 text-amber-300'
                      }`}
                    >
                      {t(`j10_trigger_status_${trigger.status}`)}
                    </span>
                  </div>
                  <div className="mt-1 break-all font-mono text-[10px] text-gray-500">{trigger.triggerKey}</div>
                </div>
                <div className="flex flex-wrap gap-2">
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
                    {trigger.armed ? t('j10_trigger_disarm') : t('j10_trigger_arm')}
                  </button>
                  <button
                    type="button"
                    data-testid={`j10-trigger-test-${trigger.triggerKey}`}
                    onClick={() => void testTrigger(trigger)}
                    disabled={Boolean(busyKey)}
                    className="rounded bg-cyan-800 px-3 py-1.5 text-xs text-cyan-100 hover:bg-cyan-700 disabled:opacity-50"
                  >
                    {t('j10_trigger_test')}
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-400">
                <span>
                  {t('j10_trigger_enabled_node')}: {trigger.enabled ? t('j10_runtime_value_yes') : t('j10_runtime_value_no')}
                </span>
                <span>
                  {t('j10_trigger_armed_runtime')}: {trigger.armed ? t('j10_runtime_value_yes') : t('j10_runtime_value_no')}
                </span>
                <span>
                  {t('j10_trigger_deployed')}: {trigger.deployed ? t('j10_runtime_value_yes') : t('j10_runtime_value_no')}
                </span>
              </div>

              {trigger.kind === 'cron' && (
                <div className="mt-3 grid gap-2 text-xs text-gray-300 md:grid-cols-2">
                  <div className="rounded bg-gray-900 px-3 py-2 font-mono">
                    {trigger.schedule} · {trigger.timezone} · {trigger.missedRuns}
                  </div>
                  <div className="rounded bg-gray-900 px-3 py-2">
                    {t('j10_trigger_next_run')}:{' '}
                    <span data-testid="j10-trigger-next-run" data-trigger-key={trigger.triggerKey}>
                      {trigger.nextRunAt ? new Date(trigger.nextRunAt).toLocaleString() : t('tim_none')}
                    </span>
                  </div>
                </div>
              )}

              {trigger.lastRunAt && (
                <div data-testid="j10-trigger-last-run" data-trigger-key={trigger.triggerKey} className="mt-2 text-[11px] text-gray-500">
                  {t('j10_trigger_last_run')}: {new Date(trigger.lastRunAt).toLocaleString()}
                </div>
              )}

              {trigger.kind === 'webhook' && trigger.webhookUrl && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    data-testid="j10-webhook-url"
                    data-trigger-key={trigger.triggerKey}
                    aria-label={t('j10_trigger_webhook_url')}
                    readOnly
                    value={trigger.webhookUrl}
                    onFocus={(event) => event.currentTarget.select()}
                    className="min-w-0 flex-1 rounded border border-gray-700 bg-gray-900 px-3 py-2 font-mono text-xs text-gray-300"
                  />
                  <button
                    type="button"
                    data-testid={`j10-trigger-copy-${trigger.triggerKey}`}
                    onClick={() => void copyWebhookUrl(trigger)}
                    className="rounded border border-gray-600 px-3 py-2 text-xs text-gray-200 hover:bg-gray-800"
                  >
                    {copiedKey === trigger.triggerKey ? t('j10_trigger_webhook_copied') : t('j10_trigger_copy_url')}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default J10TriggersPanel;
