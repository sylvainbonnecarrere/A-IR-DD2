import { createHmac, timingSafeEqual, createHash } from 'crypto';

import mongoose from 'mongoose';

import { WorkflowDeployment, toDeploymentContract } from '../../models/WorkflowDeployment.model';
import { toReleaseContract } from '../../models/WorkflowRelease.model';
import { Workflow } from '../../models/Workflow.model';
import { WorkflowTrigger, toTriggerContract } from '../../models/WorkflowTrigger.model';
import { WorkflowRuntimeStore } from './workflowRuntimeStore';
import { TriggerScheduler } from './triggerScheduler.service';
import { logger } from '../logger';
import { deploymentAcceptsNewTriggers } from '../../domain/workflow/workflowDeployment.contract';
import {
  buildTriggerRunIdempotencyKey,
  isTriggerArmed,
  type WorkflowTrigger as WorkflowTriggerContract,
} from '../../domain/workflow/workflowTrigger.contract';
import { webhookSecretVault } from './webhookSecretVault.service';

/**
 * Réception des webhooks J10 (US-J10-08, Phase 5 — Tim) : vérification HMAC
 * côté serveur, anti-replay par timestamp, enqueue idempotent.
 *
 * - le secret n'est JAMAIS dans le snapshot de release : seul `webhookSecretRef`
 *   (`vault://…`) y figure ; la valeur est lue côté serveur via le
 *   `WebhookSecretResolver` injecté (défaut : variable d'env
 *   `J10_WEBHOOK_SECRET_<REF_SANITISEE>`) ;
 * - signature : header `x-j10-signature: sha256=<hex>` = HMAC-SHA256 de
 *   `<timestamp>.<rawBody>` ; comparaison en temps constant (`timingSafeEqual`) ;
 * - anti-replay : header `x-j10-timestamp` (ms unix) doit dater de moins de
 *   `WEBHOOK_TIMESTAMP_TOLERANCE_MS` (5 min) ;
 * - rétention (décision 2026-12-08, US-J10-20) : le payload reçu est EFFACÉ
 *   après traitement — JAMAIS persisté (seule son empreinte sha256 sert de clé
 *   d'idempotence) ;
 * - enqueue idempotent : `webhook:<triggerKey>:<sha256(payload)>:<timestamp>`.
 */

export const WEBHOOK_TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;
export const WEBHOOK_SIGNATURE_HEADER = 'x-j10-signature';
export const WEBHOOK_TIMESTAMP_HEADER = 'x-j10-timestamp';

/** Port de résolution du secret webhook depuis sa référence vault:// (jamais la valeur en clair dans le snapshot). */
export type WebhookSecretResolver = (secretRef: string, ownerUserId: string) => Promise<string | null>;

/** Résolver par défaut : variable d'env `J10_WEBHOOK_SECRET_<REF_SANITISEE>` (ex. vault://credentials/webhook-main → J10_WEBHOOK_SECRET_VAULT__CREDENTIALS_WEBHOOK_MAIN). */
export const envWebhookSecretResolver: WebhookSecretResolver = async (secretRef) => {
  const envKey = `J10_WEBHOOK_SECRET_${secretRef.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`;
  const value = process.env[envKey]?.trim();
  return value ? value : null;
};

export const vaultWebhookSecretResolver: WebhookSecretResolver = async (secretRef, ownerUserId) => {
  const stored = await webhookSecretVault.resolve(secretRef, ownerUserId);
  return stored ?? envWebhookSecretResolver(secretRef, ownerUserId);
};

export type WebhookVerificationResult =
  { ok: true; signature: string; timestamp: number; payloadHash: string } | { ok: false; status: 400 | 401; code: string; error: string };

/** Vérifie le format des headers + la fraîcheur du timestamp (anti-replay). Ne touche PAS au secret. */
export function verifyWebhookEnvelope(input: {
  signatureHeader: unknown;
  timestampHeader: unknown;
  now?: Date;
}): WebhookVerificationResult {
  const now = input.now ?? new Date();
  if (typeof input.signatureHeader !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(input.signatureHeader)) {
    return {
      ok: false,
      status: 400,
      code: 'WEBHOOK_SIGNATURE_MALFORMED',
      error: `header ${WEBHOOK_SIGNATURE_HEADER} must be 'sha256=<64 hex>'`,
    };
  }
  if (typeof input.timestampHeader !== 'string' || !/^\d{10,14}$/.test(input.timestampHeader)) {
    return {
      ok: false,
      status: 400,
      code: 'WEBHOOK_TIMESTAMP_MALFORMED',
      error: `header ${WEBHOOK_TIMESTAMP_HEADER} must be a unix-ms timestamp`,
    };
  }
  const timestamp = Number.parseInt(input.timestampHeader, 10);
  if (Math.abs(now.getTime() - timestamp) > WEBHOOK_TIMESTAMP_TOLERANCE_MS) {
    return { ok: false, status: 400, code: 'WEBHOOK_TIMESTAMP_EXPIRED', error: 'webhook timestamp outside tolerance window (anti-replay)' };
  }
  return {
    ok: true,
    signature: input.signatureHeader.slice('sha256='.length).toLowerCase(),
    timestamp,
    payloadHash: '',
  };
}

/** HMAC-SHA256 signé de `<timestamp>.<rawBody>`, comparé en temps constant. */
export function verifyWebhookSignature(rawBody: Buffer, timestamp: number, expectedHex: string, secret: string): boolean {
  const signed = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = createHmac('sha256', secret).update(signed, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function webhookPayloadHash(rawBody: Buffer): string {
  return createHash('sha256').update(rawBody).digest('hex');
}

export interface WebhookReceiveResult {
  status: 202 | 400 | 401 | 404 | 409 | 503;
  body: Record<string, unknown>;
}

export class WebhookReceiver {
  private readonly store: WorkflowRuntimeStore;

  constructor(
    private readonly scheduler: TriggerScheduler,
    store?: WorkflowRuntimeStore,
    private readonly secretResolver: WebhookSecretResolver = envWebhookSecretResolver,
  ) {
    this.store = store ?? new WorkflowRuntimeStore();
  }

  /**
   * Traite un webhook reçu pour `triggerKey` : résolution de la cible (trigger
   * webhook du déploiement actif), vérification HMAC, enqueue idempotent.
   * Le payload brut n'est JAMAIS persisté (seule son empreinte est utilisée).
   */
  async receive(
    triggerKey: string,
    rawBody: Buffer,
    headers: { signature?: unknown; timestamp?: unknown },
    now: Date = new Date(),
    options: { fireKey?: string; testDeliveryId?: string; workflowId?: string } = {},
  ): Promise<WebhookReceiveResult> {
    const envelope = verifyWebhookEnvelope({ signatureHeader: headers.signature, timestampHeader: headers.timestamp, now });
    if (!envelope.ok) {
      return { status: envelope.status, body: { error: envelope.error, code: envelope.code } };
    }

    const triggerDoc = await WorkflowTrigger.findOne({
      kind: 'webhook',
      triggerKey,
      ...(options.workflowId ? { workflowId: new mongoose.Types.ObjectId(options.workflowId) } : {}),
    });
    if (!triggerDoc) {
      // 401 (pas 404) : ne pas oracle-énumérer les triggerKey existants.
      return { status: 401, body: { error: 'Webhook non reconnu ou signature invalide', code: 'WEBHOOK_UNAUTHORIZED' } };
    }
    const trigger = toTriggerContract(triggerDoc);

    const deploymentDoc = await WorkflowDeployment.findOne({ workflowId: triggerDoc.workflowId });
    if (!deploymentDoc) {
      return { status: 401, body: { error: 'Webhook non reconnu ou signature invalide', code: 'WEBHOOK_UNAUTHORIZED' } };
    }
    const deployment = toDeploymentContract(deploymentDoc);

    const ownerUserId = await this.ownerOfWorkflow(trigger.workflowId);
    const secretRef = trigger.webhookSecretRef;
    const secret = secretRef && ownerUserId ? await this.secretResolver(secretRef, ownerUserId) : null;
    if (!secret || !verifyWebhookSignature(rawBody, envelope.timestamp, envelope.signature, secret)) {
      logger.warn('[J10 webhook] signature HMAC invalide', { triggerKey });
      return { status: 401, body: { error: 'Signature HMAC invalide', code: 'WEBHOOK_SIGNATURE_INVALID' } };
    }

    if (!isTriggerArmed(trigger)) {
      return { status: 409, body: { error: 'Trigger désarmé — aucun run ne sera créé', code: 'TRIGGER_DISARMED' } };
    }

    if (!deploymentAcceptsNewTriggers(deployment)) {
      // Kill switch ON / déploiement non actif : aucun nouveau trigger.
      return { status: 409, body: { error: 'Déploiement non accepteur de triggers (kill switch ou inactif)', code: 'TRIGGERS_DISABLED' } };
    }

    const releaseDoc = deployment.activeReleaseId ? await this.store.findRelease(deployment.activeReleaseId) : null;
    if (!releaseDoc) {
      return { status: 409, body: { error: 'Release active introuvable', code: 'RELEASE_NOT_FOUND' } };
    }
    const release = toReleaseContract(releaseDoc);

    await this.store.appendDeploymentAudit({
      deploymentId: deployment.deploymentId,
      workflowId: deployment.workflowId,
      action: 'trigger_received',
      reason: `webhook '${triggerKey}' reçu (empreinte ${webhookPayloadHash(rawBody).slice(0, 16)}…)`,
      toReleaseId: release.releaseId,
      authorUserId: release.authorUserId,
      occurredAt: now,
    });

    const fireKey = options.fireKey ?? `${webhookPayloadHash(rawBody)}:${envelope.timestamp}`;
    const result = await this.scheduler.admitTriggerRun({
      deployment,
      release,
      trigger,
      kind: 'webhook',
      fireKey,
      // Rétention US-J10-20 : le payload n'est PAS transmis au job — empreinte seule.
      jobPayload: {
        origin: 'webhook',
        triggerKey,
        payloadSha256: webhookPayloadHash(rawBody),
        ...(options.testDeliveryId ? { testDeliveryId: options.testDeliveryId } : {}),
      },
      now,
    });

    if (result.kind === 'blocked' || result.kind === 'skipped_missed_runs') {
      return { status: 409, body: { error: 'Déploiement non accepteur de triggers', code: 'TRIGGERS_DISABLED' } };
    }
    return {
      status: 202,
      body: {
        accepted: true,
        runId: result.runId,
        replayed: result.kind === 'replayed',
        deferred: result.deferred,
        ...(options.testDeliveryId ? { testDeliveryId: options.testDeliveryId } : {}),
      },
    };
  }

  async receiveTest(workflowId: string, triggerKey: string, testDeliveryId: string, now: Date = new Date()): Promise<WebhookReceiveResult> {
    if (!/^test:[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(testDeliveryId)) {
      return { status: 400, body: { error: 'Identifiant de test invalide', code: 'INVALID_TEST_DELIVERY_ID' } };
    }
    if (!mongoose.Types.ObjectId.isValid(workflowId)) {
      return { status: 400, body: { error: 'Workflow invalide', code: 'INVALID_PARAMS' } };
    }
    const triggerDoc = await WorkflowTrigger.findOne({
      kind: 'webhook',
      triggerKey,
      workflowId: new mongoose.Types.ObjectId(workflowId),
    });
    if (!triggerDoc) {
      return { status: 404, body: { error: 'Trigger introuvable', code: 'TRIGGER_NOT_FOUND' } };
    }
    const trigger = toTriggerContract(triggerDoc);
    const ownerUserId = await this.ownerOfWorkflow(trigger.workflowId);
    const secret = trigger.webhookSecretRef && ownerUserId ? await this.secretResolver(trigger.webhookSecretRef, ownerUserId) : null;
    if (!secret) {
      return { status: 503, body: { error: 'Vault webhook indisponible', code: 'VAULT_UNAVAILABLE' } };
    }
    const rawBody = Buffer.from(JSON.stringify({ test: true, testDeliveryId }), 'utf8');
    const timestamp = now.getTime();
    const signature = createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody.toString('utf8')}`, 'utf8')
      .digest('hex');
    return this.receive(triggerKey, rawBody, { signature: `sha256=${signature}`, timestamp: String(timestamp) }, now, {
      fireKey: testDeliveryId,
      testDeliveryId,
      workflowId,
    });
  }

  private async ownerOfWorkflow(workflowId: string): Promise<string | null> {
    const workflow = await Workflow.findById(new mongoose.Types.ObjectId(workflowId)).select('userId').lean();
    return workflow?.userId ? workflow.userId.toHexString() : null;
  }
}

export { buildTriggerRunIdempotencyKey, type WorkflowTriggerContract };
