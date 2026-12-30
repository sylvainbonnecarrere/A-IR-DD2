import { randomUUID } from 'crypto';

import { Router, type Request, type RequestHandler, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

import { requireAuth } from '../middleware/auth.middleware';
import { j10RunsRateLimiter, j10RunsReadRateLimiter, j10TriggerTestRateLimiter } from '../middleware/rateLimiter';
import type { IUser } from '../models/User.model';
import { Workflow } from '../models/Workflow.model';
import { WorkflowDeployment, toDeploymentContract } from '../models/WorkflowDeployment.model';
import { WorkflowRun } from '../models/WorkflowRun.model';
import { toReleaseContract } from '../models/WorkflowRelease.model';
import { WorkflowEdge } from '../models/WorkflowEdge.model';
import { WorkflowNodeV2 } from '../models/WorkflowNodeV2.model';
import { WorkflowTrigger, toTriggerContract } from '../models/WorkflowTrigger.model';
import {
  buildDeployment,
  deploymentAcceptsNewTriggers,
  type WorkflowDeployment as WorkflowDeploymentContract,
} from '../domain/workflow/workflowDeployment.contract';
import type { WorkflowRelease as WorkflowReleaseContract } from '../domain/workflow/workflowRelease.contract';
import {
  buildWorkflowTrigger,
  isTriggerArmed,
  isValidCronExpression,
  nextCronFire,
  type WorkflowTrigger as WorkflowTriggerContract,
} from '../domain/workflow/workflowTrigger.contract';
import { IanaTimezoneSchema, isValidTimezone, TRIGGER_TIMEZONE } from '../domain/workflow/workflowTimezone.contract';
import { withJ10Transaction } from '../services/j10/j10Transaction';
import { TriggerScheduler } from '../services/j10/triggerScheduler.service';
import { vaultWebhookSecretResolver, WebhookReceiver, type WebhookSecretResolver } from '../services/j10/webhookReceiver.service';
import { webhookSecretVault, WebhookVaultUnavailableError, type WebhookSecretVaultPort } from '../services/j10/webhookSecretVault.service';
import { WorkflowRuntimeStore } from '../services/j10/workflowRuntimeStore';
import { logger } from '../services/logger';

const workflowIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i);
const triggerKeyParamSchema = z.string().trim().min(1).max(300);
const nameSchema = z.string().trim().min(1).max(120).optional();

const createTriggerBodySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('cron'),
      cronExpression: z.string().trim().min(1).max(120),
      timezone: IanaTimezoneSchema.default(TRIGGER_TIMEZONE),
      missedRuns: z.enum(['skip', 'runOnce']).default('skip'),
      name: nameSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('webhook'),
      name: nameSchema,
    })
    .strict(),
]);

const updateTriggerBodySchema = z
  .object({
    name: nameSchema,
    cronExpression: z.string().trim().min(1).max(120).optional(),
    timezone: IanaTimezoneSchema.optional(),
    missedRuns: z.enum(['skip', 'runOnce']).optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Au moins un champ à modifier est requis',
  });

const TEST_DELIVERY_ID_RE = /^test:[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

type TriggerUiStatus = 'configured' | 'armed' | 'disarmed' | 'blocked';

interface TriggerSerializationContext {
  req: Request;
  deployment: WorkflowDeploymentContract | null;
  release: WorkflowReleaseContract | null;
  enabled?: boolean;
  now: Date;
}

export interface J10WorkflowTriggersRouterDeps {
  store?: WorkflowRuntimeStore;
  scheduler?: TriggerScheduler;
  receiver?: WebhookReceiver;
  secretResolver?: WebhookSecretResolver;
  vault?: WebhookSecretVaultPort;
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
  testRateLimiter?: RequestHandler;
  now?: () => Date;
  isRuntimeWired?: () => boolean;
}

async function findOwnedWorkflow(workflowId: string, userId: string) {
  const workflow = await Workflow.findOne({
    _id: new mongoose.Types.ObjectId(workflowId),
    userId: new mongoose.Types.ObjectId(userId),
  });
  if (workflow) return { workflow, error: null as null };
  const exists = await Workflow.exists({ _id: new mongoose.Types.ObjectId(workflowId) });
  return { workflow: null, error: exists ? ('forbidden' as const) : ('not_found' as const) };
}

function ownershipError(res: Response, error: 'forbidden' | 'not_found'): Response {
  return error === 'not_found'
    ? res.status(404).json({ error: 'Workflow introuvable', code: 'WORKFLOW_NOT_FOUND' })
    : res.status(403).json({ error: 'Workflow appartenant à un autre utilisateur', code: 'WORKFLOW_FORBIDDEN' });
}

function releaseTrigger(release: WorkflowReleaseContract | null, triggerKey: string) {
  return release?.snapshot.nodes.find((node) => (node.kind ?? 'agent') === 'trigger' && node.triggerKey === triggerKey) ?? null;
}

async function deployedRelease(
  store: WorkflowRuntimeStore,
  deployment: WorkflowDeploymentContract | null,
): Promise<WorkflowReleaseContract | null> {
  if (!deployment || deployment.status !== 'active' || !deployment.activeReleaseId) return null;
  const document = await store.findRelease(deployment.activeReleaseId);
  return document ? toReleaseContract(document) : null;
}

function webhookUrl(req: Request, triggerKey: string): string {
  const base = process.env.PUBLIC_BACKEND_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`;
  return `${base}/api/j10/webhooks/${encodeURIComponent(triggerKey)}`;
}

export function serializeTrigger(trigger: WorkflowTriggerContract, context: TriggerSerializationContext) {
  const node = releaseTrigger(context.release, trigger.triggerKey);
  const deployed = node !== null && context.deployment?.status === 'active';
  const armed = isTriggerArmed(trigger);
  const enabled = node?.enabled ?? context.enabled ?? true;
  let status: TriggerUiStatus = 'configured';
  if (!armed) status = 'disarmed';
  else if (context.deployment?.status === 'paused_error' || context.deployment?.killSwitch || !enabled) status = 'blocked';
  else if (context.deployment?.status === 'active' && !deployed) status = 'blocked';
  else if (deployed) status = 'armed';

  let nextRunAt = armed ? trigger.nextRunAt : undefined;
  if (armed && trigger.kind === 'cron' && trigger.schedule) {
    const persisted = nextRunAt ? new Date(nextRunAt) : null;
    nextRunAt =
      persisted && persisted.getTime() > context.now.getTime()
        ? persisted.toISOString()
        : nextCronFire(trigger.schedule, context.now, trigger.timezone);
  }

  return {
    triggerId: trigger.triggerId,
    workflowId: trigger.workflowId,
    deploymentId: trigger.deploymentId,
    nodeId: trigger.nodeId,
    triggerKey: trigger.triggerKey,
    kind: trigger.kind,
    name: trigger.name ?? trigger.triggerKey,
    schedule: trigger.schedule,
    timezone: trigger.timezone,
    missedRuns: trigger.missedRuns,
    nextRunAt,
    lastRunAt: trigger.lastRunAt,
    consecutiveFailures: trigger.consecutiveFailures,
    armed,
    enabled,
    deployed,
    status,
    ...(trigger.kind === 'webhook' ? { webhookUrl: webhookUrl(context.req, trigger.triggerKey) } : {}),
    createdAt: trigger.createdAt,
    updatedAt: trigger.updatedAt,
  };
}

function testDeliveryId(req: Request): string | null {
  const header = req.header('Idempotency-Key')?.trim();
  if (!header) return `test:${randomUUID()}`;
  const candidate = header.startsWith('test:') ? header : `test:${header}`;
  return TEST_DELIVERY_ID_RE.test(candidate) ? candidate : null;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export function createJ10WorkflowTriggersRouter(deps: J10WorkflowTriggersRouterDeps = {}): Router {
  const router = Router();
  const store = deps.store ?? new WorkflowRuntimeStore();
  const scheduler =
    deps.scheduler ?? new TriggerScheduler({ store, ...(deps.isRuntimeWired ? { isRuntimeWired: deps.isRuntimeWired } : {}) });
  const receiver = deps.receiver ?? new WebhookReceiver(scheduler, store, deps.secretResolver ?? vaultWebhookSecretResolver);
  const vault = deps.vault ?? webhookSecretVault;
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;
  const testRateLimiter = deps.testRateLimiter ?? j10TriggerTestRateLimiter;
  const now = deps.now ?? (() => new Date());

  router.get('/workflows/:workflowId/triggers', requireAuth, readRateLimiter, async (req: Request, res: Response) => {
    try {
      const params = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!params.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const { workflow, error } = await findOwnedWorkflow(params.data, String(user.id));
      if (!workflow) return ownershipError(res, error);

      const workflowObjectId = new mongoose.Types.ObjectId(params.data);
      const [documents, deploymentDoc, nodes, runCounts] = await Promise.all([
        WorkflowTrigger.find({ workflowId: workflowObjectId }).sort({ createdAt: 1 }),
        store.findDeployment(params.data),
        WorkflowNodeV2.find({ workflowId: workflowObjectId, nodeType: 'trigger' }).lean(),
        // US-J10-23 (page Scheduling) : nombre de runs par trigger.
        WorkflowRun.aggregate<{ _id: string; count: number }>([
          { $match: { workflowId: workflowObjectId, triggerKey: { $ne: null } } },
          { $group: { _id: '$triggerKey', count: { $sum: 1 } } },
        ]),
      ]);
      const deployment = deploymentDoc ? toDeploymentContract(deploymentDoc) : null;
      const release = await deployedRelease(store, deployment);
      const enabledByKey = new Map(
        nodes.map((node) => [
          typeof node.nodeData?.triggerKey === 'string' ? node.nodeData.triggerKey : '',
          typeof node.nodeData?.enabled === 'boolean' ? node.nodeData.enabled : true,
        ]),
      );
      const runCountByKey = new Map(runCounts.map((row) => [row._id, row.count]));
      const current = now();
      return res.status(200).json({
        triggers: documents.map((document) => {
          const trigger = toTriggerContract(document);
          return {
            ...serializeTrigger(trigger, {
              req,
              deployment,
              release,
              enabled: enabledByKey.get(trigger.triggerKey),
              now: current,
            }),
            // US-J10-23 : nombre de runs + release active (« déployé sur … ») ;
            // absents des autres routes de sérialisation (create/arm/test).
            runCount: runCountByKey.get(trigger.triggerKey) ?? 0,
            activeReleaseId: release?.releaseId ?? null,
          };
        }),
      });
    } catch (error) {
      logger.error('[J10TriggersRoute] list error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: 'Erreur lors de la lecture des triggers', code: 'TRIGGER_LIST_FAILED' });
    }
  });

  router.post('/workflows/:workflowId/triggers', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const params = workflowIdParamSchema.safeParse(req.params.workflowId);
      if (!params.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const body = createTriggerBodySchema.safeParse(req.body ?? {});
      if (!body.success) {
        const invalidTimezone = body.error.issues.some((issue) => issue.path.includes('timezone'));
        return res.status(invalidTimezone ? 422 : 400).json({
          error: invalidTimezone ? 'Timezone IANA invalide' : 'Corps de requête invalide',
          code: invalidTimezone ? 'INVALID_TIMEZONE' : 'INVALID_BODY',
          details: body.error.issues,
        });
      }
      if (body.data.kind === 'cron' && !isValidCronExpression(body.data.cronExpression)) {
        return res.status(422).json({ error: 'Expression CRON invalide', code: 'INVALID_CRON_EXPRESSION' });
      }
      if (body.data.kind === 'cron' && !isValidTimezone(body.data.timezone)) {
        return res.status(422).json({ error: 'Timezone IANA invalide', code: 'INVALID_TIMEZONE' });
      }

      const user = req.user as IUser;
      const userId = String(user.id);
      const { workflow, error } = await findOwnedWorkflow(params.data, userId);
      if (!workflow) return ownershipError(res, error);

      const current = now();
      const workflowId = params.data;
      const triggerKey = `${body.data.kind}:${randomUUID()}`;
      const triggerId = new mongoose.Types.ObjectId();
      const nodeId = new mongoose.Types.ObjectId();
      const deploymentDoc = await store.findDeployment(workflowId);
      const deployment = deploymentDoc
        ? toDeploymentContract(deploymentDoc)
        : buildDeployment({ deploymentId: new mongoose.Types.ObjectId().toHexString(), workflowId, updatedAt: current });
      const preparedSecret = body.data.kind === 'webhook' ? vault.prepare(userId, current) : null;
      const timezone = body.data.kind === 'cron' ? body.data.timezone : TRIGGER_TIMEZONE;
      const schedule = body.data.kind === 'cron' ? body.data.cronExpression : undefined;
      const trigger = buildWorkflowTrigger({
        triggerId: triggerId.toHexString(),
        workflowId,
        deploymentId: deployment.deploymentId,
        nodeId: nodeId.toHexString(),
        triggerKey,
        kind: body.data.kind,
        name: body.data.name,
        schedule,
        timezone,
        nextRunAt: schedule ? nextCronFire(schedule, current, timezone) : undefined,
        missedRuns: body.data.kind === 'cron' ? body.data.missedRuns : 'skip',
        webhookSecretRef: preparedSecret?.secretRef,
        now: current,
      });
      const label = body.data.name ?? (body.data.kind === 'cron' ? 'Trigger CRON' : 'Trigger webhook');
      const nodeData = {
        robotId: 'TI_005',
        label,
        triggerKey,
        enabled: true,
        ...(body.data.name ? { name: body.data.name } : {}),
        ...(schedule ? { schedule } : {}),
        ...(body.data.kind === 'cron' ? { timezone, missedRuns: body.data.missedRuns } : {}),
        ...(preparedSecret ? { webhookSecretRef: preparedSecret.secretRef } : {}),
      };
      const position = {
        x: 240,
        y: 80 + (await WorkflowNodeV2.countDocuments({ workflowId: new mongoose.Types.ObjectId(workflowId), nodeType: 'trigger' })) * 140,
      };

      await withJ10Transaction(async (session) => {
        if (preparedSecret) await vault.save(preparedSecret, session);
        if (!deploymentDoc) {
          await WorkflowDeployment.fromContract(deployment).save(session ? { session } : undefined);
        }
        await WorkflowNodeV2.create(
          [
            {
              _id: nodeId,
              workflowId: new mongoose.Types.ObjectId(workflowId),
              ownerId: new mongoose.Types.ObjectId(userId),
              nodeType: 'trigger',
              position,
              uiConfig: { label },
              nodeData,
            },
          ],
          session ? { session } : {},
        );
        await WorkflowTrigger.fromContract(trigger).save(session ? { session } : undefined);
      });

      logger.info('[J10TriggersRoute] trigger créé', { workflowId, triggerKey, kind: trigger.kind });
      return res.status(201).json({
        trigger: serializeTrigger(trigger, { req, deployment, release: null, enabled: true, now: current }),
      });
    } catch (error) {
      if (error instanceof WebhookVaultUnavailableError) {
        logger.error('[J10TriggersRoute] vault indisponible', { workflowId: req.params.workflowId });
        return res.status(503).json({ error: 'Vault webhook indisponible', code: 'VAULT_UNAVAILABLE' });
      }
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({ error: 'Trigger déjà existant', code: 'TRIGGER_ALREADY_EXISTS' });
      }
      if (error instanceof Error && error.message.includes('vault://')) {
        return res.status(422).json({ error: 'Référence de secret webhook invalide', code: 'WEBHOOK_SECRET_NOT_VAULT' });
      }
      logger.error('[J10TriggersRoute] create error', {
        workflowId: req.params.workflowId,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la création du trigger', code: 'TRIGGER_CREATE_FAILED' });
    }
  });

  /**
   * PATCH /api/j10/workflows/:workflowId/triggers/:triggerKey (US-J10-23 — page
   * Scheduling « modifier ») : mise à jour du nom et, pour un trigger CRON,
   * de l'expression/timezone/politique de runs manqués. L'API garde
   * l'expression CRON + timezone (les presets simplifiés sont générés côté
   * client). Le nœud V2 lié (`nodeId`) est resynchronisé (label/schedule).
   * - 200 `{ trigger }` ;
   * - 400 INVALID_BODY / 404 TRIGGER_NOT_FOUND / 403 WORKFLOW_FORBIDDEN /
   *   404 WORKFLOW_NOT_FOUND ; 422 INVALID_CRON_EXPRESSION / INVALID_TIMEZONE /
   *   TRIGGER_KIND_CONFLICT (champs CRON sur un webhook).
   */
  router.patch('/workflows/:workflowId/triggers/:triggerKey', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const workflowIdResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const triggerKeyResult = triggerKeyParamSchema.safeParse(req.params.triggerKey);
      if (!workflowIdResult.success || !triggerKeyResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const body = updateTriggerBodySchema.safeParse(req.body ?? {});
      if (!body.success) {
        // Même politique que la création : timezone IANA invalide → 422.
        const invalidTimezone = body.error.issues.some((issue) => issue.path.includes('timezone'));
        return res.status(invalidTimezone ? 422 : 400).json({
          error: invalidTimezone ? 'Timezone IANA invalide' : 'Corps de requête invalide',
          code: invalidTimezone ? 'INVALID_TIMEZONE' : 'INVALID_BODY',
          details: body.error.issues,
        });
      }
      const user = req.user as IUser;
      const userId = String(user.id);
      const workflowId = workflowIdResult.data;
      const triggerKey = triggerKeyResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, userId);
      if (!workflow) return ownershipError(res, error);

      const existing = await WorkflowTrigger.findOne({
        workflowId: new mongoose.Types.ObjectId(workflowId),
        triggerKey,
      });
      if (!existing) {
        return res.status(404).json({ error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' });
      }
      const currentTrigger = toTriggerContract(existing);

      const { name, cronExpression, timezone, missedRuns } = body.data;
      if (currentTrigger.kind === 'webhook' && (cronExpression !== undefined || timezone !== undefined || missedRuns !== undefined)) {
        return res.status(422).json({
          error: 'Un trigger webhook n’accepte pas les champs CRON',
          code: 'TRIGGER_KIND_CONFLICT',
        });
      }
      if (cronExpression !== undefined && !isValidCronExpression(cronExpression)) {
        return res.status(422).json({ error: 'Expression CRON invalide', code: 'INVALID_CRON_EXPRESSION' });
      }
      if (timezone !== undefined && !isValidTimezone(timezone)) {
        return res.status(422).json({ error: 'Timezone IANA invalide', code: 'INVALID_TIMEZONE' });
      }

      const current = now();
      const scheduleChanged =
        (cronExpression !== undefined && cronExpression !== currentTrigger.schedule) ||
        (timezone !== undefined && timezone !== currentTrigger.timezone);
      const nextRunAt =
        scheduleChanged && isTriggerArmed(currentTrigger) && (cronExpression ?? currentTrigger.schedule)
          ? new Date(nextCronFire(cronExpression ?? (currentTrigger.schedule as string), current, timezone ?? currentTrigger.timezone))
          : undefined;

      const updated = await withJ10Transaction(async (session) => {
        const document = await WorkflowTrigger.findByIdAndUpdate(
          existing._id,
          {
            $set: {
              ...(name !== undefined ? { name } : {}),
              ...(cronExpression !== undefined ? { schedule: cronExpression } : {}),
              ...(timezone !== undefined ? { timezone } : {}),
              ...(missedRuns !== undefined ? { missedRuns } : {}),
              ...(nextRunAt ? { nextRunAt } : {}),
              updatedAt: current,
            },
          },
          { returnDocument: 'after', ...(session ? { session } : {}) },
        );
        if (document) {
          await WorkflowNodeV2.updateOne(
            { _id: new mongoose.Types.ObjectId(currentTrigger.nodeId), workflowId: new mongoose.Types.ObjectId(workflowId) },
            {
              $set: {
                ...(name !== undefined ? { 'nodeData.name': name, 'uiConfig.label': name } : {}),
                ...(cronExpression !== undefined ? { 'nodeData.schedule': cronExpression } : {}),
                ...(timezone !== undefined ? { 'nodeData.timezone': timezone } : {}),
                ...(missedRuns !== undefined ? { 'nodeData.missedRuns': missedRuns } : {}),
              },
            },
            session ? { session } : {},
          );
        }
        return document;
      });
      if (!updated) {
        return res.status(404).json({ error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' });
      }

      const deploymentDoc = await store.findDeployment(workflowId);
      const deployment = deploymentDoc ? toDeploymentContract(deploymentDoc) : null;
      const release = await deployedRelease(store, deployment);
      const trigger = toTriggerContract(updated);
      return res.status(200).json({
        trigger: serializeTrigger(trigger, {
          req,
          deployment,
          release,
          enabled: releaseTrigger(release, triggerKey)?.enabled,
          now: current,
        }),
      });
    } catch (error) {
      logger.error('[J10TriggersRoute] update error', {
        workflowId: req.params.workflowId,
        triggerKey: req.params.triggerKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la modification du trigger', code: 'TRIGGER_UPDATE_FAILED' });
    }
  });

  /**
   * DELETE /api/j10/workflows/:workflowId/triggers/:triggerKey (US-J10-23 — page
   * Scheduling « supprimer ») : suppression du trigger ET de son nœud V2 lié
   * (avec les arêtes connectées). Le scheduler ne fire plus ce trigger (il
   * scanne la collection `WorkflowTrigger`).
   * - 200 `{ triggerKey, deleted: true }` ;
   * - 404 TRIGGER_NOT_FOUND / 403 WORKFLOW_FORBIDDEN / 404 WORKFLOW_NOT_FOUND.
   */
  router.delete('/workflows/:workflowId/triggers/:triggerKey', requireAuth, rateLimiter, async (req: Request, res: Response) => {
    try {
      const workflowIdResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const triggerKeyResult = triggerKeyParamSchema.safeParse(req.params.triggerKey);
      if (!workflowIdResult.success || !triggerKeyResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const userId = String(user.id);
      const workflowId = workflowIdResult.data;
      const triggerKey = triggerKeyResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, userId);
      if (!workflow) return ownershipError(res, error);

      const existing = await WorkflowTrigger.findOne({
        workflowId: new mongoose.Types.ObjectId(workflowId),
        triggerKey,
      });
      if (!existing) {
        return res.status(404).json({ error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' });
      }
      const trigger = toTriggerContract(existing);

      await withJ10Transaction(async (session) => {
        const nodeObjectId = new mongoose.Types.ObjectId(trigger.nodeId);
        await WorkflowTrigger.deleteOne({ _id: existing._id }, session ? { session } : {});
        await WorkflowNodeV2.deleteOne(
          { _id: nodeObjectId, workflowId: new mongoose.Types.ObjectId(workflowId) },
          session ? { session } : {},
        );
        await WorkflowEdge.deleteMany(
          {
            workflowId: new mongoose.Types.ObjectId(workflowId),
            $or: [{ sourceNodeId: nodeObjectId }, { targetNodeId: nodeObjectId }],
          },
          session ? { session } : {},
        );
      });

      logger.info('[J10TriggersRoute] trigger supprimé', { workflowId, triggerKey });
      return res.status(200).json({ triggerKey, deleted: true });
    } catch (error) {
      logger.error('[J10TriggersRoute] delete error', {
        workflowId: req.params.workflowId,
        triggerKey: req.params.triggerKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors de la suppression du trigger', code: 'TRIGGER_DELETE_FAILED' });
    }
  });

  const changeArmed = async (req: Request, res: Response, armed: boolean): Promise<Response> => {
    try {
      const workflowIdResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const triggerKeyResult = triggerKeyParamSchema.safeParse(req.params.triggerKey);
      if (!workflowIdResult.success || !triggerKeyResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const user = req.user as IUser;
      const userId = String(user.id);
      const workflowId = workflowIdResult.data;
      const triggerKey = triggerKeyResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, userId);
      if (!workflow) return ownershipError(res, error);

      const existing = await WorkflowTrigger.findOne({
        workflowId: new mongoose.Types.ObjectId(workflowId),
        triggerKey,
      });
      if (!existing) {
        return res.status(404).json({ error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' });
      }
      const currentTrigger = toTriggerContract(existing);
      const deploymentDoc = await store.findDeployment(workflowId);
      const deployment = deploymentDoc ? toDeploymentContract(deploymentDoc) : null;
      const release = await deployedRelease(store, deployment);
      if (armed && (!deployment || !deploymentAcceptsNewTriggers(deployment) || !release)) {
        return res.status(422).json({ error: 'Activer le déploiement avant d’armer ce trigger', code: 'DEPLOYMENT_NOT_ACTIVE' });
      }
      if (armed && !releaseTrigger(release, triggerKey)) {
        return res.status(422).json({
          error: 'La release active ne contient pas ce trigger — publier et activer une nouvelle release',
          code: 'DEPLOYMENT_NOT_ACTIVE',
        });
      }

      const current = now();
      const nextRunAt =
        armed && currentTrigger.kind === 'cron' && currentTrigger.schedule
          ? new Date(nextCronFire(currentTrigger.schedule, current, currentTrigger.timezone))
          : undefined;
      const filter = armed
        ? { workflowId: new mongoose.Types.ObjectId(workflowId), triggerKey, armed: false }
        : { workflowId: new mongoose.Types.ObjectId(workflowId), triggerKey, armed: { $ne: false } };
      const updated = await withJ10Transaction(async (session) => {
        const document = await WorkflowTrigger.findOneAndUpdate(
          filter,
          { $set: { armed, updatedAt: current, ...(nextRunAt ? { nextRunAt } : {}) } },
          { returnDocument: 'after', ...(session ? { session } : {}) },
        );
        if (document) {
          await store.appendDeploymentAudit(
            {
              deploymentId: currentTrigger.deploymentId,
              workflowId,
              action: armed ? 'trigger_armed' : 'trigger_disarmed',
              reason: `${triggerKey} ${armed ? 'armé' : 'désarmé'} par ${userId}`,
              toReleaseId: release?.releaseId,
              authorUserId: userId,
              occurredAt: current,
            },
            session,
          );
        }
        return document;
      });

      if (!updated) {
        await store.appendDeploymentAudit({
          deploymentId: currentTrigger.deploymentId,
          workflowId,
          action: armed ? 'trigger_armed' : 'trigger_disarmed',
          reason: `Conflit ${triggerKey}: déjà ${armed ? 'armé' : 'désarmé'}`,
          authorUserId: userId,
          occurredAt: current,
        });
        return res.status(409).json({
          error: armed ? 'Trigger déjà armé' : 'Trigger déjà désarmé',
          code: armed ? 'TRIGGER_ALREADY_ARMED' : 'TRIGGER_ALREADY_DISARMED',
        });
      }

      const trigger = toTriggerContract(updated);
      return res.status(200).json({
        trigger: serializeTrigger(trigger, {
          req,
          deployment,
          release,
          enabled: releaseTrigger(release, triggerKey)?.enabled,
          now: current,
        }),
      });
    } catch (error) {
      logger.error('[J10TriggersRoute] arm/disarm error', {
        workflowId: req.params.workflowId,
        triggerKey: req.params.triggerKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du changement d’armement', code: 'TRIGGER_ARM_FAILED' });
    }
  };

  router.post('/workflows/:workflowId/triggers/:triggerKey/arm', requireAuth, rateLimiter, (req, res) => changeArmed(req, res, true));
  router.post('/workflows/:workflowId/triggers/:triggerKey/disarm', requireAuth, rateLimiter, (req, res) => changeArmed(req, res, false));

  router.post('/workflows/:workflowId/triggers/:triggerKey/test', requireAuth, testRateLimiter, async (req: Request, res: Response) => {
    try {
      const workflowIdResult = workflowIdParamSchema.safeParse(req.params.workflowId);
      const triggerKeyResult = triggerKeyParamSchema.safeParse(req.params.triggerKey);
      if (!workflowIdResult.success || !triggerKeyResult.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const deliveryId = testDeliveryId(req);
      if (!deliveryId) {
        return res.status(400).json({ error: 'Idempotency-Key invalide', code: 'INVALID_IDEMPOTENCY_KEY' });
      }
      const user = req.user as IUser;
      const userId = String(user.id);
      const workflowId = workflowIdResult.data;
      const triggerKey = triggerKeyResult.data;
      const { workflow, error } = await findOwnedWorkflow(workflowId, userId);
      if (!workflow) return ownershipError(res, error);

      const document = await WorkflowTrigger.findOne({
        workflowId: new mongoose.Types.ObjectId(workflowId),
        triggerKey,
      });
      if (!document) {
        return res.status(404).json({ error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' });
      }
      const trigger = toTriggerContract(document);
      if (!isTriggerArmed(trigger)) {
        return res.status(409).json({ error: 'Trigger désarmé — aucun run ne sera créé', code: 'TRIGGER_DISARMED' });
      }
      const deploymentDoc = await store.findDeployment(workflowId);
      const deployment = deploymentDoc ? toDeploymentContract(deploymentDoc) : null;
      const release = await deployedRelease(store, deployment);
      if (!deployment || !deploymentAcceptsNewTriggers(deployment) || !release || !releaseTrigger(release, triggerKey)) {
        return res.status(422).json({ error: 'Déploiement actif requis pour tester ce trigger', code: 'DEPLOYMENT_NOT_ACTIVE' });
      }
      if (releaseTrigger(release, triggerKey)?.enabled === false) {
        return res.status(422).json({ error: 'Trigger désactivé dans le graphe', code: 'TRIGGER_DISABLED' });
      }

      const current = now();
      if (trigger.kind === 'webhook') {
        const result = await receiver.receiveTest(workflowId, triggerKey, deliveryId, current);
        if (result.status === 202) {
          await store.appendDeploymentAudit({
            deploymentId: deployment.deploymentId,
            workflowId,
            action: 'trigger_tested',
            reason: `${triggerKey} test ${deliveryId}`,
            toReleaseId: release.releaseId,
            authorUserId: userId,
            occurredAt: current,
          });
        }
        return res.status(result.status).json(result.body);
      }

      const result = await scheduler.admitTriggerRun({
        deployment,
        release,
        trigger,
        kind: 'cron',
        fireKey: deliveryId,
        origin: 'manual_test',
        jobPayload: { origin: 'manual_test', triggerKey, testDeliveryId: deliveryId },
        now: current,
      });
      if (result.kind === 'blocked' || result.kind === 'skipped_missed_runs') {
        const disarmed = result.kind === 'blocked' && result.reason === 'trigger_disarmed';
        return res.status(disarmed ? 409 : 422).json({
          error: 'Test du trigger refusé',
          code: disarmed ? 'TRIGGER_DISARMED' : 'DEPLOYMENT_NOT_ACTIVE',
        });
      }
      await store.appendDeploymentAudit({
        deploymentId: deployment.deploymentId,
        workflowId,
        action: 'trigger_tested',
        reason: `${triggerKey} test ${deliveryId}`,
        toReleaseId: release.releaseId,
        authorUserId: userId,
        occurredAt: current,
      });
      return res.status(201).json({
        runId: result.runId,
        testDeliveryId: deliveryId,
        origin: 'manual_test',
        replayed: result.kind === 'replayed',
      });
    } catch (error) {
      logger.error('[J10TriggersRoute] test error', {
        workflowId: req.params.workflowId,
        triggerKey: req.params.triggerKey,
        error: error instanceof Error ? error.message : String(error),
      });
      return res.status(500).json({ error: 'Erreur lors du test du trigger', code: 'TRIGGER_TEST_FAILED' });
    }
  });

  return router;
}

export default createJ10WorkflowTriggersRouter();
