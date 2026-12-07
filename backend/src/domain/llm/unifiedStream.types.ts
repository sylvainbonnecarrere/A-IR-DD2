import { z } from 'zod';

import { UnifiedContentPartSchema } from './unifiedChat.types';
import { NormalizationAdjustmentSchema } from './normalization.contract';

/**
 * Contrat domaine du flux unifié du proxy LLM (J8-SEC / US-SEC-00).
 *
 * Union discriminée sur `type` (ISP : un seul flux SSE quel que soit le
 * provider) + contrat réseau SSE : un chunk JSON par frame `data:`,
 * `event:` = `chunk.type`, flux terminé par un chunk `done` (ou `error` puis
 * fermeture) ; abort client → chunk `{"type":"done","finishReason":"aborted"}`
 * envoyé si possible puis fermeture propre.
 */

export const UnifiedStreamChunkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('thinking'), text: z.string() }),
  z.object({ type: z.literal('thinking_signed'), text: z.string(), signature: z.string().min(1) }),
  z.object({ type: z.literal('content_part'), part: UnifiedContentPartSchema }),
  z.object({ type: z.literal('tool_call_start'), id: z.string(), name: z.string() }),
  z.object({ type: z.literal('tool_call_delta'), id: z.string(), argumentsDelta: z.string() }),
  z.object({ type: z.literal('tool_call_end'), id: z.string(), arguments: z.record(z.string(), z.unknown()) }),
  z.object({
    type: z.literal('usage'),
    provider: z.string(),
    model: z.string(),
    tokensIn: z.number().int().nonnegative(),
    tokensOut: z.number().int().nonnegative(),
  }),
  /**
   * US-J9-04 (ajout rétrocompatible) : ajustements de normalisation appliqués
   * par l'adapter AVANT l'appel HTTP sortant — émis en PREMIER chunk, jamais
   * silencieux. Contient uniquement des valeurs de configuration (jamais de
   * secret) pour être affiché à l'utilisateur (accepter/corriger).
   */
  z.object({
    type: z.literal('normalization_adjustments'),
    model: z.string().min(1),
    adjustments: z.array(NormalizationAdjustmentSchema),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string(), retryable: z.boolean().default(false) }),
  // US-J9-16 (ajout rétrocompatible) : `budget_exceeded` = arrêt hard du run au
  // dépassement du plafond tokens/coût de l'instance (décision Q3 = hard).
  z.object({ type: z.literal('done'), finishReason: z.enum(['stop', 'tool_calls', 'length', 'error', 'aborted', 'budget_exceeded']) }),
]);
export type UnifiedStreamChunk = z.infer<typeof UnifiedStreamChunkSchema>;

/**
 * US-J9-16 : code dédié du chunk `error` émis quand le proxy stoppe un run au
 * dépassement du plafond (`maxTokens` / `maxCostUsd`) de l'instance d'agent.
 * Le chunk `error` accepte déjà tout `code: string` — ce code est le contrat nommé.
 */
export const STREAM_ERROR_CODE_BUDGET_EXCEEDED = 'budget_exceeded' as const;

export const UnifiedStreamChunkTypeSchema = z.enum([
  'delta',
  'thinking',
  'thinking_signed',
  'content_part',
  'tool_call_start',
  'tool_call_delta',
  'tool_call_end',
  'usage',
  'normalization_adjustments',
  'error',
  'done',
]);
export type UnifiedStreamChunkType = z.infer<typeof UnifiedStreamChunkTypeSchema>;

// US-J9-16 (ajout rétrocompatible) : `budget_exceeded` = statut de run stoppé
// par le proxy au dépassement du plafond de l'instance (chunk `done` final).
export const UnifiedFinishReasonSchema = z.enum(['stop', 'tool_calls', 'length', 'error', 'aborted', 'budget_exceeded']);
export type UnifiedFinishReason = z.infer<typeof UnifiedFinishReasonSchema>;

/**
 * En-têtes HTTP du contrat SSE (désactive le buffering des proxies :
 * `X-Accel-Buffering: no`, `Cache-Control: no-cache`).
 */
export const SSE_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Accel-Buffering': 'no',
} as const;

/**
 * Sérialise un chunk en une frame SSE : `event: <type>\ndata: <json>\n\n`.
 * Le chunk est validé par le schéma avant sérialisation (contrat réseau).
 */
export function formatSseFrame(chunk: UnifiedStreamChunk): string {
  const parsed = UnifiedStreamChunkSchema.parse(chunk);
  return `event: ${parsed.type}\ndata: ${JSON.stringify(parsed)}\n\n`;
}
