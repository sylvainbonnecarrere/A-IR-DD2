import { logger } from '../services/logger';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { LLMConfig } from '../models/LLMConfig.model';
// NOTE J4.4: UserSettings import REMOVED - llmConfigs field no longer exists
import { requireAuth } from '../middleware/auth.middleware';
import { llmConfigsMutationRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validation.middleware';
import { isLocalProvider } from '../utils/providerUtils';
import type { IUser } from '../models/User.model';
import { isDuplicateKeyError } from '../utils/errorGuards';

const router = Router();

/**
 * Schema validation pour upsert config LLM
 * Supports both cloud providers (apiKey) and local providers (localEndpoint)
 */
const upsertConfigSchema = z.object({
  provider: z.enum([
    'Gemini',
    'OpenAI',
    'Mistral',
    'Anthropic',
    'Grok',
    'Perplexity',
    'Qwen',
    'Kimi K2',
    'DeepSeek',
    'GLM', // US-J9-07 : 10e provider (Zhipu) — parité avec providerUtils.CLOUD_PROVIDER_NAMES
    'Amazon Bedrock', // US-J9-20 : 11e provider (AWS SigV4 via proxy uniquement)
    'LLM local (on premise)',
    'Arc-LLM',
  ]),
  enabled: z.boolean(),
  apiKey: z.string().optional(), // For cloud providers
  localEndpoint: z.string().optional(), // For local providers (e.g., http://localhost:3928)
  // US-J9-11 : champ accepté pour rétrocompat (vieux clients) mais IGNORÉ à
  // l'exécution — les capabilities dépendent du modèle (prototype/agent), plus du
  // provider. Aucune écriture du champ en base depuis cette route.
  capabilities: z.record(z.string(), z.boolean()).optional().default({}),
});

/**
 * GET /api/llm-configs
 * Liste configs LLM utilisateur (API keys JAMAIS retournées)
 *
 * Query params:
 * - enabled: true/false (optionnel) - filtrer par statut
 *
 * Response:
 * [
 *   {
 *     id: string,
 *     provider: string,
 *     enabled: boolean,
 *     capabilities: object,
 *     hasApiKey: boolean,
 *     updatedAt: Date
 *   }
 * ]
 */
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const { enabled } = req.query;

    // Build query
    const query: Record<string, unknown> = { userId: user.id };
    if (enabled !== undefined) {
      query.enabled = enabled === 'true';
    }

    const configs = await LLMConfig.find(query).sort({ provider: 1 });

    // SÉCURITÉ CRITIQUE: Ne JAMAIS retourner les API keys
    // ⭐ Return actual localEndpoint (it's a public URL, not sensitive)
    const safeConfigs = configs.map((c) => {
      // Helper: Mask apiKey only — US-SEC-10 : masquage depuis l'indice stocké
      // à l'écriture (vault), AUCUN déchiffrement ici (le vault reste le seul
      // déchiffreur). Repli constant pour les docs legacy sans indice.
      const maskedApiKey = c.apiKeyMaskedHint ?? (c.apiKeyEncrypted ? '•'.repeat(20) : '');

      return {
        id: c._id.toString(),
        provider: c.provider,
        enabled: c.enabled,
        apiKey: maskedApiKey,
        localEndpoint: c.localEndpoint || '', // ⭐ Return actual endpoint (NOT masked)
        capabilities: c.capabilities,
        hasApiKey: !!c.apiKeyEncrypted,
        hasLocalEndpoint: !!c.localEndpoint,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    });

    res.json(safeConfigs);
  } catch (error) {
    logger.error('[LLMConfig] GET error:', error);
    res.status(500).json({ error: 'Erreur récupération configs LLM' });
  }
});

/**
 * GET /api/llm-configs/:provider
 * Config LLM spécifique par provider (API key JAMAIS retournée)
 *
 * Response:
 * {
 *   id: string,
 *   provider: string,
 *   enabled: boolean,
 *   capabilities: object,
 *   hasApiKey: boolean,
 *   updatedAt: Date
 * }
 */
router.get('/:provider', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const { provider } = req.params;

    const config = await LLMConfig.findOne({ userId: user.id, provider });

    if (!config) {
      return res.status(404).json({ error: 'Config LLM introuvable' });
    }

    // SÉCURITÉ: Ne JAMAIS retourner l'API key
    // ⭐ Mask apiKey but return actual localEndpoint (it's a public URL, not sensitive)
    // US-SEC-10 : indice masqué stocké à l'écriture, jamais de déchiffrement.
    const maskedApiKey = config.apiKeyMaskedHint ?? (config.apiKeyEncrypted ? '•'.repeat(20) : '');

    res.json({
      id: config._id.toString(),
      provider: config.provider,
      enabled: config.enabled,
      apiKey: maskedApiKey,
      localEndpoint: config.localEndpoint || '', // ⭐ Return actual endpoint (NOT masked)
      capabilities: config.capabilities,
      hasApiKey: !!config.apiKeyEncrypted,
      hasLocalEndpoint: !!config.localEndpoint,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    });
  } catch (error) {
    logger.error('[LLMConfig] GET :provider error:', error);
    res.status(500).json({ error: 'Erreur récupération config LLM' });
  }
});

/**
 * POST /api/llm-configs
 * Créer ou mettre à jour config LLM (upsert)
 *
 * Body:
 * {
 *   provider: string,
 *   enabled: boolean,
 *   capabilities: object,
 *   localEndpoint: string (providers locaux)
 * }
 *
 * L1-3a : `apiKey` est REFUSÉ (422 API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT) —
 * chemin canonique = POST /api/llm/credentials (vault write-only).
 *
 * Response:
 * {
 *   id: string,
 *   provider: string,
 *   enabled: boolean,
 *   capabilities: object,
 *   hasApiKey: true,
 *   updatedAt: Date
 * }
 */
/**
 * Lot R1 (point 5-bis) : `apiKey` présent mais NON-string → 422 dédié
 * `API_KEY_INVALID_TYPE`, AVANT toute écriture et avant le 400 zod générique
 * (le schéma zod reste `z.string().optional()` — contrat/hash de schéma stable).
 */
const rejectNonStringApiKey = (req: Request, res: Response, next: NextFunction) => {
  const apiKey: unknown = req.body?.apiKey;
  if (apiKey !== undefined && typeof apiKey !== 'string') {
    return res.status(422).json({
      error: 'apiKey doit être une chaîne de caractères',
      code: 'API_KEY_INVALID_TYPE',
    });
  }
  next();
};

// Lot R1 : limiteur de mutation (CodeQL missing-rate-limiting new-in-PR)
router.post(
  '/',
  requireAuth,
  llmConfigsMutationRateLimiter,
  rejectNonStringApiKey,
  validateRequest(upsertConfigSchema),
  async (req: Request, res: Response) => {
    try {
      const user = req.user as IUser;
      const userId = user.id || user._id;
      // US-J9-11 : `capabilities` est volontairement non destructuré/utilisé — le champ
      // reste accepté par le schéma (rétrocompat) mais n'est plus écrit en base.
      const { provider, apiKey, localEndpoint, enabled } = req.body;

      // L1-3a (chantier sécurité 2026-12-31) : `apiKey` est REFUSÉ sur cette route,
      // clé réelle OU valeur masquée — chemin canonique = POST /api/llm/credentials
      // (vault write-only, CredentialVaultService = seul déchiffreur). Le front J8
      // poste déjà SANS apiKey (write-only via /credentials) : aucun impact client.
      if (apiKey !== undefined) {
        return res.status(422).json({
          error: 'apiKey refusé sur /api/llm-configs — utiliser POST /api/llm/credentials (vault write-only)',
          code: 'API_KEY_REFUSED_USE_CREDENTIALS_ENDPOINT',
        });
      }

      // Check for masked values (user didn't change the field)
      // US-SEC-10 : '•' (repli legacy) ou '…' (maskedHint) = valeur masquée, jamais une clé
      const isMaskedKey = apiKey && (apiKey.includes('•') || apiKey.includes('…'));
      const isMaskedEndpoint = localEndpoint && localEndpoint.includes('•');
      const isLocal = isLocalProvider(provider);

      // Upsert: find existing config
      // `provider` est validé par l'enum Zod de upsertConfigSchema via validateRequest avant
      // cette route, puis re-parsé ci-dessous — c'est un littéral sûr, jamais un objet de requête.
      // Suppressions CodeQL (ids empilés : l'alerte porte sur l'objet requête, pas la chaîne SQL) :
      // codeql[js/sql-injection]: provider = enum zod validé
      // codeql[js/mongoose-query-injection]: provider = enum zod validé
      // codeql[js/query-built-from-user-input]: provider = enum zod validé
      // codeql[js/mongoose-tainted-query]: provider = enum zod validé
      const safeProvider = upsertConfigSchema.shape.provider.parse(provider);
      let config = await LLMConfig.findOne({ userId, provider: safeProvider });

      if (config) {
        // CASE: Update existing config
        config.enabled = enabled;
        // US-J9-11 : `capabilities` laissé tel quel en base (non lu, non écrasé)

        if (isLocal) {
          // QA 2026-12-03 : un champ ABSENT (undefined) ne doit JAMAIS écraser la valeur
          // stockée — le front J8 envoie la clé write-only via /api/llm/credentials et
          // poste ici SANS apiKey : un setLocalEndpoint('') / setApiKey('') effaçait la
          // credential vault (hasApiKey repassait à false, provider « non activé »).
          if (localEndpoint !== undefined && !isMaskedEndpoint) {
            config.setLocalEndpoint(localEndpoint || '');
            logger.debug(`[LLMConfig] Updated local endpoint for user ${userId}, provider ${provider}`);
          }
        } else {
          if (apiKey !== undefined && !isMaskedKey) {
            config.setApiKey(apiKey);
            logger.debug(`[LLMConfig] Updated API key for user ${userId}, provider ${provider}`);
          }
        }

        await config.save();
      } else {
        // Create new config - masked values not allowed
        if ((isLocal && isMaskedEndpoint) || (!isLocal && isMaskedKey)) {
          return res.status(400).json({ error: 'Cannot create config with masked/empty value' });
        }

        config = new LLMConfig({
          userId,
          provider,
          enabled,
          // US-J9-11 : pas de `capabilities` depuis le body (default {} du schéma)
        });

        if (isLocal) {
          config.setLocalEndpoint(localEndpoint || '');
        } else {
          config.setApiKey(apiKey || '');
        }
        await config.save();
        logger.debug(`[LLMConfig] Created ${isLocal ? 'local' : 'cloud'} config for user ${userId}, provider ${provider}`);
      }

      // Build response (mask API key but NOT endpoint - it's public)
      // US-SEC-10 : indice masqué stocké à l'écriture, jamais de déchiffrement.
      const maskedApiKey = config.apiKeyMaskedHint ?? (config.apiKeyEncrypted ? '•'.repeat(20) : '');

      res.json({
        id: config._id.toString(),
        provider: config.provider,
        enabled: config.enabled,
        apiKey: maskedApiKey,
        localEndpoint: config.localEndpoint || '',
        capabilities: config.capabilities,
        hasApiKey: config.hasApiKey(),
        hasLocalEndpoint: config.hasLocalEndpoint(),
        isLocalProvider: isLocal,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
      });
    } catch (error) {
      logger.error('[LLMConfig] POST error:', error);

      // Unique constraint error
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({ error: 'Config already exists for this provider' });
      }

      res.status(500).json({ error: 'Error saving LLM config' });
    }
  },
);

/**
 * DELETE /api/llm-configs/:provider
 * Supprimer config LLM par provider
 *
 * Response:
 * {
 *   message: string
 * }
 */
router.delete('/:provider', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const userId = user.id || user._id;
    const { provider } = req.params;

    const result = await LLMConfig.deleteOne({ userId, provider });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Config LLM introuvable' });
    }

    // NOTE J4.4: UserSettings.llmConfigs sync REMOVED
    // llm_configs collection is now the SINGLE source of truth

    logger.debug(`[LLMConfig] Deleted config for user ${userId}, provider ${provider}`);
    res.json({ message: 'Config LLM supprimée' });
  } catch (error) {
    logger.error('[LLMConfig] DELETE error:', error);
    res.status(500).json({ error: 'Erreur suppression config LLM' });
  }
});

export default router;
