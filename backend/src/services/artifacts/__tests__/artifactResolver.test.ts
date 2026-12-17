import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { ArtifactPublication } from '../../../models/ArtifactPublication.model';
import { Workspace } from '../../../models/Workspace.model';
import { RunWorkspace } from '../../j10/runWorkspace';
import { WorkspaceManager } from '../../workspace/WorkspaceManager';
import { WorkspacePathResolver } from '../../workspace/WorkspacePathResolver';
import { ArtifactResolver } from '../artifactResolver';

const RUN_ID = '64b2f0c1a2b3c4d5e6f70801';
const OWNER_ID = '64b2f0c1a2b3c4d5e6f70700';
const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';

function hash(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

describe('ArtifactResolver', () => {
  let temporaryRoot: string;
  let runStorageRoot: string;
  let workspaceStorageRoot: string;
  let runWorkspace: RunWorkspace;
  let workspaceManager: WorkspaceManager;
  let resolver: ArtifactResolver;

  beforeAll(async () => {
    await Promise.all([ArtifactPublication.syncIndexes(), Workspace.syncIndexes()]);
  });

  beforeEach(async () => {
    temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-artifact-resolver-'));
    runStorageRoot = path.join(temporaryRoot, 'runs');
    workspaceStorageRoot = path.join(temporaryRoot, 'workspaces');
    runWorkspace = new RunWorkspace({ storageRoot: runStorageRoot });
    workspaceManager = new WorkspaceManager(new WorkspacePathResolver(workspaceStorageRoot));
    resolver = new ArtifactResolver(runWorkspace, workspaceManager);
    await runWorkspace.ensureRunDir(RUN_ID);
  });

  afterEach(async () => {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  });

  it('lists and reads run artifacts through the canonical contract', async () => {
    const written = await runWorkspace.writeArtifact(RUN_ID, 'output/result.json', '{"ok":true}', 'application/json');
    const listed = await resolver.listArtifacts({ destination: 'run', runId: RUN_ID });
    expect(listed).toEqual([written.ref]);
    expect(JSON.stringify(listed)).not.toContain(temporaryRoot);

    const resolved = await resolver.resolveArtifactRef({
      destination: 'run',
      runId: RUN_ID,
      path: 'output/result.json',
      sha256: written.ref.sha256,
    });
    expect(resolved.data.toString('utf8')).toBe('{"ok":true}');
    expect(resolved.ref).toEqual(written.ref);
  });

  it('publishes to workspace and catalog with hash-idempotent refs and verified downloads', async () => {
    const written = await runWorkspace.writeArtifact(RUN_ID, 'output/result.json', 'payload', 'application/json');
    const first = await resolver.publishRunArtifact({
      runId: RUN_ID,
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
      path: 'output/result.json',
      sha256: written.ref.sha256,
    });
    expect(first.replayed).toBe(false);
    expect(first.artifact).toMatchObject({
      path: `output/artifacts/${written.ref.sha256}`,
      sha256: written.ref.sha256,
      destination: 'workspace',
    });
    expect(first.catalog.destination).toBe('catalog');

    const second = await resolver.publishRunArtifact({
      runId: RUN_ID,
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
      path: 'output/result.json',
      sha256: written.ref.sha256,
    });
    expect(second.replayed).toBe(true);
    expect(second.artifact).toEqual(first.artifact);
    expect(second.catalog).toEqual(first.catalog);
    expect(await ArtifactPublication.countDocuments({ ownerUserId: OWNER_ID, workflowId: WORKFLOW_ID })).toBe(1);

    const workspaceArtifacts = await resolver.listArtifacts({
      destination: 'workspace',
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
    });
    const catalogArtifacts = await resolver.listArtifacts({
      destination: 'catalog',
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
    });
    expect(workspaceArtifacts).toContainEqual(first.artifact);
    expect(catalogArtifacts).toEqual([first.catalog]);

    for (const destination of ['workspace', 'catalog'] as const) {
      const downloaded = await resolver.resolveArtifactRef({
        destination,
        ownerUserId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        path: first.artifact.path,
        sha256: first.artifact.sha256,
      });
      expect(downloaded.data.toString('utf8')).toBe('payload');
      expect(downloaded.ref).toEqual(destination === 'catalog' ? first.catalog : first.artifact);
      expect(JSON.stringify(downloaded.ref)).not.toContain(temporaryRoot);
    }
  });

  it('deduplicates identical content published from another run path', async () => {
    await runWorkspace.writeArtifact(RUN_ID, 'output/first.json', 'same-content', 'application/json');
    await runWorkspace.writeArtifact(RUN_ID, 'output/second.json', 'same-content', 'application/json');
    const first = await resolver.publishRunArtifact({
      runId: RUN_ID,
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
      path: 'output/first.json',
    });
    const second = await resolver.publishRunArtifact({
      runId: RUN_ID,
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
      path: 'output/second.json',
    });
    expect(second.replayed).toBe(true);
    expect(second.artifact).toEqual(first.artifact);
    expect(await ArtifactPublication.countDocuments({})).toBe(1);
    const workspace = await workspaceManager.getWorkspace({
      ownerUserId: OWNER_ID,
      scopeType: 'workflow',
      scopeId: WORKFLOW_ID,
    });
    const files = await fs.readdir(path.join(workspace!.runtimeRoots.outputRoot, 'artifacts'));
    expect(files).toHaveLength(1);
  });

  it('keeps one ref and one file when identical content is published concurrently under different names', async () => {
    await runWorkspace.writeArtifact(RUN_ID, 'output/first.json', 'concurrent-content', 'application/json');
    await runWorkspace.writeArtifact(RUN_ID, 'output/second.txt', 'concurrent-content', 'text/plain');

    const [first, second] = await Promise.all([
      resolver.publishRunArtifact({ runId: RUN_ID, ownerUserId: OWNER_ID, workflowId: WORKFLOW_ID, path: 'output/first.json' }),
      resolver.publishRunArtifact({ runId: RUN_ID, ownerUserId: OWNER_ID, workflowId: WORKFLOW_ID, path: 'output/second.txt' }),
    ]);

    expect(first.artifact).toEqual(second.artifact);
    expect(first.catalog).toEqual(second.catalog);
    expect([first.replayed, second.replayed].filter(Boolean)).toHaveLength(1);
    expect(await ArtifactPublication.countDocuments({ ownerUserId: OWNER_ID, workflowId: WORKFLOW_ID })).toBe(1);
    const workspace = await workspaceManager.getWorkspace({
      ownerUserId: OWNER_ID,
      scopeType: 'workflow',
      scopeId: WORKFLOW_ID,
    });
    const files = await fs.readdir(path.join(workspace!.runtimeRoots.outputRoot, 'artifacts'));
    expect(files).toEqual([first.artifact.path.split('/').pop()]);
  });

  it('reads legacy source, build and output files without migration', async () => {
    const workspace = await workspaceManager.ensureWorkflowWorkspace(OWNER_ID, WORKFLOW_ID);
    const files = [
      ['sourceRoot', 'source/legacy.txt', 'source'],
      ['buildRoot', 'build/generated.txt', 'build'],
      ['outputRoot', 'output/legacy.txt', 'output'],
    ] as const;
    for (const [rootKey, relativePath, contents] of files) {
      const absolutePath = path.join(workspace.runtimeRoots[rootKey], path.basename(relativePath));
      await fs.writeFile(absolutePath, contents, 'utf8');
      const resolved = await resolver.resolveArtifactRef({
        destination: 'workspace',
        ownerUserId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        path: relativePath,
        sha256: hash(contents),
      });
      expect(resolved.data.toString('utf8')).toBe(contents);
      expect(resolved.ref.path).toBe(relativePath);
    }
    const listed = await resolver.listArtifacts({
      destination: 'workspace',
      ownerUserId: OWNER_ID,
      workflowId: WORKFLOW_ID,
    });
    expect(listed.map((artifact) => artifact.path).sort()).toEqual(['build/generated.txt', 'output/legacy.txt', 'source/legacy.txt']);
  });

  it('fails closed on traversal, symlinks, hash mismatch and missing resources', async () => {
    const workspace = await workspaceManager.ensureWorkflowWorkspace(OWNER_ID, WORKFLOW_ID);
    const absolutePath = path.join(workspace.runtimeRoots.outputRoot, 'legacy.txt');
    await fs.writeFile(absolutePath, 'original', 'utf8');
    const expectedHash = hash('original');

    await expect(
      resolver.resolveArtifactRef({
        destination: 'workspace',
        ownerUserId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        path: 'output/../secret.txt',
        sha256: expectedHash,
      }),
    ).rejects.toMatchObject({ code: 'PATH_ESCAPE' });

    await fs.writeFile(absolutePath, 'tampered', 'utf8');
    await expect(
      resolver.resolveArtifactRef({
        destination: 'workspace',
        ownerUserId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        path: 'output/legacy.txt',
        sha256: expectedHash,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_HASH_MISMATCH' });

    const outside = path.join(temporaryRoot, 'outside.txt');
    await fs.writeFile(outside, 'secret', 'utf8');
    await fs.symlink(outside, path.join(workspace.runtimeRoots.outputRoot, 'link.txt'));
    await expect(
      resolver.resolveArtifactRef({
        destination: 'workspace',
        ownerUserId: OWNER_ID,
        workflowId: WORKFLOW_ID,
        path: 'output/link.txt',
        sha256: hash('secret'),
      }),
    ).rejects.toMatchObject({ code: 'PATH_ESCAPE' });

    await expect(resolver.resolveArtifactRef({ destination: 'run', runId: RUN_ID, path: 'output/missing.txt' })).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_FOUND',
    });
    await expect(
      resolver.listArtifacts({
        destination: 'workspace',
        ownerUserId: OWNER_ID,
        workflowId: '64b2f0c1a2b3c4d5e6f70999',
      }),
    ).rejects.toMatchObject({ code: 'WORKSPACE_NOT_FOUND' });
  });
});
