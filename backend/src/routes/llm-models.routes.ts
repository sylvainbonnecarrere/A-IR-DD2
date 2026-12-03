/**
 * @file llm-models.routes.ts
 * @description Route catalogue de modèles hybride (J9-LLM / US-J9-02) :
 * `GET /api/llm/models` — requireAuth + scoping userId (le catalogue personnel
 * dépend des clés en vault) -> { models: ModelDescriptor[], aliases, generatedAt }.
 *
 * Zéro-secret : la découverte `/models` des providers se fait CÔTÉ SERVEUR via
 * `ModelCatalogService` + vault ; la réponse ne contient aucun secret (que des
 * descripteurs de capacités + alias d'ids).
 */
import { Router, Request, Response, type RequestHandler } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { llmProxyRateLimiter } from '../middleware/rateLimiter';
import { ModelCatalogResponseSchema } from '../domain/llm/modelCatalog.contract';
import { LlmProxyError } from '../domain/llm/llmProxyErrors';
import { ModelCatalogService, modelCatalogService } from '../services/llm/modelCatalog.service';
import { logger } from '../services/logger';
import { errorMessageOf } from '../utils/errorGuards';
import type { IUser } from '../models/User.model';

export interface LlmModelsRouterDeps {
  catalog: ModelCatalogService;
  rateLimiter: RequestHandler;
}

export function createLlmModelsRouter(
  deps: LlmModelsRouterDeps = { catalog: modelCatalogService, rateLimiter: llmProxyRateLimiter },
): Router {
  const router = Router();

  /**
   * GET /api/llm/models
   * Catalogue hybride de l'utilisateur authentifié (registre curaté + découverte
   * dynamique des providers via le vault + table legacyAliases).
   */
  router.get('/models', requireAuth, deps.rateLimiter, async (req: Request, res: Response) => {
    try {
      const user = req.user as IUser;
      const catalog = await deps.catalog.getCatalog(user.id);
      res.json(ModelCatalogResponseSchema.parse(catalog));
    } catch (error) {
      if (error instanceof LlmProxyError) {
        return res.status(error.httpStatus ?? 500).json(error.toJSON());
      }
      logger.error('[LlmModels] route error:', errorMessageOf(error));
      return res.status(500).json({ error: 'Erreur catalogue modèles' });
    }
  });

  return router;
}

export default createLlmModelsRouter();
