import mongoose from 'mongoose';

import { WorkflowRunEvent } from '../../models/WorkflowRunEvent.model';
import type { IWorkflowRunEvent } from '../../models/WorkflowRunEvent.model';

/**
 * Requête Mongo CodeQL-safe pour les events d'un run.
 *
 * Pattern obligatoire pour toute valeur user-controlled dans une correlation
 * d'events (CodeQL : "Database query built from user-controlled sources") :
 * - la requête Mongo ne porte QUE des clés sûres (`runId` + `type`) ;
 * - la valeur user est comparée en JS via le predicate, jamais injectée
 *   dans l'objet de requête.
 *
 * @example
 * // ❌ Alerte CodeQL
 * await WorkflowRunEvent.find({ runId, type: 'run:waiting_human', stepId: input.stepId });
 * // ✅ Pattern safe
 * const events = await findRunEventsByCorrelation(runId, 'run:waiting_human', (e) => e.stepId === input.stepId);
 */
export async function findRunEventsByCorrelation(
  runId: string,
  type: IWorkflowRunEvent['type'],
  predicate: (event: IWorkflowRunEvent) => boolean,
): Promise<IWorkflowRunEvent[]> {
  const candidates = await WorkflowRunEvent.find({
    runId: new mongoose.Types.ObjectId(runId),
    type,
  })
    .sort({ seq: -1 })
    .lean();
  return candidates.filter(predicate);
}

/**
 * Vérifie qu’aucune décision `run:human_input` n’existe déjà pour une
 * correlation donnée (stepId ou toolCallId). Utilisé par G2-03 pour le 409
 * `STEP_NOT_WAITING_HUMAN` — même pattern CodeQL-safe.
 */
export async function findHumanInputByCorrelation(
  runId: string,
  correlation: { stepId?: string; toolCallId?: string },
): Promise<IWorkflowRunEvent | undefined> {
  const candidates = await findRunEventsByCorrelation(runId, 'run:human_input', (event) => {
    if (correlation.stepId !== undefined && event.stepId === correlation.stepId) return true;
    if (correlation.toolCallId !== undefined) {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (payload.toolCallId === correlation.toolCallId) return true;
    }
    return false;
  });
  return candidates[0];
}
