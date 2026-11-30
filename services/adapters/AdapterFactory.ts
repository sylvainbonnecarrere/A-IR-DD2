/**
 * services/adapters/AdapterFactory.ts
 *
 * Single creation point for all LLM adapters.
 * Implements the Factory Pattern — callers never instantiate adapters directly.
 *
 * Anti-regression guarantee:
 *  - Only LMStudio (LLMProvider.LMStudio) returns a LocalLLMAdapter.
 *  - All other providers return null, indicating that the standard
 *    llmService.generateContentStream path should be used unchanged.
 *
 * How to add a new local provider:
 *  1. Add the provider to LOCAL_PROVIDERS below.
 *  2. Ensure its service follows the lmStudioService interface.
 *  3. Extend LocalLLMAdapter if the service has a different signature.
 */

import { LLMProvider } from '../../types';
import type { LLMConfig } from '../../types';
import { LocalLLMAdapter } from './LocalLLMAdapter';
import type { ILLMAdapter } from './ILLMAdapter';
import { validateLocalEndpoint } from '../../utils/localEndpointValidation';

/** Providers handled via text-based emulated function calling. */
const LOCAL_PROVIDERS: LLMProvider[] = [LLMProvider.LMStudio];

/**
 * Create an adapter for the given provider and configuration.
 *
 * Returns null for all native providers (OpenAI, Anthropic, Gemini, …) so
 * that the existing `llmService.generateContentStream` path is used.
 *
 * @param provider        Target LLM provider
 * @param llmConfigs      LLM configuration list from the agent/workflow store
 * @param model           Model id selected by the agent
 * @param endpointOverride Resolved endpoint from localLLMProfile (takes precedence).
 *                        Pass this from V2AgentNode `resolveLocalEndpoint()` so each
 *                        instance uses its own profile, not the generic LLMConfig.
 */
export function createAdapter(provider: LLMProvider, config: LLMConfig | null, model: string, authToken?: string): ILLMAdapter | null {
  if (!LOCAL_PROVIDERS.includes(provider)) {
    // Native function-calling provider — use existing streaming path.
    // J8-SEC / US-SEC-06 : un provider cloud ne passe JAMAIS en direct (même
    // sans clé — fuite de prompts) ; seuls les providers locaux (loopback)
    // empruntent l'adapter direct.
    return null;
  }

  const endpoint: string = config?.localEndpoint || config?.apiKey || 'http://localhost:1234';

  // US-SEC-06 : validation loopback STRICTE côté client avant tout appel direct
  // (http(s), hôte localhost/127.0.0.1/[::1], port explicite, aucun credential).
  const validation = validateLocalEndpoint(endpoint);
  if (!validation.valid) {
    throw new Error(
      `Endpoint local invalide — ${validation.reason ?? 'URL illisible'} ("${endpoint}"). ` +
        'Seuls http(s)://localhost|127.0.0.1|[::1]:<port> sont autorisés en direct navigateur, sans clé.',
    );
  }

  return new LocalLLMAdapter(provider, {
    endpoint,
    model,
    // US-SEC-06 : aucun credential transmis à un appel local (pas de clé, jamais)
    authToken,
  });
}
