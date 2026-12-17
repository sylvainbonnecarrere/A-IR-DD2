import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import mongoose from 'mongoose';
import { RunWorkspace, RunWorkspacePathEscapeError, isRunWorkspacePathEscapeError, RUN_WORKSPACE_SUBDIRS } from '../runWorkspace';
import { createStubAgentTurnEffectHandlers, stubToolCall } from '../stubAgentTurnEffectHandlers';
import { MongoWorkflowQueue } from '../MongoWorkflowQueue.service';
import { WorkflowRuntimeStore } from '../workflowRuntimeStore';
import { GenericWorkflowWorker } from '../GenericWorkflowWorker';
import { RunArtifact } from '../../../models/RunArtifact.model';
import { WorkflowRun } from '../../../models/WorkflowRun.model';
import { WorkflowRunEvent } from '../../../models/WorkflowRunEvent.model';
import { WorkflowQueueJob } from '../../../models/WorkflowQueueJob.model';
import { AgentTurnTrace } from '../../../models/AgentTurnTrace.model';
import { BUDGET, RUN_ID, WORKFLOW_ID } from './j10Persistence.fixtures';

const OTHER_RUN_ID = '64b2f0c1a2b3c4d5e6f70831';
const IDEMPOTENCY_KEY = 'cron:schedule-1:2026-12-08T10:00:00.000Z';

async function createRun(store: WorkflowRuntimeStore, runId = RUN_ID, idempotencyKey = IDEMPOTENCY_KEY) {
  return store.createRunAtomically({
    runId,
    workflowId: WORKFLOW_ID,
    ownerUserId: '64b2f0c1a2b3c4d5e6f70700',
    origin: 'cron',
    mode: 'production',
    executionLocus: 'server',
    idempotencyKey,
    triggerKey: 'schedule-1@2026-12-08T10:00:00.000Z',
    releaseId: '64b2f0c1a2b3c4d5e6f70810',
    budget: BUDGET,
    now: '2026-12-08T10:00:00.000Z',
  });
}

describe('US-J10-04 — RunWorkspace isolé par runId + chemins artefacts sûrs', () => {
  let storageRoot: string;
  let workspace: RunWorkspace;

  beforeAll(async () => {
    await Promise.all([
      RunArtifact.syncIndexes(),
      WorkflowRun.syncIndexes(),
      WorkflowRunEvent.syncIndexes(),
      WorkflowQueueJob.syncIndexes(),
      AgentTurnTrace.syncIndexes(),
    ]);
  });

  beforeEach(async () => {
    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'airdd2-j10-workspace-'));
    workspace = new RunWorkspace({ storageRoot });
  });

  afterEach(async () => {
    await fs.rm(storageRoot, { recursive: true, force: true });
  });

  it('deux runs concurrents ont des répertoires distincts avec les sous-répertoires ARC-1 (aucune collision)', async () => {
    const [dirA, dirB] = await Promise.all([workspace.ensureRunDir(RUN_ID), workspace.ensureRunDir(OTHER_RUN_ID)]);
    expect(dirA).not.toBe(dirB);
    expect(dirA).toBe(path.join(workspace.runsRoot, RUN_ID));
    expect(dirB).toBe(path.join(workspace.runsRoot, OTHER_RUN_ID));
    for (const dir of [dirA, dirB]) {
      for (const sub of RUN_WORKSPACE_SUBDIRS) {
        const stat = await fs.stat(path.join(dir, sub));
        expect(stat.isDirectory()).toBe(true);
      }
    }
  });

  it('résolveur : un chemin relatif valide est résolu sous le préfixe du run (résolu + path.sep)', async () => {
    await workspace.ensureRunDir(RUN_ID);
    const resolved = await workspace.resolveRunArtifactPath(RUN_ID, 'output/reports/result.json');
    expect(resolved).toBe(path.join(workspace.runDir(RUN_ID), 'output', 'reports', 'result.json'));
    expect(resolved.startsWith(workspace.runDir(RUN_ID) + path.sep)).toBe(true);
  });

  it.each([
    ['traversal ../../etc', '../../etc/passwd'],
    ['traversal ..%2f encodé', '..%2f..%2fetc%2fpasswd'],
    ['double encodage', 'output/%252e%252e/secret.txt'],
    ['double slash', 'output//secret.txt'],
    ['segment .. pur', 'output/../../secret.txt'],
    ['chemin absolu hors préfixe', '/etc/passwd'],
    ['octet NUL', 'output/\0evil.txt'],
    ['chemin vide', '   '],
    ['pourcentage malformé', 'output/%zz.txt'],
  ])('résolveur : rejet PATH_ESCAPE pour %s', async (_label, relativePath) => {
    await workspace.ensureRunDir(RUN_ID);
    await expect(workspace.resolveRunArtifactPath(RUN_ID, relativePath)).rejects.toMatchObject({
      name: 'RunWorkspacePathEscapeError',
      code: 'PATH_ESCAPE',
    });
    await expect(workspace.resolveRunArtifactPath(RUN_ID, relativePath)).rejects.toBeInstanceOf(RunWorkspacePathEscapeError);
  });

  it('résolveur : runId non ObjectId rejeté (anti-injection)', async () => {
    await expect(workspace.resolveRunArtifactPath('../../etc', 'output/x.txt')).rejects.toMatchObject({ code: 'PATH_ESCAPE' });
  });

  it('résolveur : symlink (fichier et répertoire) rejeté par lstat', async () => {
    await workspace.ensureRunDir(RUN_ID);
    const outside = path.join(storageRoot, 'secret.txt');
    await fs.writeFile(outside, 'secret', 'utf-8');
    await fs.symlink(outside, path.join(workspace.runDir(RUN_ID), 'output', 'link-file.txt'));
    await expect(workspace.resolveRunArtifactPath(RUN_ID, 'output/link-file.txt')).rejects.toMatchObject({ code: 'PATH_ESCAPE' });
    await fs.symlink(path.join(storageRoot), path.join(workspace.runDir(RUN_ID), 'output', 'link-dir'));
    await expect(workspace.resolveRunArtifactPath(RUN_ID, 'output/link-dir/evil.txt')).rejects.toMatchObject({ code: 'PATH_ESCAPE' });
  });

  it('artefact valide : round-trip writeArtifact -> readArtifact avec hash sha256 vérifié + métadonnées Mongo', async () => {
    await workspace.ensureRunDir(RUN_ID);
    const payload = '{"ok":true}';
    const written = await workspace.writeArtifact(RUN_ID, 'output/result.json', payload, 'application/json');
    const expectedHash = createHash('sha256').update(payload).digest('hex');
    expect(written.metadata.sha256).toBe(expectedHash);
    expect(written.metadata.sizeBytes).toBe(Buffer.byteLength(payload));
    expect(written.metadata.relativePath).toBe('output/result.json');
    expect(written.metadata.contentType).toBe('application/json');
    expect(written.ref).toMatchObject({
      path: 'output/result.json',
      sha256: expectedHash,
      mimeType: 'application/json',
      kind: 'json',
      size: Buffer.byteLength(payload),
      runId: RUN_ID,
      destination: 'run',
    });
    expect(await fs.readFile(written.absolutePath, 'utf-8')).toBe(payload);

    const listed = await workspace.listArtifacts(RUN_ID);
    expect(listed).toHaveLength(1);
    expect(listed[0].relativePath).toBe('output/result.json');
    expect(JSON.stringify(listed[0])).not.toContain(storageRoot);

    const read = await workspace.readArtifact(RUN_ID, 'output/result.json');
    expect(read.data.toString('utf-8')).toBe(payload);
    expect(read.metadata.sha256).toBe(expectedHash);
    expect(await RunArtifact.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(1);
  });

  it('intégrité : un fichier altéré après écriture est rejeté avec ARTIFACT_HASH_MISMATCH', async () => {
    await workspace.ensureRunDir(RUN_ID);
    const written = await workspace.writeArtifact(RUN_ID, 'output/result.json', 'original', 'application/json');
    await fs.writeFile(written.absolutePath, 'tampered', 'utf-8');
    await expect(workspace.readArtifact(RUN_ID, 'output/result.json')).rejects.toMatchObject({
      code: 'ARTIFACT_HASH_MISMATCH',
    });
  });

  it('taille maximale : refuse les écritures et lectures au-delà de la limite configurée', async () => {
    const bounded = new RunWorkspace({ storageRoot, maxArtifactBytes: 4 });
    await bounded.ensureRunDir(RUN_ID);
    await expect(bounded.writeArtifact(RUN_ID, 'output/large.txt', '12345', 'text/plain')).rejects.toMatchObject({
      code: 'ARTIFACT_TOO_LARGE',
    });
    const written = await bounded.writeArtifact(RUN_ID, 'output/large.txt', '1234', 'text/plain');
    await fs.writeFile(written.absolutePath, '12345', 'utf8');
    await expect(bounded.readArtifact(RUN_ID, 'output/large.txt')).rejects.toMatchObject({ code: 'ARTIFACT_TOO_LARGE' });
  });

  it('rétention : deleteRun supprime le répertoire du run ET ses métadonnées (artefacts supprimés avec le run)', async () => {
    await workspace.ensureRunDir(RUN_ID);
    await workspace.writeArtifact(RUN_ID, 'output/result.json', 'data', 'application/json');
    await workspace.deleteRun(RUN_ID);
    await expect(fs.stat(workspace.runDir(RUN_ID))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await RunArtifact.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
  });

  it('store : création du run crée le RunWorkspace ; deleteRunCascade supprime run + répertoire + artefacts', async () => {
    const store = new WorkflowRuntimeStore(new MongoWorkflowQueue({ leaseDurationMs: 60_000 }), workspace);
    const created = await createRun(store);
    expect(created.kind).toBe('created');
    const runDir = workspace.runDir(RUN_ID);
    expect((await fs.stat(runDir)).isDirectory()).toBe(true);
    await workspace.writeArtifact(RUN_ID, 'output/result.json', 'data', 'application/json');

    await store.deleteRunCascade(RUN_ID);
    expect(await WorkflowRun.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
    expect(await WorkflowRunEvent.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
    expect(await AgentTurnTrace.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
    expect(await WorkflowQueueJob.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
    expect(await RunArtifact.countDocuments({ runId: new mongoose.Types.ObjectId(RUN_ID) })).toBe(0);
    await expect(fs.stat(runDir)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('worker : reçoit le RunWorkspace à la création du run — répertoire garanti avant exécution du job', async () => {
    const queue = new MongoWorkflowQueue({ leaseDurationMs: 60_000 });
    const store = new WorkflowRuntimeStore(queue, workspace);
    await createRun(store);
    await fs.rm(workspace.runDir(RUN_ID), { recursive: true, force: true });

    const worker = new GenericWorkflowWorker({
      workerId: 'worker-workspace-test',
      queue,
      store,
      workspace,
      pollIntervalMs: 10,
      heartbeatIntervalMs: 10_000,
      // run de production du fixture : une fabrique réelle/stub doit être injectée
      // (garde-fou fail-closed : stub par défaut interdit en production)
      effectHandlersFactory: () => createStubAgentTurnEffectHandlers(),
      now: () => new Date(),
    });
    const claimed = await queue.claim(worker.id, { now: new Date() });
    expect(claimed).not.toBeNull();
    await worker.processJob(claimed as NonNullable<typeof claimed>);

    const runDir = workspace.runDir(RUN_ID);
    expect((await fs.stat(runDir)).isDirectory()).toBe(true);
    const run = await WorkflowRun.findOne({ runId: new mongoose.Types.ObjectId(RUN_ID) });
    expect(run?.status).toBe('completed');
  });

  it('stub run_tool : écrit via le résolveur (artefact + référence relative), reste borné', async () => {
    await workspace.ensureRunDir(RUN_ID);
    const stub = createStubAgentTurnEffectHandlers({ runId: RUN_ID, workspace });
    const result = (await stub.handlers.runTool({ kind: 'run_tool', toolCall: stubToolCall('tc-1') })) as {
      toolCallId: string;
      status: string;
      output: Record<string, unknown>;
    };
    expect(result.status).toBe('success');
    expect(result.output.artifact).toBe('output/run_tool/tc-1.json');
    const artifact = await workspace.findArtifact(RUN_ID, 'output/run_tool/tc-1.json');
    expect(artifact).not.toBeNull();
    expect((await fs.stat(path.join(workspace.runDir(RUN_ID), 'output', 'run_tool', 'tc-1.json'))).isFile()).toBe(true);
  });

  it("stub run_tool : toolCallId malveillant (../) → PATH_ESCAPE borné en résultat d'erreur, aucune écriture hors du run", async () => {
    await workspace.ensureRunDir(RUN_ID);
    const stub = createStubAgentTurnEffectHandlers({ runId: RUN_ID, workspace });
    const result = (await stub.handlers.runTool({ kind: 'run_tool', toolCall: stubToolCall('../../../../evil') })) as {
      status: string;
      output: Record<string, unknown>;
    };
    expect(result.status).toBe('error');
    expect(result.output.code).toBe('PATH_ESCAPE');
    await expect(fs.stat(path.join(storageRoot, 'evil.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(isRunWorkspacePathEscapeError(new RunWorkspacePathEscapeError(RUN_ID, '../x', 'test'))).toBe(true);
  });
});
