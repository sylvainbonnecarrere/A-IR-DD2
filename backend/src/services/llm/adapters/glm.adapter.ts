/**
 * @file glm.adapter.ts
 * @description Adapter GLM (Zhipu AI) du proxy LLM unifié — endpoint NATIF Zhipu
 * `POST https://api.zhipu.ai/api/paas/v4/chat/completions` (transport OpenAI-compatible
 * mais paramétré natif, J9-LLM / US-J9-07 : on ne force PAS GLM dans le générique
 * quand le natif est requis).
 *
 * Spécificité native Zhipu : le raisonnement des modèles GLM-4.x n'est PAS un
 * `reasoning_effort` mais un champ `thinking: { type: 'enabled' | 'disabled' }`
 * (US-J9-07) — `grokBuildBody`-like : `reasoningEffort` du contrat mappé dessus
 * ('none' -> 'disabled', low/medium/high -> 'enabled') pour les modèles `glm-4*` ;
 * sans `reasoningEffort` aucun champ émis (défaut inchangé).
 *
 * RÉGLE ZERO-SECRET : la clé ne vit que dans la portée de
 * `streamChat(req, apiKey, signal)` / `validateKey(apiKey)` — jamais stockée/loggée.
 */
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  createOpenAICompatibleAdapter,
  defaultBuildBody,
  type OpenAICompatibleAdapter,
  type OpenAICompatibleMessage,
} from './openaiCompatible.adapter';

export const GLM_PROVIDER_ID = 'glm';
export const GLM_BASE_URL = 'https://api.zhipu.ai/api/paas/v4';

/** Lift : body Zhipu natif — `thinking.type` pour les modèles GLM-4.x (raisonnement natif). */
export function glmBuildBody(req: UnifiedChatRequest, messages: OpenAICompatibleMessage[]): Record<string, unknown> {
  const body = defaultBuildBody(req, messages, 'response_format');
  // Modèles reasoning GLM-4.x (`glm-4.6`, …) — pas `glm-4-plus` (non-reasoning).
  if (req.model.startsWith('glm-4.') && req.outputConfig?.reasoningEffort !== undefined) {
    body.thinking = { type: req.outputConfig.reasoningEffort === 'none' ? 'disabled' : 'enabled' };
  }
  return body;
}

export function createGlmProviderAdapter(): OpenAICompatibleAdapter {
  return createOpenAICompatibleAdapter({
    provider: GLM_PROVIDER_ID,
    label: 'GLM (Zhipu)',
    baseURL: GLM_BASE_URL,
    capabilities: ['chat', 'stream', 'tools', 'reasoning'],
    buildBody: glmBuildBody,
  });
}
