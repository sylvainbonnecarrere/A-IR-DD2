import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { RunArtifact, toArtifactContract, type RunArtifactContract } from '../../models/RunArtifact.model';
import config from '../../config/environment';
import { logger } from '../logger';

/**
 * RunWorkspace (US-J10-04, Phase 2 — RAPPORT-ARC-1 #24/#25) : répertoire isolé
 * par run `<storageRoot>/runs/<runId>/` avec sous-répertoires `input/`, `scratch/`,
 * `output/`, `checkpoint/` (ARC-1 §14.B). Deux runs concurrents ne partagent
 * jamais de répertoire mutable.
 *
 * Toutes les écritures/lectures d'artefacts passent par UN résolveur unique :
 * `resolveRunArtifactPath(runId, relativePath)` qui :
 * - rejette NUL, `..`, chemins absolus hors préfixe, encodages trompeurs
 *   (`..%2f` décodé), `runId` non ObjectId ;
 * - `path.resolve` puis comparaison de préfixe sur le chemin résolu + `path.sep`
 *   (jamais de simple `startsWith` sur chaîne non résolue) ;
 * - refuse les symlinks (lstat sur chaque composant existant du chemin) ;
 * - lève une erreur TYPÉE `PATH_ESCAPE` (code HTTP 400 côté API, jamais de 500).
 *
 * Zéro secret / zéro chemin absolu serveur exposé : seules des références
 * d'artefact (chemins relatifs au run) sont persistées et renvoyées.
 */

export const RUN_WORKSPACE_PATH_ESCAPE_CODE = 'PATH_ESCAPE' as const;

export class RunWorkspacePathEscapeError extends Error {
  readonly code = RUN_WORKSPACE_PATH_ESCAPE_CODE;
  readonly runId: string;
  readonly relativePath: string;

  constructor(runId: string, relativePath: string, reason: string) {
    super(`PATH_ESCAPE: run '${runId}' relativePath '${relativePath}' — ${reason}`);
    this.name = 'RunWorkspacePathEscapeError';
    this.runId = runId;
    this.relativePath = relativePath;
  }
}

export function isRunWorkspacePathEscapeError(error: unknown): error is RunWorkspacePathEscapeError {
  return error instanceof RunWorkspacePathEscapeError;
}

const RUN_ID_PATTERN = /^[a-f\d]{24}$/i;

export const RUN_WORKSPACE_SUBDIRS = ['input', 'scratch', 'output', 'checkpoint'] as const;

export interface RunWorkspaceOptions {
  storageRoot: string;
}

export interface WrittenArtifact {
  absolutePath: string;
  metadata: RunArtifactContract;
}

export class RunWorkspace {
  private readonly storageRoot: string;

  constructor(options: RunWorkspaceOptions) {
    this.storageRoot = path.resolve(options.storageRoot);
  }

  get root(): string {
    return this.storageRoot;
  }

  get runsRoot(): string {
    return path.join(this.storageRoot, 'runs');
  }

  /** Racine canonique d'un run — `runId` validé (ObjectId 24 hex) anti-injection. */
  runDir(runId: string): string {
    if (!RUN_ID_PATTERN.test(runId)) {
      throw new RunWorkspacePathEscapeError(runId, '', 'runId must be a 24-hex ObjectId');
    }
    return path.join(this.runsRoot, runId);
  }

  /**
   * Résolveur UNIQUE des chemins d'artefacts : `path.resolve` sous la racine du
   * run + vérification de préfixe (résolu + `path.sep`) + rejet NUL/`..`/absolu
   * hors préfixe/encodage trompeur + rejet symlink (lstat par composant).
   */
  async resolveRunArtifactPath(runId: string, relativePath: string): Promise<string> {
    if (typeof relativePath !== 'string' || relativePath.trim().length === 0) {
      throw new RunWorkspacePathEscapeError(runId, String(relativePath), 'relativePath must be a non-empty string');
    }
    if (relativePath.includes('\0')) {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'NUL byte rejected');
    }
    // Double forme à contrôler : brute ET décodée (..%2f, %2e%2e, etc.).
    let decoded = relativePath;
    try {
      decoded = decodeURIComponent(relativePath);
    } catch {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'malformed percent-encoding rejected');
    }
    const candidates = [relativePath, decoded];
    const runDir = this.runDir(runId);
    let resolved = '';
    for (const candidate of candidates) {
      if (candidate.includes('\0')) {
        throw new RunWorkspacePathEscapeError(runId, relativePath, 'NUL byte rejected');
      }
      const candidateResolved = this.resolveContained(runDir, candidate, runId, relativePath);
      if (candidateResolved !== runDir) {
        resolved = candidateResolved;
      }
    }
    if (!resolved) {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'relativePath must target a file under the run root');
    }
    await this.assertNoSymlinkAlong(runDir, resolved);
    return resolved;
  }

  /**
   * Garde de confinement reconnue par l'analyse statique (CodeQL js/path-injection) :
   * `path.resolve` sous la racine du run puis `startsWith(racine + path.sep)` —
   * toute valeur retournée est prouvée sous le préfixe du run.
   */
  private resolveContained(runDir: string, candidate: string, runId: string, relativePath: string): string {
    const resolved = path.resolve(runDir, candidate);
    if (resolved !== runDir && !resolved.startsWith(runDir + path.sep)) {
      throw new RunWorkspacePathEscapeError(
        runId,
        relativePath,
        `resolved path escapes the run prefix (${path.isAbsolute(candidate) ? 'absolute' : 'traversal'})`,
      );
    }
    return resolved;
  }

  /** lstat de chaque composant existant entre la racine du run et la cible. */
  private async assertNoSymlinkAlong(runDir: string, target: string): Promise<void> {
    const relative = path.relative(runDir, target);
    const segments = relative.split(path.sep);
    let current = runDir;
    for (const segment of segments) {
      current = path.join(current, segment);
      if (current !== runDir && !current.startsWith(runDir + path.sep)) {
        throw new RunWorkspacePathEscapeError(path.basename(runDir), path.relative(runDir, target), 'path escapes the run prefix');
      }
      let stat;
      try {
        // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
        stat = await fs.lstat(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (stat.isSymbolicLink()) {
        throw new RunWorkspacePathEscapeError(
          path.basename(runDir),
          path.relative(runDir, target),
          `symlink rejected at '${path.relative(runDir, current)}'`,
        );
      }
    }
  }

  /** Création idempotente du répertoire de run (+ sous-répertoires ARC-1 §14.B). */
  async ensureRunDir(runId: string): Promise<string> {
    const runDir = this.runDir(runId);
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    await Promise.all(RUN_WORKSPACE_SUBDIRS.map((sub) => fs.mkdir(path.join(runDir, sub), { recursive: true })));
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    const stat = await fs.lstat(runDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new RunWorkspacePathEscapeError(runId, '', 'run root is not a real directory (symlink rejected)');
    }
    return runDir;
  }

  /**
   * Écriture d'artefact via le résolveur unique + métadonnées Mongo (upsert
   * `runId+relativePath`, hash sha256, taille, contentType). Retourne la
   * métadonnée persistée (référence d'artefact, jamais de chemin absolu
   * exposé hors du process).
   */
  async writeArtifact(runId: string, relativePath: string, data: Buffer | string, contentType: string): Promise<WrittenArtifact> {
    const absolutePath = await this.resolveRunArtifactPath(runId, relativePath);
    this.resolveContained(this.runDir(runId), absolutePath, runId, relativePath);
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf-8');
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    await fs.writeFile(absolutePath, buffer, { flag: 'w' });
    const metadata = await this.recordArtifact(runId, relativePath, buffer.length, sha256, contentType);
    return { absolutePath, metadata };
  }

  /** Lecture d'un artefact résolu (lstat : symlink rejeté, doit être un fichier). */
  async readArtifact(runId: string, relativePath: string): Promise<{ absolutePath: string; data: Buffer; metadata: RunArtifactContract }> {
    const absolutePath = await this.resolveRunArtifactPath(runId, relativePath);
    this.resolveContained(this.runDir(runId), absolutePath, runId, relativePath);
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    const stat = await fs.lstat(absolutePath).catch(() => null);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'artifact is not a regular file');
    }
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    const data = await fs.readFile(absolutePath);
    const metadata = await this.findArtifact(runId, relativePath);
    if (!metadata) {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'artifact metadata missing');
    }
    const actualHash = createHash('sha256').update(data).digest('hex');
    if (actualHash !== metadata.sha256) {
      throw new RunWorkspacePathEscapeError(runId, relativePath, 'sha256 mismatch (integrity check failed)');
    }
    return { absolutePath, data, metadata };
  }

  async recordArtifact(
    runId: string,
    relativePath: string,
    sizeBytes: number,
    sha256: string,
    contentType: string,
  ): Promise<RunArtifactContract> {
    const normalizedPath = relativePath.split(path.sep).join('/');
    const now = new Date().toISOString();
    const artifactId = `art-${runId}-${randomUUID().slice(0, 8)}`;
    const doc = await RunArtifact.findOneAndUpdate(
      { runId: new mongoose.Types.ObjectId(runId), relativePath: normalizedPath },
      {
        $set: { sizeBytes, sha256, contentType, createdAt: new Date(now) },
        $setOnInsert: { artifactId, runId: new mongoose.Types.ObjectId(runId), relativePath: normalizedPath },
      },
      { returnDocument: 'after', upsert: true },
    );
    return toArtifactContract(doc);
  }

  async findArtifact(runId: string, relativePath: string): Promise<RunArtifactContract | null> {
    const normalizedPath = relativePath.split(path.sep).join('/');
    const doc = await RunArtifact.findOne({ runId: new mongoose.Types.ObjectId(runId), relativePath: normalizedPath });
    return doc ? toArtifactContract(doc) : null;
  }

  /** Liste des références d'artefacts d'un run (index runId) — jamais de chemin absolu. */
  async listArtifacts(runId: string): Promise<RunArtifactContract[]> {
    const docs = await RunArtifact.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ createdAt: -1 });
    return docs.map((doc) => toArtifactContract(doc));
  }

  /**
   * Rétention : supprime le répertoire du run (uniquement sous `runs/`, symlink
   * rejeté) ET ses métadonnées d'artefacts — les artefacts sont supprimés AVEC
   * le run (décision 2026-12-08).
   */
  async deleteRun(runId: string): Promise<void> {
    const runDir = this.runDir(runId);
    const runsRoot = path.resolve(this.runsRoot);
    if (runDir !== runsRoot && !runDir.startsWith(runsRoot + path.sep)) {
      throw new RunWorkspacePathEscapeError(runId, '', 'run root escapes the runs prefix');
    }
    // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
    const stat = await fs.lstat(runDir).catch(() => null);
    if (stat) {
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new RunWorkspacePathEscapeError(runId, '', 'run root is not a real directory (symlink rejected)');
      }
      // codeql[js/path-injection] — chemin confiné (resolveRunArtifactPath + resolveContained : préfixe résolu + sep, runId ObjectId 24 hex, symlinks rejetés) ; couvert par les tests j10-runWorkspace
      await fs.rm(runDir, { recursive: true, force: true });
    }
    await RunArtifact.deleteMany({ runId: new mongoose.Types.ObjectId(runId) });
    logger.info('[J10 RunWorkspace] run supprimé (répertoire + métadonnées artefacts)', { runId });
  }
}

let defaultWorkspace: RunWorkspace | null = null;

/** RunWorkspace par défaut adossé à la config (`J10_STORAGE_ROOT`). */
export function createRunWorkspace(options?: RunWorkspaceOptions): RunWorkspace {
  return new RunWorkspace(options ?? { storageRoot: config.j10.storageRoot });
}

export function getDefaultRunWorkspace(): RunWorkspace {
  if (!defaultWorkspace) {
    defaultWorkspace = createRunWorkspace();
  }
  return defaultWorkspace;
}

/** Résolveur unique standalone (workspace par défaut) — écritures API/worker. */
export function resolveRunArtifactPath(runId: string, relativePath: string): Promise<string> {
  return getDefaultRunWorkspace().resolveRunArtifactPath(runId, relativePath);
}
