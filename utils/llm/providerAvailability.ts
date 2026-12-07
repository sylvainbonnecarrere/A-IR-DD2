/**
 * US-J9-21 — disponibilité d'un provider pour un prototype / une instance
 * d'agent (fonction PURE, aucun I/O).
 *
 * Un provider est « indisponible » quand sa config `llm_configs` existe et est
 * désactivée (`enabled=false`), ou — pour un provider cloud — sans clé API
 * renseignée (`isLLMConfigured` : `hasApiKey` vault ou clé guest non masquée).
 * Les providers locaux ne passent jamais par le vault : seul `enabled` compte.
 *
 * Sans config connue (ex. mode invité sans `llmConfigs` hydratés), on ne
 * verrouille PAS : le comportement par défaut (compte neuf / guest) reste
 * inchangé. Ne JAMAIS substituer un autre provider à la place.
 */

import type { LLMConfig } from '../../types';
import { isLLMConfigured, isLocalProvider } from '../llmProviderUtils';

export const isAgentProviderUnavailable = (
  llmConfigs: LLMConfig[] | undefined | null,
  provider: string | undefined | null,
): boolean => {
  if (!provider) return false;
  const config = (llmConfigs ?? []).find((c) => c.provider === provider);
  if (!config) return false;
  if (!config.enabled) return true;
  if (isLocalProvider(provider)) return false;
  return !isLLMConfigured(config, provider);
};
