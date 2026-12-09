import { Router, type Request, type RequestHandler, type Response } from 'express';
import mongoose from 'mongoose';
import path from 'path';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware';
import { j10RunsRateLimiter } from '../middleware/rateLimiter';
import { IUser } from '../models/User.model';
import { WorkflowRun } from '../models/WorkflowRun.model';
import { getDefaultRunWorkspace, isRunWorkspacePathEscapeError, type RunWorkspace } from '../services/j10/runWorkspace';
import { logger } from '../services/logger';

/**
 * Routes J10-RUNTIME des artefacts de run (US-J10-04, Phase 2 — QA-testable) :
 * - `GET /api/j10/runs/:runId/artifacts` : liste des RÉFÉRENCES d'artefacts
 *   (chemins relatifs au run, taille, sha256, contentType) — jamais de chemin
 *   absolu serveur renvoyé au front ;
 * - `GET /api/j10/runs/:runId/artifacts/content?path=<relatif>` : lecture d'un
 *   artefact via le résolveur unique `resolveRunArtifactPath` ; toute tentative
 *   d'échappement (`../`, absolu hors préfixe, symlink, `..%2f`) répond
 *   `400 { code: 'PATH_ESCAPE' }` — jamais de 500.
 */

const runIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i, 'runId doit être un ObjectId MongoDB valide');
const artifactQuerySchema = z.object({
  path: z.string().min(1, "Le chemin d'artefact est requis"),
});

export interface J10RunsRouterDeps {
  workspace: RunWorkspace;
  /** Rate limiter (défaut : j10RunsRateLimiter, 60 req/min/user) — injectable en test. */
  rateLimiter?: RequestHandler;
}

function sendPathEscape(res: Response, error: unknown): Response {
  if (isRunWorkspacePathEscapeError(error)) {
    return res.status(400).json({ error: "Chemin d'artefact hors du run refusé", code: error.code });
  }
  logger.error('[J10RunsRoute] erreur lecture artefact', { error: error instanceof Error ? error.message : String(error) });
  return res.status(500).json({ error: "Erreur lors de la lecture de l'artefact", code: 'ARTIFACT_READ_FAILED' });
}

export function createJ10RunsRouter(deps: J10RunsRouterDeps): Router {
  const router = Router();
  const { workspace } = deps;
  const rateLimiter = deps.rateLimiter ?? j10RunsRateLimiter;

  async function loadOwnedRun(req: Request, res: Response) {
    const paramsResult = runIdParamSchema.safeParse(req.params.runId);
    if (!paramsResult.success) {
      res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS', details: paramsResult.error.issues });
      return null;
    }
    const user = req.user as IUser;
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(paramsResult.data) });
    if (!run) {
      res.status(404).json({ error: 'Run introuvable', code: 'RUN_NOT_FOUND' });
      return null;
    }
    if (run.ownerUserId.toHexString() !== String(user.id)) {
      res.status(403).json({ error: 'Run appartenant à un autre utilisateur', code: 'RUN_FORBIDDEN' });
      return null;
    }
    return { runId: paramsResult.data, run };
  }

  router.get('/:runId/artifacts', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const artifacts = await workspace.listArtifacts(loaded.runId);
      return res.status(200).json({ runId: loaded.runId, artifacts });
    } catch (error) {
      logger.error('[J10RunsRoute] GET /:runId/artifacts error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: 'Erreur lors du listing des artefacts', code: 'ARTIFACT_LIST_FAILED' });
    }
  });

  router.get('/:runId/artifacts/content', requireAuth, rateLimiter, async (req, res) => {
    try {
      const loaded = await loadOwnedRun(req, res);
      if (!loaded) return;
      const queryResult = artifactQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        return res
          .status(400)
          .json({ error: "Paramètres d'artefact invalides", code: 'INVALID_PARAMS', details: queryResult.error.issues });
      }
      const relativePath = queryResult.data.path;
      // Résolution AVANT toute lecture : un chemin qui s'échappe du run est
      // refusé 400 PATH_ESCAPE même s'il ne correspond à aucun artefact connu.
      await workspace.resolveRunArtifactPath(loaded.runId, relativePath);
      const metadata = await workspace.findArtifact(loaded.runId, relativePath);
      if (!metadata) {
        return res.status(404).json({ error: 'Artefact introuvable', code: 'ARTIFACT_NOT_FOUND' });
      }
      const artifact = await workspace.readArtifact(loaded.runId, relativePath);
      res.setHeader('Content-Type', artifact.metadata.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(artifact.metadata.relativePath)}"`);
      res.setHeader('X-Artifact-Sha256', artifact.metadata.sha256);
      return res.status(200).send(artifact.data);
    } catch (error) {
      if (isRunWorkspacePathEscapeError(error)) {
        return sendPathEscape(res, error);
      }
      logger.error('[J10RunsRoute] GET /:runId/artifacts/content error', { error: error instanceof Error ? error.message : String(error) });
      return res.status(500).json({ error: "Erreur lors de la lecture de l'artefact", code: 'ARTIFACT_READ_FAILED' });
    }
  });

  return router;
}

export default createJ10RunsRouter({ workspace: getDefaultRunWorkspace() });
