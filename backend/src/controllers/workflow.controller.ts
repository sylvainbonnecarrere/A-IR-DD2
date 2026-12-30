/**
 * @fileoverview Contrôleur Workflow - Gestion des instances d'agents
 *
 * Implémente les opérations transactionnelles critiques :
 * - Création atomique Instance + Node
 * - Suppression cascade (Node → Instance → Journals)
 * - Mise à jour partielle optimisée
 *
 * @see Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md (historique persistance V1→V2, anciennement Guides/WIP/PLAN_CORRECTIF_PERSISTANCE_WORKFLOW.md et PERSISTANCES_ROUTES.md — références mortes résolues en P5-a)
 * Documentation vivante de la persistance V2 : AGENTS.md §Layout/Invariants + backend/src/repositories/ + backend/src/migrations/
 */

import { logger } from '../services/logger';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Workflow } from '../models/Workflow.model';
import { AgentInstance } from '../models/AgentInstance.model';
import { AgentPrototype } from '../models/AgentPrototype.model';
import { WorkflowNodeV2 } from '../models/WorkflowNodeV2.model';
import type { IWorkflowNodeUIConfig, IWorkflowNodeV2 } from '../models/WorkflowNodeV2.model';
import { AgentJournal } from '../models/AgentJournal.model';
import { WorkflowEdge } from '../models/WorkflowEdge.model';
import { AgentInstanceDeletionPolicyService } from '../services/agentInstanceDeletionPolicy.service';
import type { DeleteAgentInstancePolicyAudit } from '../services/agentInstanceDeletionPolicy.service';
import { CreateInstanceResponse, sanitizePersistenceConfigForInstanceEgress } from '../types/persistence';
import { IUser } from '../models/User.model';
import { CanonicalRobotIdEnum, DEFAULT_ROBOT_ID } from '../types/robotIds';
import { WorkflowRepository } from '../repositories/WorkflowRepository';
import { CreateWorkflowInstanceUseCase } from '../application/workflows/createWorkflowInstance.usecase';
// US-J10-15 : validation edges→nœuds via le contrat US-J10-14 (domain/ en lecture seule).
import { ReleaseEdgeConditionSchema, validateReleaseSnapshotGraph } from '../domain/workflow/workflowRelease.contract';
import { computeDraftGraphRevision } from '../services/j10/releaseSnapshotBuilder';

// ============================================
// SCHÉMAS DE VALIDATION ZOD
// ============================================

const ToolConfigSchema = z.object({
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  parameters: z.record(z.string(), z.unknown()).optional(),
});

const AgentConfigurationSchema = z.object({
  llmProvider: z.string().min(1),
  llmModel: z.string().min(1),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().positive().optional(),
  systemPrompt: z.string().optional(),
  tools: z.array(ToolConfigSchema).optional(),
  historyConfig: z
    .object({
      maxMessages: z.number().positive().optional(),
      summarizeAfter: z.number().positive().optional(),
    })
    .optional(),
  outputConfig: z.record(z.string(), z.unknown()).optional(),
});

const PersistenceOptionsSchema = z.object({
  // ⭐ New properties
  saveChat: z.boolean().optional(),
  saveChatHistory: z.boolean().optional(),
  saveErrors: z.boolean().optional(),
  saveTasks: z.boolean().optional(),
  saveTaskExecution: z.boolean().optional(),
  saveLinks: z.boolean().optional(),
  saveMedia: z.boolean().optional(),
  allowWorkspaceWrite: z.boolean().optional(),
  mediaStorage: z.enum(['db', 'local', 'cloud']).optional(),
  saveHistorySummary: z.boolean().optional(),
  // ⭐ Legacy properties (backward compatibility)
  mediaStorageMode: z.enum(['database', 'local', 'cloud']).optional(),
  summarizeHistory: z.boolean().optional(),
  retentionDays: z.number().positive().optional(),
});

const PositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

const CreateInstanceBodySchema = z.object({
  agentConfig: z.object({
    name: z.string().min(1).max(100),
    role: z.string().min(1).max(200),
    // US-J10-26 (insight-27 A2) : prototypeId REQUIRED — jamais d'instance persistée
    // sans prototype (sinon le nœud est silencieusement exclu du snapshot de run).
    prototypeId: z.string().regex(/^[a-f\d]{24}$/i, 'prototypeId must be a valid MongoDB ObjectId'),
    // US-J10-26 : prototypeVersion optionnel au body — résolu depuis le prototype
    // (updatedAt) si absent, comme la route from-prototype.
    prototypeVersion: z.string().optional(),
    robotId: CanonicalRobotIdEnum.default(DEFAULT_ROBOT_ID),
    configuration: AgentConfigurationSchema,
  }),
  persistenceOptions: PersistenceOptionsSchema.optional(),
  position: PositionSchema,
});

const DeleteNodeQuerySchema = z.object({
  mediaPolicy: z.enum(['delete_media', 'orphan_media']).optional().default('delete_media'),
});

// ============================================
// SCHÉMAS US-J10-15 — mutations V2 du graphe + brouillon
// ============================================

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const objectIdField = (field: string) => z.string().regex(OBJECT_ID_RE, `${field} must be a valid MongoDB ObjectId`);

const EdgeTypeSchema = z.enum(['default', 'step', 'smoothstep', 'straight']);

const CreateEdgeBodySchema = z.object({
  source: objectIdField('source'),
  target: objectIdField('target'),
  sourceHandle: z.string().max(120).optional(),
  targetHandle: z.string().max(120).optional(),
  type: EdgeTypeSchema.optional(),
  animated: z.boolean().optional(),
  label: z.string().max(300).optional(),
  // US-J10-16 : arête conditionnelle (prédicat sur l'output du nœud source).
  condition: ReleaseEdgeConditionSchema.optional(),
  // US-EZIM-G1-01 : idempotence client (optionnel, sans défaut — hash de révision stable).
  // Le client envoie un uuid (crypto.randomUUID) : format uuid strict, pas un objet de requête.
  clientEdgeId: z.string().trim().min(1).max(120).uuid().optional(),
});

const UpdateEdgeBodySchema = z.object({
  source: objectIdField('source').optional(),
  target: objectIdField('target').optional(),
  sourceHandle: z.string().max(120).optional(),
  targetHandle: z.string().max(120).optional(),
  type: EdgeTypeSchema.optional(),
  animated: z.boolean().optional(),
  label: z.string().max(300).optional(),
  // US-J10-16 : arête conditionnelle (prédicat sur l'output du nœud source).
  condition: ReleaseEdgeConditionSchema.optional(),
});

const NodeTypeSchema = z.enum(['agent', 'connection', 'event', 'file', 'trigger', 'action']);

const CreateNodeBodySchema = z.object({
  nodeType: NodeTypeSchema,
  position: PositionSchema,
  instanceId: objectIdField('instanceId').optional(),
  uiConfig: z.record(z.string(), z.unknown()).optional(),
  nodeData: z.record(z.string(), z.unknown()).optional(),
  draftRevision: z.string().trim().min(1).max(120).optional(),
});

const ReplaceNodeBodySchema = z.object({
  nodeType: NodeTypeSchema.optional(),
  position: PositionSchema,
  uiConfig: z.record(z.string(), z.unknown()).optional(),
  nodeData: z.record(z.string(), z.unknown()).optional(),
  draftRevision: z.string().trim().min(1).max(120).nullable().optional(),
});

const SaveDraftBodySchema = z.object({
  draftRevision: z.string().trim().min(1).max(120),
  nodes: z
    .array(
      z.object({
        nodeId: objectIdField('nodes[].nodeId'),
        draftRevision: z.string().trim().min(1).max(120).nullable().optional(),
      }),
    )
    .max(500)
    .optional(),
  // US-J10-21 (C4) : contrôle de révision côté serveur — hash sha256 du brouillon
  // courant ; un mismatch → 409 REVISION_CONFLICT (deux onglets qui sauvegardent).
  expectedRevision: z.string().trim().min(64).max(64).optional(),
});

/** Erreur de validation du graphe → HTTP 422 (jamais de demi-écriture). */
class GraphValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(issues.join('; '));
    this.name = 'GraphValidationError';
    this.issues = issues;
  }
}

// ============================================
// TYPES
// ============================================

interface AuthenticatedRequest extends Request {
  user: IUser;
}

function isTransactionUnsupported(error: unknown): boolean {
  // Driver mongodb >= 7 enveloppe l'erreur serveur (MongoBulkWriteError/MongoServerError
  // avec `originalError`/`errorResponse`) : le message utile peut etre "This MongoDB
  // deployment does not support retryable writes" au lieu de "Transaction numbers are only
  // allowed on a replica set member or mongos". On deroule la chaine d'erreurs.
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    const e = current as { code?: unknown; message?: unknown; originalError?: unknown; errorResponse?: unknown };
    const errorCode = typeof e.code === 'number' ? e.code : undefined;
    const message = typeof e.message === 'string' ? e.message : '';
    if (
      errorCode === 20 ||
      message.includes('Transaction numbers are only allowed') ||
      message.includes('does not support retryable writes')
    ) {
      return true;
    }
    current = e.originalError ?? e.errorResponse;
  }
  return false;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000;
}

/**
 * US-J10-15 : exécute `fn` dans une transaction Mongo (session) quand le déploiement
 * la supporte (replica set) ; sinon repli sur exécution séquentielle hors session
 * (Mongo standalone — même pattern que createInstance/deleteNode). Toute erreur de
 * `fn` annule la transaction : aucun effet partiel n'est persisté.
 */
async function withGraphTransaction<T>(fn: (session: mongoose.ClientSession | undefined) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    try {
      session.startTransaction();
      const result = await fn(session);
      await session.commitTransaction();
      return result;
    } catch (error) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
      if (!isTransactionUnsupported(error)) {
        throw error;
      }
      return await fn(undefined);
    }
  } finally {
    session.endSession();
  }
}

interface WorkflowNodeRef {
  _id: mongoose.Types.ObjectId;
}

/**
 * US-J10-15 : validation à l'écriture d'une arête via le contrat US-J10-14
 * (`validateReleaseSnapshotGraph`) : source/target doivent référencer des nœuds
 * existants du workflow + interdiction de boucle (source === target → rejet).
 */
async function assertEdgeReferencesExistingNodes(
  workflowId: string,
  candidate: { edgeId: string; sourceNodeId: string; targetNodeId: string },
  session: mongoose.ClientSession | undefined,
): Promise<void> {
  const issues: string[] = [];

  if (candidate.sourceNodeId === candidate.targetNodeId) {
    issues.push(`edge '${candidate.edgeId}': self-loop forbidden (source === target '${candidate.sourceNodeId}')`);
  }

  const nodeQuery = WorkflowNodeV2.find({ workflowId }, { _id: 1 }).lean();
  const nodes: WorkflowNodeRef[] = session ? await nodeQuery.session(session) : await nodeQuery;
  const graphValidation = validateReleaseSnapshotGraph({
    nodes: nodes.map((node) => ({ nodeId: node._id.toString(), capabilities: [], tools: [], config: {} })),
    edges: [{ edgeId: candidate.edgeId, sourceNodeId: candidate.sourceNodeId, targetNodeId: candidate.targetNodeId, edgeType: 'default' }],
  });
  issues.push(...graphValidation.errors);

  if (issues.length > 0) {
    throw new GraphValidationError(issues);
  }
}

/** Forme React Flow d'une arête V2 (rétro-compatible : repli sur les refs legacy instance). */
function toReactFlowEdge(edge: {
  _id: mongoose.Types.ObjectId;
  sourceNodeId?: mongoose.Types.ObjectId;
  targetNodeId?: mongoose.Types.ObjectId;
  sourceInstanceId?: mongoose.Types.ObjectId;
  targetInstanceId?: mongoose.Types.ObjectId;
  sourceHandle?: string;
  targetHandle?: string;
  edgeType: string;
  animated?: boolean;
  label?: string;
  clientEdgeId?: string;
}) {
  return {
    id: edge._id.toString(),
    source: (edge.sourceNodeId ?? edge.sourceInstanceId)?.toString(),
    target: (edge.targetNodeId ?? edge.targetInstanceId)?.toString(),
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    type: edge.edgeType,
    animated: edge.animated ?? false,
    label: edge.label,
    clientEdgeId: edge.clientEdgeId,
  };
}

function sanitizeNodeData(nodeData: Record<string, unknown> | undefined): Record<string, unknown> {
  const sanitized = { ...(nodeData ?? {}) };
  delete sanitized.webhookSecretRef;
  return sanitized;
}

/** Forme React Flow d'un nœud V2 (identique à GET /:id/v2/graph). */
function toReactFlowNode(
  node: {
    _id: mongoose.Types.ObjectId;
    nodeType: string;
    position: { x: number; y: number };
    instanceId?: mongoose.Types.ObjectId;
    uiConfig?: IWorkflowNodeUIConfig;
    nodeData?: Record<string, unknown>;
    draftRevision?: string;
  },
  includeNodeData = true,
) {
  // uiConfig est un sous-document Mongoose : toObject() pour éviter de sérialiser son état interne.
  const uiConfigHolder = node.uiConfig as unknown as { toObject?: () => Record<string, unknown> } | undefined;
  const uiConfig =
    uiConfigHolder && typeof uiConfigHolder.toObject === 'function'
      ? uiConfigHolder.toObject()
      : ((node.uiConfig ?? {}) as Record<string, unknown>);
  const nodeData = includeNodeData ? sanitizeNodeData(node.nodeData) : {};
  return {
    id: node._id.toString(),
    type: node.nodeType,
    position: { x: node.position.x, y: node.position.y },
    data: {
      instanceId: node.instanceId?.toString(),
      ...uiConfig,
      ...nodeData,
      draftRevision: node.draftRevision,
    },
  };
}

// ============================================
// CONTRÔLEUR
// ============================================

export class WorkflowController {
  /**
   * POST /api/workflows/:id/instances
   *
   * Création atomique d'une instance d'agent et de son nœud visuel.
   * Utilise une transaction MongoDB pour garantir la cohérence.
   */
  static async createInstance(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const user = req.user;

      // Validation du body
      const parseResult = CreateInstanceBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({
          error: 'Validation error',
          details: parseResult.error.flatten(),
        });
        return;
      }

      const body = parseResult.data;

      // US-J10-26 (insight-27 A2) : résoudre prototypeVersion depuis le prototype
      // (updatedAt) si absent du body — même logique que la route from-prototype.
      // Le prototype doit exister et appartenir à l'utilisateur (ownership).
      // Validation ObjectId explicite (sanitizer CodeQL) en plus du zod.
      const prototypeId = body.agentConfig.prototypeId;
      if (!mongoose.Types.ObjectId.isValid(prototypeId)) {
        res.status(400).json({ error: 'prototypeId invalide' });
        return;
      }
      let resolvedPrototypeVersion = body.agentConfig.prototypeVersion;
      const prototype = await AgentPrototype.findOne({ _id: prototypeId, userId: user.id });
      if (!prototype) {
        res.status(404).json({ error: 'Prototype introuvable' });
        return;
      }
      if (!resolvedPrototypeVersion) {
        resolvedPrototypeVersion = prototype.updatedAt?.toISOString();
      }

      const workflowRepository = new WorkflowRepository();
      const createWorkflowInstanceUseCase = new CreateWorkflowInstanceUseCase(
        workflowRepository,
        AgentInstance,
        WorkflowNodeV2,
        AgentJournal,
      );

      // withGraphTransaction (pattern US-J10-15) : commit explicite de la
      // transaction + repli séquentiel hors session quand Mongo ne supporte
      // pas les transactions (standalone, ex. CI). L'ancien code laissait la
      // transaction ouverte jusqu'à session.endSession() qui l'avortait.
      const result = await withGraphTransaction((session) =>
        createWorkflowInstanceUseCase.execute(
          {
            workflowId,
            userId: user.id,
            body: {
              agentConfig: {
                ...body.agentConfig,
                prototypeVersion: resolvedPrototypeVersion,
                robotId: body.agentConfig.robotId || DEFAULT_ROBOT_ID,
              },
              persistenceOptions: body.persistenceOptions,
              position: body.position,
            },
          },
          session,
        ),
      );

      if (result.kind === 'not_found') {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      const response: CreateInstanceResponse = {
        instance: {
          _id: result.instance._id.toString(),
          name: result.instance.name,
          role: result.instance.role,
          status: result.instance.status,
          persistenceConfig: sanitizePersistenceConfigForInstanceEgress(result.instance.persistenceConfig),
          configuration_json: {
            llmProvider: result.instance.llmProvider,
            llmModel: result.instance.llmModel,
            systemPrompt: result.instance.systemPrompt,
            role: result.instance.role,
            tools: result.instance.tools || [],
            capabilities: result.instance.capabilities || [],
            outputConfig: result.instance.outputConfig as Record<string, unknown> | undefined,
            historyConfig: result.instance.historyConfig as Record<string, unknown> | undefined,
          },
        },
        node: {
          _id: result.node._id.toString(),
          instanceId: result.instance._id.toString(),
          position: result.node.position,
        },
      };

      logger.debug(`[WorkflowController] Instance créée: ${result.instance._id} dans workflow ${workflowId}`);
      res.status(201).json(response);
    } catch (error) {
      logger.error('[WorkflowController] createInstance error:', error);

      if (error instanceof mongoose.Error.ValidationError) {
        res.status(400).json({
          error: 'Validation error',
          details: error.message,
        });
        return;
      }

      res.status(500).json({
        error: 'Erreur création instance',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * PUT /api/workflows/:id/v2/instances/:instanceId/prototype
   *
   * US-J10-28 — Reattach-in-place d'une instance ORPHELINE (snapshotStatus='orphaned') :
   * pose prototypeId + prototypeVersion (résolu depuis prototype.updatedAt) +
   * snapshotStatus:'ok' sur l'instance EXISTANTE. Jamais de suppression/recréation.
   * Après reattach, buildAgentNode ne produit plus d'issue → run/release repasse à 201.
   *
   * Body: { prototypeId } (ObjectId zod)
   * Response: 200 { instance } sérialisée (whitelist existante)
   * - 400 prototypeId invalide (sanitizer CodeQL explicite)
   * - 404 prototype inconnu/autre utilisateur, instance introuvable, workflow introuvable
   * - 403 ownership workflow/instance
   * - 409 INSTANCE_NOT_ORPHANED si l'instance est déjà réparée (snapshotStatus != 'orphaned')
   */
  static async reattachInstancePrototype(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const instanceId = req.params.instanceId;
      const user = req.user;

      // Validation des params ObjectId (sanitizer CodeQL explicite).
      if (!mongoose.Types.ObjectId.isValid(workflowId) || !mongoose.Types.ObjectId.isValid(instanceId)) {
        res.status(400).json({ error: 'workflowId ou instanceId invalide' });
        return;
      }

      // Validation du body.
      const bodySchema = z.object({ prototypeId: z.string().regex(/^[a-f\d]{24}$/i, 'prototypeId doit être un ObjectId valide') }).strict();
      const parseResult = bodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const { prototypeId } = parseResult.data;

      // Ownership workflow + instance.
      const workflow = await Workflow.findOne({ _id: workflowId, userId: user.id });
      if (!workflow) {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }
      const instance = await AgentInstance.findOne({ _id: instanceId, workflowId, userId: user.id });
      if (!instance) {
        res.status(404).json({ error: 'Instance introuvable' });
        return;
      }

      // US-J10-28 : l'instance doit être orpheline (déjà réparée → 409 explicite).
      if (instance.snapshotStatus !== 'orphaned') {
        res.status(409).json({ error: "Instance déjà rattachée (snapshotStatus != 'orphaned')", code: 'INSTANCE_NOT_ORPHANED' });
        return;
      }

      // Le prototype doit exister et appartenir à l'utilisateur.
      if (!mongoose.Types.ObjectId.isValid(prototypeId)) {
        res.status(400).json({ error: 'prototypeId invalide' });
        return;
      }
      const prototype = await AgentPrototype.findOne({ _id: prototypeId, userId: user.id });
      if (!prototype) {
        res.status(404).json({ error: 'Prototype introuvable' });
        return;
      }
      const resolvedPrototypeVersion = prototype.updatedAt?.toISOString();

      // Reattach-in-place : $set sur l'instance EXISTANTE (jamais de suppression/recréation).
      instance.prototypeId = new mongoose.Types.ObjectId(prototypeId);
      instance.prototypeVersion = resolvedPrototypeVersion;
      instance.snapshotStatus = 'ok';
      await instance.save();

      logger.info('[WorkflowController] Instance réattachée in-place', {
        instanceId: instance._id.toString(),
        workflowId,
        prototypeId,
      });

      res.status(200).json({
        instance: {
          _id: instance._id.toString(),
          name: instance.name,
          role: instance.role,
          status: instance.status,
          prototypeId: instance.prototypeId?.toString(),
          prototypeVersion: instance.prototypeVersion,
          snapshotStatus: instance.snapshotStatus,
        },
      });
    } catch (error) {
      logger.error('[WorkflowController] reattachInstancePrototype error:', error);
      res.status(500).json({
        error: 'Erreur reattachement instance',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * DELETE /api/workflows/:id/nodes/:nodeId
   *
   * Suppression en cascade transactionnelle :
   * - WorkflowNode
   * - AgentInstance (si type agent)
   * - AgentJournals liés selon politique media
   * - WorkflowEdges connectés
   * - Médias supprimés ou orphelinés selon politique
   */
  static async deleteNode(req: AuthenticatedRequest, res: Response): Promise<void> {
    const session = await mongoose.startSession();

    try {
      const { id: workflowId, nodeId } = req.params;
      const user = req.user;
      const queryParseResult = DeleteNodeQuerySchema.safeParse(req.query);

      if (!queryParseResult.success) {
        res.status(400).json({
          error: 'Validation error',
          details: queryParseResult.error.flatten(),
        });
        return;
      }

      // Vérifier le workflow
      const workflow = await Workflow.findOne({
        _id: workflowId,
        userId: user.id,
      });

      if (!workflow) {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      // Trouver le nœud
      const node = await WorkflowNodeV2.findOne({
        _id: nodeId,
        workflowId,
        ownerId: user.id,
      });

      if (!node) {
        res.status(404).json({ error: 'Nœud introuvable' });
        return;
      }

      try {
        const deletionPolicyService = new AgentInstanceDeletionPolicyService();

        const executeDelete = async (useSession: boolean) => {
          let deletedInstanceId: string | null = null;
          let journalsDeleted = 0;
          let mediaDeleted = 0;
          let mediaReferencesDeleted = 0;
          let mediaReferencesOrphaned = 0;
          let retainedMediaEntries = 0;
          let mediaPolicy: 'delete_media' | 'orphan_media' | null = null;
          let audit: DeleteAgentInstancePolicyAudit | null = null;

          if (node.nodeType === 'agent' && node.instanceId) {
            deletedInstanceId = node.instanceId.toString();
            mediaPolicy = queryParseResult.data.mediaPolicy;

            const deletionResult = await deletionPolicyService.deleteInstanceWithPolicy({
              userId: user.id,
              workflowId,
              instanceId: deletedInstanceId,
              mediaPolicy,
              session: useSession ? session : undefined,
              deleteInstance: false,
              persistAudit: false,
              auditOrigin: 'workflow_v2_node_delete_route',
              triggeredBy: user.id,
            });

            journalsDeleted = deletionResult.journalsDeleted;
            mediaDeleted = deletionResult.mediaFilesDeleted;
            mediaReferencesDeleted = deletionResult.mediaReferencesDeleted;
            mediaReferencesOrphaned = deletionResult.mediaReferencesOrphaned;
            retainedMediaEntries = deletionResult.retainedMediaEntries;
            audit = deletionResult.audit;

            if (useSession) {
              await AgentInstance.deleteOne({ _id: node.instanceId }, { session });
            } else {
              await AgentInstance.deleteOne({ _id: node.instanceId });
            }
          }

          const edgeDeleteQuery = {
            workflowId,
            $or: [
              { sourceNodeId: nodeId },
              { targetNodeId: nodeId },
              // Repli legacy : arêtes migrées (008) référençant l'instance du nœud
              ...(node.instanceId ? [{ sourceInstanceId: node.instanceId }, { targetInstanceId: node.instanceId }] : []),
            ],
          };

          const edgesDeleted = useSession
            ? await WorkflowEdge.deleteMany(edgeDeleteQuery, { session })
            : await WorkflowEdge.deleteMany(edgeDeleteQuery);

          if (useSession) {
            await WorkflowNodeV2.deleteOne({ _id: nodeId }, { session });
          } else {
            await WorkflowNodeV2.deleteOne({ _id: nodeId });
          }

          return {
            deletedInstanceId,
            journalsDeleted,
            mediaDeleted,
            mediaReferencesDeleted,
            mediaReferencesOrphaned,
            retainedMediaEntries,
            mediaPolicy,
            audit,
            edgesDeleted: edgesDeleted.deletedCount || 0,
          };
        };

        let deleteResult: Awaited<ReturnType<typeof executeDelete>>;

        try {
          session.startTransaction();
          await Workflow.findById(workflowId).session(session);
          deleteResult = await executeDelete(true);
          await session.commitTransaction();
        } catch (transactionError) {
          if (session.inTransaction()) {
            await session.abortTransaction();
          }

          if (!isTransactionUnsupported(transactionError)) {
            throw transactionError;
          }

          deleteResult = await executeDelete(false);
        }

        if (deleteResult.audit) {
          const persistedAudit = await deletionPolicyService.persistDeletionAudit(deleteResult.audit);
          deleteResult.audit.journalId = persistedAudit.journalId;
          deleteResult.audit.persistenceError = persistedAudit.persistenceError;
        }

        logger.debug(`[WorkflowController] Nœud supprimé: ${nodeId}`, {
          deletedInstanceId: deleteResult.deletedInstanceId,
          journalsDeleted: deleteResult.journalsDeleted,
          mediaDeleted: deleteResult.mediaDeleted,
          edgesDeleted: deleteResult.edgesDeleted,
        });

        res.json({
          success: true,
          deletedNodeId: nodeId,
          deletedInstanceId: deleteResult.deletedInstanceId,
          mediaPolicy: deleteResult.mediaPolicy,
          audit: deleteResult.audit
            ? {
                journalId: deleteResult.audit.journalId || null,
                severity: deleteResult.audit.severity,
                anomalyCount: deleteResult.audit.anomalyCount,
                anomalyCodes: deleteResult.audit.anomalies.map((anomaly) => anomaly.code),
                origin: deleteResult.audit.origin,
              }
            : null,
          deletedCounts: {
            journals: deleteResult.journalsDeleted,
            edges: deleteResult.edgesDeleted,
            mediaFiles: deleteResult.mediaDeleted,
            mediaReferencesDeleted: deleteResult.mediaReferencesDeleted,
            mediaReferencesOrphaned: deleteResult.mediaReferencesOrphaned,
            retainedMediaEntries: deleteResult.retainedMediaEntries,
          },
        });
      } catch (transactionError) {
        if (session.inTransaction()) {
          await session.abortTransaction();
        }
        throw transactionError;
      }
    } catch (error) {
      logger.error('[WorkflowController] deleteNode error:', error);
      res.status(500).json({
        error: 'Erreur suppression nœud',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      session.endSession();
    }
  }

  /**
   * GET /api/workflows/:id (Version légère)
   *
   * Récupère uniquement la structure visuelle du workflow :
   * - Workflow metadata
   * - Nodes (sans charger les instances complètes)
   * - Edges
   */
  static async getWorkflowGraph(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const user = req.user;

      const workflow = await Workflow.findOne({
        _id: workflowId,
        userId: user.id,
      });

      if (!workflow) {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      // Charger nœuds et edges en parallèle
      const [nodes, edges] = await Promise.all([WorkflowNodeV2.find({ workflowId }).lean(), WorkflowEdge.find({ workflowId }).lean()]);

      // Transformer les nœuds pour React Flow. US-J10-24 : nodeData inclus pour
      // TOUS les types non-agent (trigger/event/action…) — nécessaire à
      // l'hydratation du graphe au reload ; sanitizeNodeData retire
      // webhookSecretRef. Comportement agent inchangé (pas de nodeData).
      const transformedNodes = nodes.map((node) => toReactFlowNode(node, node.nodeType !== 'agent'));

      // Transformer les edges pour React Flow (US-J10-15 : refs nœuds V2, repli legacy instance)
      const transformedEdges = edges.map((edge) => toReactFlowEdge(edge as unknown as Parameters<typeof toReactFlowEdge>[0]));

      res.json({
        workflow: {
          _id: workflow._id,
          name: workflow.name,
          description: workflow.description,
          isDirty: workflow.isDirty,
          canvasState: workflow.canvasState,
          lastSavedAt: workflow.lastSavedAt,
          draftRevision: workflow.draftRevision ?? null,
        },
        nodes: transformedNodes,
        edges: transformedEdges,
      });
    } catch (error) {
      logger.error('[WorkflowController] getWorkflowGraph error:', error);
      res.status(500).json({
        error: 'Erreur récupération workflow',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * PATCH /api/workflows/:id/nodes/:nodeId
   *
   * Mise à jour partielle d'un nœud (position, uiConfig).
   * Optimisé pour les updates fréquents de position lors du drag.
   */
  static async updateNode(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id: workflowId, nodeId } = req.params;
      const user = req.user;
      const { position, uiConfig } = req.body;

      // Construction de l'update
      const updateFields: Record<string, unknown> = {};

      if (position && typeof position.x === 'number' && typeof position.y === 'number') {
        updateFields.position = position;
      }

      if (uiConfig && typeof uiConfig === 'object') {
        // Merge avec l'existant via dot notation
        for (const [key, value] of Object.entries(uiConfig)) {
          updateFields[`uiConfig.${key}`] = value;
        }
      }

      if (Object.keys(updateFields).length === 0) {
        res.status(400).json({ error: 'Aucun champ à mettre à jour' });
        return;
      }

      const result = await WorkflowNodeV2.findOneAndUpdate(
        {
          _id: nodeId,
          workflowId,
          ownerId: user.id,
        },
        { $set: updateFields },
        { returnDocument: 'after' },
      );

      if (!result) {
        res.status(404).json({ error: 'Nœud introuvable' });
        return;
      }

      const responseNode = result.toObject();
      responseNode.nodeData = sanitizeNodeData(responseNode.nodeData);
      res.json({ success: true, node: responseNode });
    } catch (error) {
      logger.error('[WorkflowController] updateNode error:', error);
      res.status(500).json({
        error: 'Erreur mise à jour nœud',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — POST /api/workflows/:id/v2/nodes
   *
   * Création transactionnelle d'un nœud V2 (sans instance agent — utiliser
   * POST /:id/v2/instances pour un nœud agent + instance).
   */
  static async createNode(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const user = req.user;

      const parseResult = CreateNodeBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const body = parseResult.data;

      const workflow = await Workflow.findOne({ _id: workflowId, userId: user.id });
      if (!workflow) {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      const node = await withGraphTransaction(async (session) => {
        const createOptions = session ? { session } : {};
        const [created] = await WorkflowNodeV2.create(
          [
            {
              workflowId,
              ownerId: user.id,
              nodeType: body.nodeType,
              position: body.position,
              instanceId: body.instanceId,
              uiConfig: body.uiConfig,
              nodeData: body.nodeData,
              draftRevision: body.draftRevision,
            },
          ],
          createOptions,
        );
        return created;
      });

      logger.debug(`[WorkflowController] Nœud V2 créé: ${node._id} dans workflow ${workflowId}`);
      res.status(201).json({ success: true, node: toReactFlowNode(node) });
    } catch (error) {
      logger.error('[WorkflowController] createNode error:', error);
      res.status(500).json({
        error: 'Erreur création nœud',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — PUT /api/workflows/:id/v2/nodes/:nodeId
   *
   * Remplacement transactionnel des champs mutables d'un nœud V2.
   */
  static async replaceNode(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id: workflowId, nodeId } = req.params;
      const user = req.user;

      const parseResult = ReplaceNodeBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const body = parseResult.data;

      const node = await withGraphTransaction(async (session) => {
        const existingQuery = WorkflowNodeV2.findOne({ _id: nodeId, workflowId, ownerId: user.id });
        const existing = session ? await existingQuery.session(session) : await existingQuery;
        if (!existing) {
          return null;
        }

        existing.position = body.position;
        if (body.nodeType !== undefined) existing.nodeType = body.nodeType;
        if (body.uiConfig !== undefined) existing.uiConfig = body.uiConfig as never;
        if (body.nodeData !== undefined) {
          const webhookSecretRef = existing.nodeData?.webhookSecretRef;
          existing.nodeData = {
            ...body.nodeData,
            ...(typeof webhookSecretRef === 'string' ? { webhookSecretRef } : {}),
          };
        }
        if (body.draftRevision !== undefined) existing.draftRevision = body.draftRevision ?? undefined;

        const saveOptions = session ? { session } : {};
        await existing.save(saveOptions);
        return existing;
      });

      if (!node) {
        res.status(404).json({ error: 'Nœud introuvable' });
        return;
      }

      res.json({ success: true, node: toReactFlowNode(node) });
    } catch (error) {
      logger.error('[WorkflowController] replaceNode error:', error);
      res.status(500).json({
        error: 'Erreur mise à jour nœud',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — POST /api/workflows/:id/v2/edges
   *
   * Création transactionnelle d'une arête V2. Validation à l'écriture :
   * source/target = nœuds existants du workflow, pas de boucle → 422 ;
   * doublon (index unique) → 409.
   */
  static async createEdge(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const user = req.user;

      const parseResult = CreateEdgeBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const body = parseResult.data;

      const workflow = await Workflow.findOne({ _id: workflowId, userId: user.id });
      if (!workflow) {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      // US-EZIM-G1-01 : idempotence par clientEdgeId — si cette clé a déjà été
      // persistée pour ce workflow, on renvoie l'arête existante (pas de doublon).
      if (body.clientEdgeId) {
        // codeql[js/sql-injection]: `clientEdgeId` est validé uuid strict par le schéma Zod
        // ci-dessus (valeur scalaire string, jamais un objet) + `workflowId`/`userId` issus du
        // middleware ownership — conforme au pattern des autres routes V2.
        const existingByClientId = await WorkflowEdge.findOne({ workflowId, userId: user.id, clientEdgeId: body.clientEdgeId }).lean();
        if (existingByClientId) {
          res.status(409).json({
            error: 'Edge déjà existante',
            code: 'EDGE_ALREADY_EXISTS',
            edge: toReactFlowEdge(existingByClientId as unknown as Parameters<typeof toReactFlowEdge>[0]),
          });
          return;
        }
      }

      const edge = await withGraphTransaction(async (session) => {
        await assertEdgeReferencesExistingNodes(
          workflowId,
          { edgeId: 'new-edge', sourceNodeId: body.source, targetNodeId: body.target },
          session,
        );

        const createOptions = session ? { session } : {};
        const [created] = await WorkflowEdge.create(
          [
            {
              workflowId,
              userId: user.id,
              sourceNodeId: new mongoose.Types.ObjectId(body.source),
              targetNodeId: new mongoose.Types.ObjectId(body.target),
              sourceHandle: body.sourceHandle,
              targetHandle: body.targetHandle,
              edgeType: body.type ?? 'default',
              animated: body.animated ?? false,
              label: body.label,
              // US-J10-16 : arête conditionnelle (optionnelle).
              ...(body.condition !== undefined ? { condition: body.condition } : {}),
              // US-EZIM-G1-01 : clé d'idempotence client (optionnelle).
              clientEdgeId: body.clientEdgeId,
            },
          ],
          createOptions,
        );
        return created;
      });

      logger.debug(`[WorkflowController] Edge V2 créée: ${edge._id} dans workflow ${workflowId}`);
      res.status(201).json({ success: true, edge: toReactFlowEdge(edge) });
    } catch (error) {
      if (error instanceof GraphValidationError) {
        res.status(422).json({
          error: 'Edge invalide',
          code: 'INVALID_GRAPH_EDGE',
          issues: error.issues,
        });
        return;
      }
      if (isDuplicateKeyError(error)) {
        res.status(409).json({
          error: 'Edge déjà existante',
          code: 'DUPLICATE_GRAPH_EDGE',
          message: 'An edge with the same source, target and handles already exists for this workflow.',
        });
        return;
      }
      logger.error('[WorkflowController] createEdge error:', error);
      res.status(500).json({
        error: 'Erreur création edge',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — PUT /api/workflows/:id/v2/edges/:edgeId
   *
   * Mise à jour transactionnelle d'une arête (mêmes règles de validation → 422).
   */
  static async updateEdge(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id: workflowId, edgeId } = req.params;
      const user = req.user;

      const parseResult = UpdateEdgeBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const body = parseResult.data;

      if (!mongoose.Types.ObjectId.isValid(edgeId)) {
        res.status(400).json({ error: "Format d'edge ID invalide", code: 'INVALID_ID_FORMAT' });
        return;
      }

      const edge = await withGraphTransaction(async (session) => {
        const findQuery = WorkflowEdge.findOne({ _id: edgeId, workflowId, userId: user.id });
        const existing = session ? await findQuery.session(session) : await findQuery;
        if (!existing) {
          return null;
        }

        const merged = {
          sourceNodeId: (body.source ?? existing.sourceNodeId?.toString() ?? existing.sourceInstanceId?.toString() ?? '') as string,
          targetNodeId: (body.target ?? existing.targetNodeId?.toString() ?? existing.targetInstanceId?.toString() ?? '') as string,
        };

        await assertEdgeReferencesExistingNodes(workflowId, { edgeId, ...merged }, session);

        if (body.source !== undefined) existing.sourceNodeId = new mongoose.Types.ObjectId(body.source);
        if (body.target !== undefined) existing.targetNodeId = new mongoose.Types.ObjectId(body.target);
        if (body.sourceHandle !== undefined) existing.sourceHandle = body.sourceHandle;
        if (body.targetHandle !== undefined) existing.targetHandle = body.targetHandle;
        if (body.type !== undefined) existing.edgeType = body.type;
        if (body.animated !== undefined) existing.animated = body.animated;
        if (body.label !== undefined) existing.label = body.label;
        // US-J10-16 : mise à jour du prédicat d'arête conditionnelle.
        if (body.condition !== undefined) existing.condition = body.condition as Record<string, unknown>;

        const saveOptions = session ? { session } : {};
        await existing.save(saveOptions);
        return existing;
      });

      if (!edge) {
        res.status(404).json({ error: 'Edge introuvable' });
        return;
      }

      res.json({ success: true, edge: toReactFlowEdge(edge) });
    } catch (error) {
      if (error instanceof GraphValidationError) {
        res.status(422).json({
          error: 'Edge invalide',
          code: 'INVALID_GRAPH_EDGE',
          issues: error.issues,
        });
        return;
      }
      logger.error('[WorkflowController] updateEdge error:', error);
      res.status(500).json({
        error: 'Erreur mise à jour edge',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — DELETE /api/workflows/:id/v2/edges/:edgeId
   *
   * Suppression transactionnelle d'une arête.
   */
  static async deleteEdge(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { id: workflowId, edgeId } = req.params;
      const user = req.user;

      if (!mongoose.Types.ObjectId.isValid(edgeId)) {
        res.status(400).json({ error: "Format d'edge ID invalide", code: 'INVALID_ID_FORMAT' });
        return;
      }

      const deleted = await withGraphTransaction(async (session) => {
        const deleteQuery = WorkflowEdge.findOneAndDelete({ _id: edgeId, workflowId, userId: user.id });
        return session ? await deleteQuery.session(session) : await deleteQuery;
      });

      if (!deleted) {
        res.status(404).json({ error: 'Edge introuvable' });
        return;
      }

      logger.debug(`[WorkflowController] Edge supprimée: ${edgeId} dans workflow ${workflowId}`);
      res.json({ success: true, deletedEdgeId: edgeId });
    } catch (error) {
      logger.error('[WorkflowController] deleteEdge error:', error);
      res.status(500).json({
        error: 'Erreur suppression edge',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * US-J10-15 — PUT /api/workflows/:id/draft
   *
   * Sauvegarde transactionnelle du brouillon : `draftRevision` sur le workflow
   * (+ par nœud si `nodes` fourni). La publication (release) reste US-J10-07 ;
   * le run interactif J10 réutilise ce `draftRevision` (contrat US-J10-01/14).
   */
  static async saveDraft(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const workflowId = req.params.id;
      const user = req.user;

      const parseResult = SaveDraftBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation error', details: parseResult.error.flatten() });
        return;
      }
      const body = parseResult.data;

      // US-J10-21 (C4) : contrôle de révision côté serveur — hash sha256 du
      // brouillon courant ; `expectedRevision` faux → 409 REVISION_CONFLICT
      // (deux onglets qui sauvegardent en même temps).
      const currentRevision = await computeDraftGraphRevision(workflowId);
      if (body.expectedRevision !== undefined && body.expectedRevision !== currentRevision) {
        res.status(409).json({
          error: 'Conflit de révision du brouillon — une autre sauvegarde a modifié le graphe entre-temps',
          code: 'REVISION_CONFLICT',
          currentRevision,
        });
        return;
      }

      const result = await withGraphTransaction(async (session) => {
        const workflowQuery = Workflow.findOne({ _id: workflowId, userId: user.id });
        const workflow = session ? await workflowQuery.session(session) : await workflowQuery;
        if (!workflow) {
          return { kind: 'not_found' as const };
        }

        // Validation AVANT toute écriture : un nœud inconnu → 422 sans aucun effet
        // partiel (sur replica set la transaction annule en plus ; sur standalone le
        // validate-first garantit le même résultat observable).
        const nodeDrafts = body.nodes ?? [];
        const resolvedNodes: { node: IWorkflowNodeV2; nodeId: string; draftRevision: string | null }[] = [];
        for (const nodeDraft of nodeDrafts) {
          // nodeId déjà validé 24-hex par le schéma zod : conversion en ObjectId (requête typée).
          const nodeObjectId = new mongoose.Types.ObjectId(nodeDraft.nodeId);
          const nodeQuery = WorkflowNodeV2.findOne({ _id: nodeObjectId, workflowId, ownerId: user.id });
          const node = session ? await nodeQuery.session(session) : await nodeQuery;
          if (!node) {
            throw new GraphValidationError([`node '${nodeDraft.nodeId}' does not exist in workflow '${workflowId}'`]);
          }
          resolvedNodes.push({
            node,
            nodeId: node._id.toString(),
            draftRevision: nodeDraft.draftRevision === undefined ? (node.draftRevision ?? null) : (nodeDraft.draftRevision ?? null),
          });
        }

        workflow.draftRevision = body.draftRevision;
        workflow.lastEditedBy = user.id;
        const workflowSave = session ? { session } : {};
        await workflow.save(workflowSave);

        for (const resolved of resolvedNodes) {
          if (body.nodes?.find((draft) => draft.nodeId === resolved.nodeId)?.draftRevision !== undefined) {
            const draftRevision = body.nodes?.find((draft) => draft.nodeId === resolved.nodeId)?.draftRevision;
            resolved.node.draftRevision = draftRevision ?? undefined;
            const nodeSave = session ? { session } : {};
            await resolved.node.save(nodeSave);
          }
        }

        return {
          kind: 'saved' as const,
          draftRevision: workflow.draftRevision ?? null,
          updatedNodes: resolvedNodes.map((resolved) => ({ nodeId: resolved.nodeId, draftRevision: resolved.draftRevision })),
        };
      });

      if (result.kind === 'not_found') {
        res.status(404).json({ error: 'Workflow introuvable' });
        return;
      }

      logger.debug(`[WorkflowController] Brouillon sauvegardé: ${body.draftRevision} sur workflow ${workflowId}`);
      res.json({ success: true, draftRevision: result.draftRevision, revision: currentRevision, nodes: result.updatedNodes });
    } catch (error) {
      if (error instanceof GraphValidationError) {
        res.status(422).json({
          error: 'Brouillon invalide',
          code: 'INVALID_DRAFT',
          issues: error.issues,
        });
        return;
      }
      logger.error('[WorkflowController] saveDraft error:', error);
      res.status(500).json({
        error: 'Erreur sauvegarde brouillon',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}

// ============================================
// EXPORT DES HANDLERS POUR ROUTES
// ============================================

export const createInstance = WorkflowController.createInstance;
export const reattachInstancePrototype = WorkflowController.reattachInstancePrototype;
export const deleteNode = WorkflowController.deleteNode;
export const getWorkflowGraph = WorkflowController.getWorkflowGraph;
export const updateNode = WorkflowController.updateNode;
export const createNode = WorkflowController.createNode;
export const replaceNode = WorkflowController.replaceNode;
export const createEdge = WorkflowController.createEdge;
export const updateEdge = WorkflowController.updateEdge;
export const deleteEdge = WorkflowController.deleteEdge;
export const saveDraft = WorkflowController.saveDraft;
