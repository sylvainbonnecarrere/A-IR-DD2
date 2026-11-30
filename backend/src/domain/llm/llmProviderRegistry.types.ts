import { z } from 'zod';

import type { UnifiedChatRequest } from './unifiedChat.types';
import type { UnifiedStreamChunk } from './unifiedStream.types';

/**
 * Contrat du registre d'adapters providers + de l'adapter (J8-SEC / US-SEC-00).
 *
 * OCP/LSP : ajouter un provider = une nouvelle classe implémentant
 * `ILLMProviderAdapter`, zéro modification du proxy. DIP : la route ne connaît
 * que le proxy, le proxy ne connaît que le registre.
 *
 * RÈGLE ZERO-SECRET : la clé n'est passée qu'à l'appel
 * `streamChat(req, apiKey, signal)` pour la durée de la requête ;
 * elle n'est JAMAIS stockée dans l'adapter.
 */

export const KNOWN_PROVIDER_CAPABILITIES = ['chat', 'stream', 'tools', 'vision', 'web_search', 'web_fetch', 'json_schema'] as const;

export const ProviderCapabilitiesSchema = z.array(z.string().min(1));
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const ValidateKeyResultSchema = z.object({
  valid: z.boolean(),
  capabilities: ProviderCapabilitiesSchema.optional(),
});
export type ValidateKeyResult = z.infer<typeof ValidateKeyResultSchema>;

export interface ILLMProviderAdapter {
  readonly provider: string;
  readonly capabilities: string[];
  streamChat(req: UnifiedChatRequest, apiKey: string, signal: AbortSignal): AsyncIterable<UnifiedStreamChunk>;
  validateKey(apiKey: string): Promise<ValidateKeyResult>;
}

export interface LLMProviderRegistry {
  /** OCP : résout un provider par son id logique (`anthropic`, `openai`, …). */
  get(provider: string): ILLMProviderAdapter | undefined;
}
