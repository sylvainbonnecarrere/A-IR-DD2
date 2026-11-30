/**
 * @file llm-credentials.routes.ts
 * @description Routes credentials write-only (J8-SEC / US-SEC-02), montées sur
 * `/api/llm/credentials`. Aucune réponse ne contient de clé API : le vault
 * chiffre AES-256-GCM avant stockage et ne renvoie que des statuts masqués
 * (`maskedHint`, contrat US-SEC-00). Toutes les routes : requireAuth + Zod +
 * rate limiter.
 */
import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { validateRequest } from '../middleware/validation.middleware';
import { llmCredentialsRateLimiter } from '../middleware/rateLimiter';
import {
  CreateCredentialSchema,
  CreateCredentialResponseSchema,
  DeleteCredentialParamsSchema,
  TestCredentialSchema,
  TestCredentialResponseSchema,
  CredentialsStatusResponseSchema,
} from '../domain/llm/credentials.contract';
import { LlmProxyError } from '../domain/llm/llmProxyErrors';
import { credentialVaultService } from '../services/llm/credentialVault.service';
import { logger } from '../services/logger';
import { errorMessageOf } from '../utils/errorGuards';
import type { IUser } from '../models/User.model';

const router = Router();

router.use(requireAuth, llmCredentialsRateLimiter);

function handleError(res: Response, error: unknown, fallback: string): Response {
  if (error instanceof LlmProxyError) {
    return res.status(error.httpStatus ?? 500).json(error.toJSON());
  }
  logger.error('[LLMCredentials] route error:', errorMessageOf(error));
  return res.status(500).json({ error: fallback });
}

/**
 * POST /api/llm/credentials
 * Reçoit la clé en clair sur TLS, la chiffre (AES-256-GCM) et la stocke.
 * Réponse 201 SANS la clé : { provider, hasKey: true, maskedHint, updatedAt }.
 */
router.post('/', validateRequest(CreateCredentialSchema), async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const input = CreateCredentialSchema.parse(req.body);
    const result = await credentialVaultService.setCredential(user.id, input);
    res.status(201).json(CreateCredentialResponseSchema.parse(result));
  } catch (error) {
    handleError(res, error, 'Erreur enregistrement credential');
  }
});

/**
 * DELETE /api/llm/credentials/:provider
 * Supprime la credential + purge le cache vault. Réponse 204 (idempotent).
 */
router.delete('/:provider', async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const params = DeleteCredentialParamsSchema.safeParse(req.params);
    if (!params.success) {
      return res.status(400).json({ error: 'Provider invalide' });
    }
    await credentialVaultService.deleteCredential(user.id, params.data.provider);
    res.status(204).end();
  } catch (error) {
    handleError(res, error, 'Erreur suppression credential');
  }
});

/**
 * POST /api/llm/credentials/test
 * Teste une clé fournie, ou la clé déjà stockée (via le vault) si apiKey absent.
 * Réponse 200 { valid, provider, maskedHint?, capabilities? } — jamais la clé.
 */
router.post('/test', validateRequest(TestCredentialSchema), async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const input = TestCredentialSchema.parse(req.body);
    const result = await credentialVaultService.testCredential(user.id, input);
    res.json(TestCredentialResponseSchema.parse(result));
  } catch (error) {
    handleError(res, error, 'Erreur test credential');
  }
});

/**
 * GET /api/llm/credentials/status
 * Statut masqué de tous les providers de l'utilisateur.
 * Réponse 200 [{ provider, hasKey, maskedHint?, isValid?, capabilities?, updatedAt? }].
 */
router.get('/status', async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    const statuses = await credentialVaultService.listStatus(user.id);
    res.json(CredentialsStatusResponseSchema.parse(statuses));
  } catch (error) {
    handleError(res, error, 'Erreur statut credentials');
  }
});

export default router;
