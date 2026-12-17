import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import {
  ArtifactPathSchema,
  inferArtifactKind,
  toCanonicalArtifactRef,
  type ArtifactDestination,
  type ArtifactRef,
} from '../../domain/workflow/artifactRef.contract';
import { ArtifactPublication, type IArtifactPublication } from '../../models/ArtifactPublication.model';
import { getDefaultRunWorkspace, DEFAULT_MAX_ARTIFACT_SIZE_BYTES, type RunWorkspace } from '../j10/runWorkspace';
import { createWorkspaceManager, type WorkspaceManager } from '../workspace/WorkspaceManager';
import type { WorkspaceProvisioningResult } from '../workspace/types';
import {
  ArtifactError,
  ArtifactHashMismatchError,
  ArtifactNotFoundError,
  ArtifactTooLargeError,
  WorkspaceNotFoundError,
} from './artifactErrors';

export type ArtifactLocator =
  | { destination: 'run'; runId: string; path: string; sha256?: string }
  | { destination: 'workspace' | 'catalog'; ownerUserId: string; workflowId: string; path: string; sha256: string };

export type ArtifactListLocator =
  { destination: 'run'; runId: string } | { destination: 'workspace' | 'catalog'; ownerUserId: string; workflowId: string };

export interface ResolvedArtifact {
  ref: ArtifactRef;
  data: Buffer;
  absolutePath: string;
}

export interface PublishRunArtifactParams {
  runId: string;
  ownerUserId: string;
  workflowId: string;
  path: string;
  sha256?: string;
}

export interface PublishRunArtifactResult {
  artifact: ArtifactRef;
  workspace: ArtifactRef;
  catalog: ArtifactRef;
  replayed: boolean;
}

interface WorkspaceFile {
  absolutePath: string;
  data: Buffer;
  sha256: string;
}

const WORKSPACE_ROOTS = ['source', 'build', 'output'] as const;
type WorkspaceRootName = (typeof WORKSPACE_ROOTS)[number];

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function inferMimeType(filePath: string): string {
  switch (path.posix.extname(filePath).toLowerCase()) {
    case '.json':
      return 'application/json';
    case '.txt':
    case '.log':
    case '.md':
    case '.csv':
      return 'text/plain';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

export class ArtifactResolver {
  constructor(
    private readonly runWorkspace: RunWorkspace,
    private readonly workspaceManager: WorkspaceManager = createWorkspaceManager(),
    private readonly maxArtifactBytes: number = DEFAULT_MAX_ARTIFACT_SIZE_BYTES,
  ) {}

  async listArtifacts(locator: ArtifactListLocator): Promise<ArtifactRef[]> {
    if (locator.destination === 'run') {
      return this.runWorkspace.listArtifactRefs(locator.runId);
    }
    const publicationFilter = this.publicationFilter(locator.ownerUserId, locator.workflowId);
    if (locator.destination === 'catalog') {
      const publications = await ArtifactPublication.find(publicationFilter).sort({ publishedAt: -1 });
      return publications.map((publication) => this.toPublicationRef(publication, 'catalog'));
    }
    const workspace = await this.loadWorkspace(locator.ownerUserId, locator.workflowId);
    const publications = await ArtifactPublication.find(publicationFilter);
    const publicationsByPath = new Map(publications.map((publication) => [publication.path, publication]));
    const artifacts: ArtifactRef[] = [];
    for (const rootName of WORKSPACE_ROOTS) {
      const root = this.workspaceRoot(workspace, rootName);
      const files = await this.listWorkspaceFiles(root, rootName);
      for (const file of files) {
        const publication = publicationsByPath.get(file.path);
        if (!publication) {
          artifacts.push(file);
          continue;
        }
        if (publication.sha256 !== file.sha256) {
          throw new ArtifactHashMismatchError(file.path, publication.sha256, file.sha256);
        }
        artifacts.push(this.toPublicationRef(publication, 'workspace'));
      }
    }
    return artifacts.sort((left, right) => left.path.localeCompare(right.path));
  }

  async resolveArtifactRef(locator: ArtifactLocator): Promise<ResolvedArtifact> {
    if (locator.destination === 'run') {
      const artifact = await this.runWorkspace.readArtifact(locator.runId, locator.path);
      if (locator.sha256 !== undefined && locator.sha256 !== artifact.ref.sha256) {
        throw new ArtifactHashMismatchError(locator.path, locator.sha256, artifact.ref.sha256);
      }
      return artifact;
    }

    const normalizedPath = this.normalizePath(locator.path);
    const publicationFilter = this.publicationFilter(locator.ownerUserId, locator.workflowId);
    const workspace = await this.loadWorkspace(locator.ownerUserId, locator.workflowId);
    const publication = await ArtifactPublication.findOne(mongoose.sanitizeFilter({ ...publicationFilter, path: normalizedPath }));
    if (locator.destination === 'catalog' && !publication) throw new ArtifactNotFoundError(normalizedPath);
    if (publication && publication.sha256 !== locator.sha256) {
      throw new ArtifactHashMismatchError(normalizedPath, locator.sha256, publication.sha256);
    }

    const file = await this.readWorkspaceFile(workspace, normalizedPath, publication?.sha256 ?? locator.sha256);
    const mimeType = publication?.mimeType ?? inferMimeType(normalizedPath);
    const ref = toCanonicalArtifactRef({
      path: normalizedPath,
      sha256: file.sha256,
      mimeType,
      kind: publication?.kind ?? inferArtifactKind(normalizedPath, mimeType),
      size: file.data.length,
      ...(publication !== null ? { runId: publication.runId.toHexString() } : {}),
      ...(publication !== null ? { publishedAt: publication.publishedAt.toISOString() } : {}),
      destination: locator.destination,
    });
    return { ref, data: file.data, absolutePath: file.absolutePath };
  }

  async publishRunArtifact(params: PublishRunArtifactParams): Promise<PublishRunArtifactResult> {
    const source = await this.resolveArtifactRef({
      destination: 'run',
      runId: params.runId,
      path: params.path,
      ...(params.sha256 !== undefined ? { sha256: params.sha256 } : {}),
    });
    const ownerUserId = new mongoose.Types.ObjectId(params.ownerUserId);
    const workflowId = new mongoose.Types.ObjectId(params.workflowId);
    const runId = new mongoose.Types.ObjectId(params.runId);
    const existing = await ArtifactPublication.findOne({ ownerUserId, workflowId, sha256: source.ref.sha256 });
    const publishedPath = existing?.path ?? `output/artifacts/${source.ref.sha256}`;
    const publishedAt = existing?.publishedAt ?? new Date();
    const workspace = await this.ensurePublicationWorkspace(params.ownerUserId, params.workflowId);
    const target = this.resolveWorkspacePath(workspace, publishedPath);
    await fs.mkdir(path.dirname(target.absolutePath), { recursive: true });
    await this.assertNoSymlinkAlong(target.rootAbsolute, target.absolutePath, publishedPath, true);

    const targetStat = await fs.lstat(target.absolutePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (targetStat) {
      await this.readWorkspaceFile(workspace, publishedPath, source.ref.sha256);
    } else {
      const temporaryPath = path.join(path.dirname(target.absolutePath), `.${path.basename(target.absolutePath)}.${randomUUID()}.tmp`);
      try {
        await fs.writeFile(temporaryPath, source.data, { flag: 'wx' });
        await fs.rename(temporaryPath, target.absolutePath);
      } finally {
        await fs.rm(temporaryPath, { force: true });
      }
      await this.readWorkspaceFile(workspace, publishedPath, source.ref.sha256);
    }

    let publication: IArtifactPublication | null = existing;
    let replayed = existing !== null;
    if (!publication) {
      try {
        publication = await ArtifactPublication.create({
          ownerUserId,
          workflowId,
          runId,
          sourceRunPath: this.normalizePath(params.path),
          path: publishedPath,
          sha256: source.ref.sha256,
          mimeType: source.ref.mimeType ?? inferMimeType(source.ref.path),
          kind: source.ref.kind,
          size: source.data.length,
          destination: 'catalog',
          publishedAt,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        publication = await ArtifactPublication.findOne({ ownerUserId, workflowId, sha256: source.ref.sha256 });
        replayed = true;
      }
    }
    if (!publication) throw new Error('Artifact publication insert returned no document');

    const workspaceRef = this.toPublicationRef(publication, 'workspace');
    const catalogRef = this.toPublicationRef(publication, 'catalog');
    return { artifact: workspaceRef, workspace: workspaceRef, catalog: catalogRef, replayed };
  }

  private async ensurePublicationWorkspace(ownerUserId: string, workflowId: string): Promise<WorkspaceProvisioningResult> {
    try {
      return await this.workspaceManager.ensureWorkflowWorkspace(ownerUserId, workflowId);
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const workspace = await this.workspaceManager.getWorkspace({ ownerUserId, scopeType: 'workflow', scopeId: workflowId });
      if (!workspace) throw error;
      return workspace;
    }
  }

  private publicationFilter(ownerUserId: string, workflowId: string) {
    if (!mongoose.Types.ObjectId.isValid(ownerUserId) || !mongoose.Types.ObjectId.isValid(workflowId)) {
      throw new WorkspaceNotFoundError(workflowId);
    }
    return {
      ownerUserId: new mongoose.Types.ObjectId(ownerUserId),
      workflowId: new mongoose.Types.ObjectId(workflowId),
    };
  }

  private async loadWorkspace(ownerUserId: string, workflowId: string): Promise<WorkspaceProvisioningResult> {
    this.publicationFilter(ownerUserId, workflowId);
    const workspace = await this.workspaceManager.getWorkspace({ ownerUserId, scopeType: 'workflow', scopeId: workflowId });
    if (!workspace) throw new WorkspaceNotFoundError(workflowId);
    return workspace;
  }

  private normalizePath(relativePath: string): string {
    const parsed = ArtifactPathSchema.safeParse(relativePath);
    if (!parsed.success) {
      throw new ArtifactError('PATH_ESCAPE', `Invalid artifact path: ${String(relativePath)}`);
    }
    return parsed.data;
  }

  private workspaceRoot(workspace: WorkspaceProvisioningResult, rootName: WorkspaceRootName): string {
    switch (rootName) {
      case 'source':
        return workspace.runtimeRoots.sourceRoot;
      case 'build':
        return workspace.runtimeRoots.buildRoot;
      case 'output':
        return workspace.runtimeRoots.outputRoot;
    }
  }

  private resolveWorkspacePath(workspace: WorkspaceProvisioningResult, relativePath: string) {
    const normalizedPath = this.normalizePath(relativePath);
    const [rootName, ...segments] = normalizedPath.split('/');
    if (!WORKSPACE_ROOTS.includes(rootName as WorkspaceRootName) || segments.length === 0) {
      throw new ArtifactError('PATH_ESCAPE', `Artifact path must start with source/, build/ or output/: ${normalizedPath}`);
    }
    const rootAbsolute = path.resolve(this.workspaceRoot(workspace, rootName as WorkspaceRootName));
    const absolutePath = path.resolve(rootAbsolute, ...segments);
    if (absolutePath === rootAbsolute || !absolutePath.startsWith(rootAbsolute + path.sep)) {
      throw new ArtifactError('PATH_ESCAPE', `Artifact path escapes its workspace root: ${normalizedPath}`);
    }
    return { normalizedPath, rootAbsolute, absolutePath };
  }

  private async assertNoSymlinkAlong(
    rootAbsolute: string,
    absolutePath: string,
    relativePath: string,
    allowMissingTarget: boolean,
  ): Promise<void> {
    const segments = path.relative(rootAbsolute, absolutePath).split(path.sep);
    let current = rootAbsolute;
    for (const segment of ['', ...segments]) {
      if (segment) current = path.join(current, segment);
      let stat;
      try {
        stat = await fs.lstat(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          if (allowMissingTarget && current === absolutePath) return;
          throw new ArtifactNotFoundError(relativePath);
        }
        throw error;
      }
      if (stat.isSymbolicLink()) {
        throw new ArtifactError('PATH_ESCAPE', `Symlink rejected in artifact path: ${relativePath}`);
      }
    }
  }

  private async readWorkspaceFile(
    workspace: WorkspaceProvisioningResult,
    relativePath: string,
    expectedHash?: string,
  ): Promise<WorkspaceFile> {
    const resolved = this.resolveWorkspacePath(workspace, relativePath);
    await this.assertNoSymlinkAlong(resolved.rootAbsolute, resolved.absolutePath, resolved.normalizedPath, false);
    const stat = await fs.lstat(resolved.absolutePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat || !stat.isFile()) throw new ArtifactNotFoundError(resolved.normalizedPath);
    if (stat.size > this.maxArtifactBytes) {
      throw new ArtifactTooLargeError(resolved.normalizedPath, stat.size, this.maxArtifactBytes);
    }
    const data = await fs.readFile(resolved.absolutePath);
    const actualHash = sha256(data);
    if (expectedHash !== undefined && actualHash !== expectedHash) {
      throw new ArtifactHashMismatchError(resolved.normalizedPath, expectedHash, actualHash);
    }
    return { absolutePath: resolved.absolutePath, data, sha256: actualHash };
  }

  private async listWorkspaceFiles(rootAbsolute: string, rootName: WorkspaceRootName): Promise<ArtifactRef[]> {
    const rootStat = await fs.lstat(rootAbsolute).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!rootStat) return [];
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw new ArtifactError('PATH_ESCAPE', `Workspace root is not a real directory: ${rootName}`);
    }
    const refs: ArtifactRef[] = [];
    const visit = async (directory: string, relativeDirectory: string): Promise<void> => {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
        const canonicalPath = `${rootName}/${relativePath}`;
        const absolutePath = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) {
          throw new ArtifactError('PATH_ESCAPE', `Symlink rejected in artifact path: ${canonicalPath}`);
        }
        if (entry.isDirectory()) {
          await visit(absolutePath, relativePath);
          continue;
        }
        if (!entry.isFile()) continue;
        const stat = await fs.lstat(absolutePath);
        if (stat.size > this.maxArtifactBytes) {
          throw new ArtifactTooLargeError(canonicalPath, stat.size, this.maxArtifactBytes);
        }
        const data = await fs.readFile(absolutePath);
        const mimeType = inferMimeType(canonicalPath);
        refs.push(
          toCanonicalArtifactRef({
            path: canonicalPath,
            sha256: sha256(data),
            mimeType,
            kind: inferArtifactKind(canonicalPath, mimeType),
            size: data.length,
            destination: 'workspace',
          }),
        );
      }
    };
    await visit(rootAbsolute, '');
    return refs;
  }

  private toPublicationRef(publication: IArtifactPublication, destination: ArtifactDestination): ArtifactRef {
    return toCanonicalArtifactRef({
      path: publication.path,
      sha256: publication.sha256,
      mimeType: publication.mimeType,
      kind: publication.kind,
      size: publication.size,
      runId: publication.runId.toHexString(),
      publishedAt: publication.publishedAt.toISOString(),
      destination,
    });
  }
}

let defaultResolver: ArtifactResolver | null = null;

export function getDefaultArtifactResolver(): ArtifactResolver {
  if (!defaultResolver) defaultResolver = new ArtifactResolver(getDefaultRunWorkspace());
  return defaultResolver;
}

export function resolveArtifactRef(locator: ArtifactLocator): Promise<ResolvedArtifact> {
  return getDefaultArtifactResolver().resolveArtifactRef(locator);
}
