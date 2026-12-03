import { logger } from '../services/logger';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { LLMConfig } from '../models/LLMConfig.model';
import { requireAuth } from '../middleware/auth.middleware';
import { validateRequest } from '../middleware/validation.middleware';
import { credentialsEndpointRemovedPayload } from '../domain/llm/llmProxyErrors';
import { normalizeCredentialProvider } from '../utils/providerUtils';
import type { IUser } from '../models/User.model';

const router = Router();

/**
 * J8-SEC / US-SEC-02 (zero-secret browser) : les endpoints `get-api-key*`
 * qui renvoyaient les clés API déchiffrées au navigateur sont SUPPRIMÉS.
 * Ils répondent désormais 410 avec un code stable + migration (contrat
 * US-SEC-00 `llmProxyErrors.ts`). Aucun secret n'est jamais renvoyé.
 * Remplacement : GET /api/llm/credentials/status (maskedHint) + le futur
 * POST /api/llm/completions (proxy SSE, US-SEC-03).
 */
const credentialsEndpointRemoved = (_req: Request, res: Response) => {
  res.status(410).json(credentialsEndpointRemovedPayload());
};

router.post('/get-api-key', credentialsEndpointRemoved);
router.post('/get-all-api-keys', credentialsEndpointRemoved);

/**
 * Schema validation pour requête provider
 */
const getApiKeySchema = z.object({
  provider: z.string(),
});

/**
 * POST /api/llm/validate-provider
 * Valide qu'un provider est configuré et actif (sans retourner l'API key)
 *
 * USAGE: Vérification avant génération LLM
 *
 * Body:
 * {
 *   provider: string
 * }
 *
 * Response:
 * {
 *   valid: boolean,
 *   provider: string,
 *   enabled: boolean,
 *   hasApiKey: boolean,
 *   capabilities: object
 * }
 */
router.post('/validate-provider', requireAuth, validateRequest(getApiKeySchema), async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const { provider } = req.body;

    // QA 2026-12-03 : le front peut envoyer l'id proxy en minuscules ('anthropic') ou le
    // nom d'affichage ('Anthropic') — normaliser avant la recherche (sinon « non configuré »).
    const normalized = normalizeCredentialProvider(provider) ?? provider;
    const config = await LLMConfig.findOne({ userId: user.id, provider: normalized });

    if (!config) {
      return res.json({
        valid: false,
        provider: normalized,
        enabled: false,
        hasApiKey: false,
        capabilities: {},
        error: 'Provider non configuré',
      });
    }

    // QA 2026-12-03 : source de vérité = le vault (apiKeyEncrypted via hasApiKey()), pas un
    // champ legacy. Post-J8 la clé vit dans le vault ; enabled && hasApiKey() = activé.
    res.json({
      valid: config.enabled && config.hasApiKey(),
      provider: config.provider,
      enabled: config.enabled,
      hasApiKey: config.hasApiKey(),
      capabilities: config.capabilities,
    });
  } catch (error) {
    logger.error('[LLMProxy] POST /validate-provider error:', error);
    res.status(500).json({
      error: 'Erreur validation provider',
    });
  }
});

export default router;
