import { createHash, randomUUID } from 'crypto';
import { promises as fs, constants as fsConstants } from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { RunArtifact, toArtifactContract, type RunArtifactContract } from '../../models/RunArtifact.model';
import config from '../../config/environment';
import { logger } from '../logger';
import { ArtifactPathSchema, toCanonicalArtifactRef, type ArtifactRef } from '../../domain/workflow/artifactRef.contract';
import { ArtifactHashMismatchError, ArtifactNotFoundError, ArtifactTooLargeError } from '../artifacts/artifactErrors';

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

export const DEFAULT_MAX_ARTIFACT_SIZE_BYTES = 50 * 1024 * 1024;

export interface RunWorkspaceOptions {
  storageRoot: string;
  maxArtifactBytes?: number;
}

export interface WrittenArtifact {
  absolutePath: string;
  metadata: RunArtifactContract;
  ref: ArtifactRef;
}

export interface ReadArtifact {
  absolutePath: string;
  data: Buffer;
  metadata: RunArtifactContract;
  ref: ArtifactRef;
}

export class RunWorkspace {
  private readonly storageRoot: string;
  private readonly maxArtifactBytes: number;

  constructor(options: RunWorkspaceOptions) {
    this.storageRoot = path.resolve(options.storageRoot);
    this.maxArtifactBytes = options.maxArtifactBytes ?? DEFAULT_MAX_ARTIFACT_SIZE_BYTES;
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
    const normalizedPath = this.normalizeArtifactPath(runId, relativePath);
    const runDir = this.runDir(runId);
    const resolved = this.resolveContained(runDir, normalizedPath, runId, normalizedPath);
    if (resolved === runDir) {
      throw new RunWorkspacePathEscapeError(runId, normalizedPath, 'relativePath must target a file under the run root');
    }
    await this.assertNoSymlinkAlong(runDir, resolved);
    return resolved;
  }

  private normalizeArtifactPath(runId: string, relativePath: string): string {
    try {
      return ArtifactPathSchema.parse(relativePath);
    } catch {
      throw new RunWorkspacePathEscapeError(runId, String(relativePath), 'relativePath must be normalized, relative and encoding-free');
    }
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
    const normalizedPath = this.normalizeArtifactPath(runId, relativePath);
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf-8');
    if (buffer.length > this.maxArtifactBytes) {
      throw new ArtifactTooLargeError(normalizedPath, buffer.length, this.maxArtifactBytes);
    }
    const runDir = this.runDir(runId);
    let absolutePath = await this.resolveRunArtifactPath(runId, normalizedPath);
    if (!absolutePath.startsWith(runDir + path.sep)) {
      throw new RunWorkspacePathEscapeError(runId, normalizedPath, 'resolved path escapes the run prefix');
    }
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    absolutePath = await this.resolveRunArtifactPath(runId, normalizedPath);
    if (!absolutePath.startsWith(runDir + path.sep)) {
      throw new RunWorkspacePathEscapeError(runId, normalizedPath, 'resolved path escapes the run prefix');
    }
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const temporaryPath = path.join(path.dirname(absolutePath), `.${path.basename(absolutePath)}.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporaryPath, buffer, { flag: 'wx' });
      await fs.rename(temporaryPath, absolutePath);
    } finally {
      await fs.rm(temporaryPath, { force: true });
    }
    const metadata = await this.recordArtifact(runId, normalizedPath, buffer.length, sha256, contentType);
    return { absolutePath, metadata, ref: this.toArtifactRef(metadata) };
  }

  async readArtifact(runId: string, relativePath: string): Promise<ReadArtifact> {
    const normalizedPath = this.normalizeArtifactPath(runId, relativePath);
    const runDir = this.runDir(runId);
    const absolutePath = await this.resolveRunArtifactPath(runId, normalizedPath);
    if (!absolutePath.startsWith(runDir + path.sep)) {
      throw new RunWorkspacePathEscapeError(runId, normalizedPath, 'resolved path escapes the run prefix');
    }
    const stat = await fs.lstat(absolutePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (stat?.isSymbolicLink()) {
      throw new RunWorkspacePathEscapeError(runId, normalizedPath, 'symlink rejected');
    }
    if (!stat || !stat.isFile()) {
      throw new ArtifactNotFoundError(normalizedPath);
    }
    if (stat.size > this.maxArtifactBytes) {
      throw new ArtifactTooLargeError(normalizedPath, stat.size, this.maxArtifactBytes);
    }
    const data = await fs.readFile(absolutePath);
    const metadata = await this.findArtifact(runId, normalizedPath);
    if (!metadata) {
      throw new ArtifactNotFoundError(normalizedPath);
    }
    const actualHash = createHash('sha256').update(data).digest('hex');
    if (actualHash !== metadata.sha256) {
      throw new ArtifactHashMismatchError(normalizedPath, metadata.sha256, actualHash);
    }
    return { absolutePath, data, metadata, ref: this.toArtifactRef(metadata) };
  }

  private toArtifactRef(metadata: RunArtifactContract): ArtifactRef {
    return toCanonicalArtifactRef({
      path: metadata.relativePath,
      sha256: metadata.sha256,
      mimeType: metadata.contentType,
      size: metadata.sizeBytes,
      runId: metadata.runId,
      destination: 'run',
    });
  }

  async recordArtifact(
    runId: string,
    relativePath: string,
    sizeBytes: number,
    sha256: string,
    contentType: string,
  ): Promise<RunArtifactContract> {
    const normalizedPath = this.normalizeArtifactPath(runId, relativePath);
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
    const normalizedPath = this.normalizeArtifactPath(runId, relativePath);
    const doc = await RunArtifact.findOne(
      mongoose.sanitizeFilter({ runId: new mongoose.Types.ObjectId(runId), relativePath: normalizedPath }),
    );
    return doc ? toArtifactContract(doc) : null;
  }

  /** Liste des références d'artefacts d'un run (index runId) — jamais de chemin absolu. */
  async listArtifacts(runId: string): Promise<RunArtifactContract[]> {
    const docs = await RunArtifact.find({ runId: new mongoose.Types.ObjectId(runId) }).sort({ createdAt: -1 });
    return docs.map((doc) => toArtifactContract(doc));
  }

  async listArtifactRefs(runId: string): Promise<ArtifactRef[]> {
    const artifacts = await this.listArtifacts(runId);
    return artifacts.map((metadata) => this.toArtifactRef(metadata));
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

/**
 * US-EZIM-G1-04 (Gate 1) : sonde de writabilité du storage root J10 pour
 * l'endpoint de statut `GET /api/j10/runtime/status`. LECTURE SEULE — ne crée
 * ni répertoire ni fichier (contrairement au probe de `runtime:check`) : un
 * simple `access(W_OK)` sur la racine configurée. Placée dans ce module car
 * c'est le résolveur confiné qui possède la connaissance du storage root
 * (guard US-J10-18 : aucun `fs.*` hors de ce fichier dans `services/j10/`).
 * Ne retourne JAMAIS le chemin : booléen seul (le contrat de statut n'expose
 * aucun chemin absolu).
 */
export async function probeJ10StorageRootWritable(storageRoot: string = config.j10.storageRoot): Promise<boolean> {
  try {
    await fs.access(storageRoot, fsConstants.W_OK);
    return true;
  } catch {
    return false;
  }
}
