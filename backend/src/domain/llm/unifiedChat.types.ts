import { z } from 'zod';

/**
 * Contrat domaine de la requête unifiée du proxy LLM (J8-SEC / US-SEC-00).
 *
 * Domaine pur : schémas Zod + types dérivés uniquement, zéro dépendance
 * Express/Mongoose, aucune logique métier.
 *
 * RÈGLE ZERO-SECRET : aucun champ de secret n'existe ici. Le champ `apiKey`
 * est INTERDIT dans `UnifiedChatRequest` — la clé fournisseur n'y entre
 * jamais (elle n'est injectée que dans l'appel `adapter.streamChat(req, apiKey)`
 * côté serveur, US-SEC-02/03). Toute clé inconnue est ignorée au parse, et
 * `hasForbiddenSecretKey` permet de détecter (et rejeter côté route) toute
 * tentative d'injecter un secret dans le corps brut.
 */

const FORBIDDEN_SECRET_KEY_PATTERN = /(api[_-]?key|secret|token|password|authorization|credential)/i;

export const UNIFIED_CHAT_FORBIDDEN_KEY_HINT = 'apiKey et toute clé de secret sont interdites dans UnifiedChatRequest';

/**
 * Détecte une clé de secret dans un objet brut (avant parse Zod).
 * Contrat de garde-fou : à appeler sur le body HTTP par la route (US-SEC-02/03).
 */
export function hasForbiddenSecretKey(input: unknown): boolean {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return false;
  }
  return Object.keys(input as Record<string, unknown>).some((key) => FORBIDDEN_SECRET_KEY_PATTERN.test(key));
}

export const UnifiedRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);
export type UnifiedRole = z.infer<typeof UnifiedRoleSchema>;

export const UnifiedToolCallSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});
export type UnifiedToolCall = z.infer<typeof UnifiedToolCallSchema>;

export const UnifiedChatMessageSchema = z.object({
  role: UnifiedRoleSchema,
  content: z.string().default(''),
  toolCalls: z.array(UnifiedToolCallSchema).optional(),
  toolCallId: z.string().optional(),
  name: z.string().optional(),
});
export type UnifiedChatMessage = z.infer<typeof UnifiedChatMessageSchema>;

export const UnifiedToolSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  inputSchema: z.record(z.string(), z.unknown()),
});
export type UnifiedTool = z.infer<typeof UnifiedToolSchema>;

export const UnifiedOutputConfigSchema = z
  .object({
    format: z.enum(['text', 'json', 'xml', 'yaml', 'markdown', 'html', 'code']).optional(),
    jsonSchema: z.record(z.string(), z.unknown()).optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().optional(),
    stopSequences: z.array(z.string()).optional(),
  })
  .partial()
  .optional();
export type UnifiedOutputConfig = z.infer<typeof UnifiedOutputConfigSchema>;

export const UnifiedChatRequestSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  messages: z.array(UnifiedChatMessageSchema).min(1),
  tools: z.array(UnifiedToolSchema).optional(),
  systemPrompt: z.string().optional(),
  outputConfig: UnifiedOutputConfigSchema,
  stream: z.boolean().default(true),
  requestId: z.string().uuid().optional(),
  runId: z.string().optional(),
  workspaceId: z.string().optional(),
  agentInstanceId: z.string().optional(),
});
export type UnifiedChatRequest = z.infer<typeof UnifiedChatRequestSchema>;
