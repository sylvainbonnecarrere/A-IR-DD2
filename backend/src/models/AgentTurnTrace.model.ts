import mongoose, { Document, Schema } from 'mongoose';
import type { AgentTurnEffect, AgentTurnEventType, AgentTurnMachine, AgentTurnState } from '../domain/agentTurn/agentTurnStateMachine';

/**
 * Modèle Mongoose `AgentTurnTrace` (US-J10-03, Phase 2) — persistance du journal
 * de contrôle rejouable `AgentTurnTraceEntry` (US-J10-02, `seq` monotone).
 *
 * - index unique `(runId, seq)` : append-only, `seq` strictement croissant ;
 * - chaque entrée persiste les `effectIdempotencyKey` (`runId#seq#effectKey`,
 *   US-J10-14 `runEffectIdempotencyKey`) des effets EXÉCUTÉS à cette transition :
 *   insight-02 §4 — on ne persiste jamais un effet non exécuté, et tout effet
 *   persisté porte sa clé d'idempotence (replay sans ré-exécution, ARC-1 #13) ;
 * - `machineSnapshot` = checkpoint de la machine à cette entrée (persistance
 *   seule, hors contrat) : permet au worker de reprendre un run interrompu par
 *   replay de la trace.
 */

export interface IAgentTurnTrace extends Document {
  traceId: string;
  runId: mongoose.Types.ObjectId;
  seq: number;
  event: AgentTurnEventType;
  from: AgentTurnState;
  to: AgentTurnState;
  effects: AgentTurnEffect[];
  effectIdempotencyKeys: string[];
  machineSnapshot: AgentTurnMachine;
  // US-J10-16 : nœud du graphe auquel appartient cette entrée (run multi-nœuds).
  nodeId?: string;
  // US-J10-21 (C3) : statut de l'effet journalisé — 'intended' (intention
  // persistée AVANT exécution) puis 'done' (résultat persisté après exécution).
  effectStatus?: 'intended' | 'done';
  // US-J10-21 (C3) : résultats persistés des effets (événement produit par
  // effet) — à la reprise, re-délivrés SANS ré-exécution (plus de fabrication).
  effectResults?: { effectKey: string; event: unknown }[];
  occurredAt: Date;
}

const AgentTurnTraceMongooseSchema = new Schema<IAgentTurnTrace>(
  {
    traceId: { type: String, required: true, trim: true, unique: true },
    runId: { type: Schema.Types.ObjectId, ref: 'WorkflowRun', required: true },
    seq: { type: Number, required: true, min: 1 },
    event: { type: String, required: true, trim: true },
    from: { type: String, required: true, trim: true },
    to: { type: String, required: true, trim: true },
    effects: { type: Schema.Types.Mixed, default: [] },
    effectIdempotencyKeys: { type: [String], default: [] },
    machineSnapshot: { type: Schema.Types.Mixed, required: true },
    nodeId: { type: String, trim: true, maxlength: 160, default: undefined },
    effectStatus: { type: String, enum: ['intended', 'done'], default: undefined },
    effectResults: { type: Schema.Types.Mixed, default: undefined },
    occurredAt: { type: Date, required: true },
  },
  {
    timestamps: false,
    collection: 'agent_turn_traces',
  },
);

AgentTurnTraceMongooseSchema.index({ runId: 1, seq: 1 }, { unique: true, name: 'uq_agent_turn_traces_run_seq' });
AgentTurnTraceMongooseSchema.index({ runId: 1, occurredAt: -1 }, { name: 'idx_agent_turn_traces_run_occurred' });

export const AgentTurnTrace = mongoose.model<IAgentTurnTrace>('AgentTurnTrace', AgentTurnTraceMongooseSchema);
