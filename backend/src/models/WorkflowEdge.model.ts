import mongoose, { Document, Schema } from 'mongoose';

export interface IWorkflowEdge extends Document {
  workflowId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  // US-J10-15 : arête canonique V2 = référence aux nœuds du graphe (WorkflowNodeV2).
  sourceNodeId?: mongoose.Types.ObjectId;
  targetNodeId?: mongoose.Types.ObjectId;
  // Champs legacy (migration 008) : conservés en lecture seule, plus requis depuis
  // que les nouvelles arêtes V2 référencent des nœuds et non des instances.
  sourceInstanceId?: mongoose.Types.ObjectId;
  targetInstanceId?: mongoose.Types.ObjectId;
  sourceHandle?: string;
  targetHandle?: string;
  edgeType: 'default' | 'step' | 'smoothstep' | 'straight';
  animated: boolean;
  label?: string;
  // US-J10-16 : prédicat d'arête conditionnelle (évalué sur l'output du nœud
  // source à l'exécution) — optionnel, validé par `ReleaseEdgeConditionSchema`.
  condition?: Record<string, unknown>;
  // US-EZIM-G1-01 : clé d'idempotence client (uuid) — optionnelle, sans défaut ;
  // non incluse dans `computeDraftGraphRevision` (hash de révision stable).
  clientEdgeId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WorkflowEdgeSchema = new Schema<IWorkflowEdge>(
  {
    workflowId: {
      type: Schema.Types.ObjectId,
      ref: 'Workflow',
      required: true,
      // Removed: index: true (conflicts with composite indexes below)
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      // Removed: index: true (if not needed for direct queries)
    },
    // US-J10-15 : arêtes V2 canoniques (référencent les nœuds du graphe).
    sourceNodeId: {
      type: Schema.Types.ObjectId,
      ref: 'WorkflowNodeV2',
    },
    targetNodeId: {
      type: Schema.Types.ObjectId,
      ref: 'WorkflowNodeV2',
    },
    // Legacy (migration 008) — optionnels depuis US-J10-15.
    sourceInstanceId: {
      type: Schema.Types.ObjectId,
      ref: 'AgentInstance',
    },
    targetInstanceId: {
      type: Schema.Types.ObjectId,
      ref: 'AgentInstance',
    },
    sourceHandle: String,
    targetHandle: String,
    edgeType: {
      type: String,
      enum: ['default', 'step', 'smoothstep', 'straight'],
      default: 'default',
    },
    animated: {
      type: Boolean,
      default: false,
    },
    label: String,
    // US-J10-16 : arête conditionnelle (optionnel, sans défaut).
    condition: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    // US-EZIM-G1-01 : idempotence client (optionnel, sans défaut).
    clientEdgeId: {
      type: String,
      default: undefined,
    },
  },
  {
    timestamps: true,
    collection: 'workflow_edges',
  },
);

// Index pour queries optimisées
WorkflowEdgeSchema.index({ workflowId: 1 });
WorkflowEdgeSchema.index({ sourceInstanceId: 1 });
WorkflowEdgeSchema.index({ targetInstanceId: 1 });
// US-J10-15 : index des arêtes V2 par nœud + unicité (workflow, source, cible, handles)
// pour rendre la création idempotente (les arêtes legacy sans nœuds sont exclues).
WorkflowEdgeSchema.index({ workflowId: 1, sourceNodeId: 1 });
WorkflowEdgeSchema.index({ workflowId: 1, targetNodeId: 1 });
// US-EZIM-G1-01 : lookup idempotence par clé client (non unique : une clé peut être
// rejouée après suppression de l'arête).
WorkflowEdgeSchema.index({ workflowId: 1, clientEdgeId: 1 });
WorkflowEdgeSchema.index(
  { workflowId: 1, sourceNodeId: 1, targetNodeId: 1, sourceHandle: 1, targetHandle: 1 },
  {
    unique: true,
    partialFilterExpression: { sourceNodeId: { $type: 'objectId' }, targetNodeId: { $type: 'objectId' } },
  },
);

export const WorkflowEdge = mongoose.model<IWorkflowEdge>('WorkflowEdge', WorkflowEdgeSchema);
