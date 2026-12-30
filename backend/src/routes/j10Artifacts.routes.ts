import { Router, type Request, type RequestHandler, type Response } from 'express';
import path from 'path';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware';
import { j10RunsReadRateLimiter } from '../middleware/rateLimiter';
import { toCompatibleArtifactRef } from '../domain/workflow/artifactRef.contract';
import { Workflow } from '../models/Workflow.model';
import type { IUser } from '../models/User.model';
import { ARTIFACT_ERROR_STATUS, isArtifactError } from '../services/artifacts/artifactErrors';
import { getDefaultArtifactResolver, type ArtifactResolver } from '../services/artifacts/artifactResolver';
import { logger } from '../services/logger';

const workflowIdParamSchema = z.string().regex(/^[a-f\d]{24}$/i);
const artifactListQuerySchema = z.object({ destination: z.enum(['workspace', 'catalog']).optional().default('workspace') });
const artifactContentQuerySchema = z.object({
  destination: z.enum(['workspace', 'catalog']).optional().default('workspace'),
  path: z.string().min(1),
  sha256: z.string().regex(/^[a-f\d]{64}$/i),
});

export interface J10ArtifactsRouterDeps {
  artifacts?: ArtifactResolver;
  rateLimiter?: RequestHandler;
  /** Limiter LECTURE (défaut : j10RunsReadRateLimiter 300/min ; repli sur le limiter injecté en test). */
  readRateLimiter?: RequestHandler;
}

function sendWorkspaceArtifactError(res: Response, error: unknown, operation: string): Response {
  if (isArtifactError(error)) {
    if (error.code === 'ARTIFACT_HASH_MISMATCH') {
      logger.error('[J10ArtifactsRoute] artifact integrity failure', { operation, code: error.code });
    }
    return res.status(ARTIFACT_ERROR_STATUS[error.code]).json({ error: "La lecture de l'artefact a échoué", code: error.code });
  }
  logger.error('[J10ArtifactsRoute] unexpected artifact failure', {
    operation,
    errorName: error instanceof Error ? error.name : 'UnknownError',
  });
  return res.status(500).json({ error: "Erreur lors de la lecture de l'artefact", code: 'ARTIFACT_READ_FAILED' });
}

export function createJ10ArtifactsRouter(deps: J10ArtifactsRouterDeps = {}): Router {
  const router = Router();
  const artifacts = deps.artifacts ?? getDefaultArtifactResolver();
  // US-QA point 6 : les GET (lectures pollées Supervision) utilisent le read limiter
  // séparé (300/min) ; en test, le limiter injecté reste la référence pour les DEUX.
  const readRateLimiter = deps.readRateLimiter ?? deps.rateLimiter ?? j10RunsReadRateLimiter;

  async function loadOwnedWorkflow(req: Request, res: Response): Promise<string | null> {
    const parsed = workflowIdParamSchema.safeParse(req.params.workflowId);
    if (!parsed.success) {
      res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      return null;
    }
    const workflow = await Workflow.findById(parsed.data);
    if (!workflow) {
      res.status(404).json({ error: 'Workspace introuvable', code: 'WORKSPACE_NOT_FOUND' });
      return null;
    }
    const user = req.user as IUser;
    if (workflow.userId.toHexString() !== String(user.id)) {
      res.status(403).json({ error: 'Workspace appartenant à un autre utilisateur', code: 'WORKSPACE_FORBIDDEN' });
      return null;
    }
    return parsed.data;
  }

  router.get('/:workflowId/artifacts', requireAuth, readRateLimiter, async (req, res) => {
    try {
      const workflowId = await loadOwnedWorkflow(req, res);
      if (!workflowId) return;
      const query = artifactListQuerySchema.safeParse(req.query);
      if (!query.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const ownerUserId = String((req.user as IUser).id);
      const refs = await artifacts.listArtifacts({ destination: query.data.destination, ownerUserId, workflowId });
      return res.status(200).json({
        workflowId,
        destination: query.data.destination,
        artifacts: refs.map((ref) => toCompatibleArtifactRef(ref)),
      });
    } catch (error) {
      return sendWorkspaceArtifactError(res, error, 'listWorkspaceArtifacts');
    }
  });

  router.get('/:workflowId/artifacts/content', requireAuth, readRateLimiter, async (req, res) => {
    try {
      const workflowId = await loadOwnedWorkflow(req, res);
      if (!workflowId) return;
      const query = artifactContentQuerySchema.safeParse(req.query);
      if (!query.success) {
        return res.status(400).json({ error: 'Paramètres invalides', code: 'INVALID_PARAMS' });
      }
      const artifact = await artifacts.resolveArtifactRef({
        destination: query.data.destination,
        ownerUserId: String((req.user as IUser).id),
        workflowId,
        path: query.data.path,
        sha256: query.data.sha256,
      });
      res.setHeader('Content-Type', artifact.ref.mimeType ?? 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(artifact.ref.path)}"`);
      res.setHeader('X-Artifact-Sha256', artifact.ref.sha256);
      res.setHeader('X-Artifact-Destination', artifact.ref.destination ?? query.data.destination);
      return res.status(200).send(artifact.data);
    } catch (error) {
      return sendWorkspaceArtifactError(res, error, 'downloadWorkspaceArtifact');
    }
  });

  return router;
}

export default createJ10ArtifactsRouter();
