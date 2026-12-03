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

/**
 * Source média d'un `contentPart` multimodal : base64 embarqué ou URL.
 * US-J9-03 (ajout rétrocompatible) : `contentParts` est additionnel à
 * `content: string` — un ancien payload sans `contentParts` reste valide.
 */
export const UnifiedMediaSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('base64'), mediaType: z.string().min(1), data: z.string().min(1) }),
  z.object({ type: z.literal('url'), mediaType: z.string().min(1), url: z.string().min(1) }),
]);
export type UnifiedMediaSource = z.infer<typeof UnifiedMediaSourceSchema>;

const contentPartMetadataSchema = z.record(z.string(), z.unknown()).optional();

export const UnifiedContentPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string(), metadata: contentPartMetadataSchema }),
  z.object({ type: z.literal('image'), source: UnifiedMediaSourceSchema, metadata: contentPartMetadataSchema }),
  z.object({ type: z.literal('pdf'), source: UnifiedMediaSourceSchema, metadata: contentPartMetadataSchema }),
  z.object({ type: z.literal('audio'), source: UnifiedMediaSourceSchema, metadata: contentPartMetadataSchema }),
]);
export type UnifiedContentPart = z.infer<typeof UnifiedContentPartSchema>;

/**
 * Bloc `thinking` signé du transcript (US-J9-03) : renvoyé tel quel avec les
 * `tool_use` en multi-tours (l'API provider exige la signature jointe).
 */
export const UnifiedThinkingBlockSchema = z.object({
  type: z.literal('thinking'),
  thinking: z.string(),
  signature: z.string().min(1),
});

/** Bloc `tool_result` explicite du transcript (US-J9-03). */
export const UnifiedToolResultBlockSchema = z.object({
  type: z.literal('tool_result'),
  toolUseId: z.string().min(1),
  content: z.union([z.string(), z.array(z.unknown())]).optional(),
  isError: z.boolean().optional(),
});

/** Bloc `server_tool_use` (outil exécuté côté provider, ex. web search serveur). */
export const UnifiedServerToolUseBlockSchema = z.object({
  type: z.literal('server_tool_use'),
  id: z.string().min(1),
  name: z.string().min(1),
  input: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Bloc `web_search_tool_result` (résultat d'outil serveur) : `encryptedContent`
 * est renvoyé TEL QUEL en multi-tours (exigé par la doc provider) — jamais
 * déchiffré, modifié ni loggué côté client/proxy.
 */
export const UnifiedWebSearchToolResultBlockSchema = z.object({
  type: z.literal('web_search_tool_result'),
  toolUseId: z.string().min(1),
  encryptedContent: z.string().min(1),
  content: z.array(z.unknown()).optional(),
});

export const UnifiedTranscriptBlockSchema = z.discriminatedUnion('type', [
  UnifiedThinkingBlockSchema,
  UnifiedToolResultBlockSchema,
  UnifiedServerToolUseBlockSchema,
  UnifiedWebSearchToolResultBlockSchema,
]);
export type UnifiedTranscriptBlock = z.infer<typeof UnifiedTranscriptBlockSchema>;

export const UnifiedChatMessageSchema = z.object({
  role: UnifiedRoleSchema,
  content: z.string().default(''),
  contentParts: z.array(UnifiedContentPartSchema).optional(),
  blocks: z.array(UnifiedTranscriptBlockSchema).optional(),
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
    // US-J9-04 (ajouts rétrocompatibles, optionnels) : champs legacy des anciens
    // workflows — la normalisation `normalizeRequest` s'appuie dessus (ex.
    // `temperature` retirée si `reasoningEffort` est réglé, règle du descripteur).
    reasoningEffort: z.enum(['none', 'low', 'medium', 'high']).optional(),
    thinkingBudgetTokens: z.number().int().positive().optional(),
    // US-J9-05 (ajout rétrocompatible, optionnel) : prompt caching explicite ;
    // défaut = false = comportement actuel (aucun cache_control émis).
    enablePromptCaching: z.boolean().optional(),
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
