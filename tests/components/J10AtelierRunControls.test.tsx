/**
 * Tests US-J10-11 (partie A) — contrôles de run J10 de l'Atelier :
 * - bouton « Lancer » visible en Atelier uniquement (jamais en Supervision read-only) ;
 * - createRun 201 → overlay bascule sur le run ; retry après erreur réutilise la même
 *   clé d'idempotence → 200 + même runId (idempotent) ;
 * - Annuler 200 / 409 RUN_ALREADY_TERMINAL affiché ; Rejouer 201 (nouveau runId) / 409 affiché ;
 * - badge live `waiting_human` ; historique cliquable → vue Supervision du run (release
 *   portée par le run) + artefacts en lecture seule.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { J10AtelierRunControls } from '../../components/workflow/J10AtelierRunControls';
import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import type { RuntimeEventEnvelope } from '../../types/runtimeEvent.generated';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    createRun: jest.fn(),
    cancelRun: jest.fn(),
    replayRun: jest.fn(),
    listWorkflowRuns: jest.fn(),
    getRun: jest.fn(),
    listRunArtifacts: jest.fn(),
    listWorkspaceArtifacts: jest.fn(),
    downloadRunArtifact: jest.fn(),
    downloadWorkspaceArtifact: jest.fn(),
  },
}));

// US-J10-22 (B3) : vocabulaire i18n — le composant passe par useLocalization.
jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string | Record<string, string | number>) => (typeof fallback === 'string' ? fallback : key),
  }),
}));

const mockDesignState = {
  currentWorkflowId: 'wf-1' as string | null,
};

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: typeof mockDesignState) => unknown) => (selector ? selector(mockDesignState) : mockDesignState),
}));

const WORKFLOW_ID = 'wf-1';
const RUN_ID = '64b2f0c1a2b3c4d5e6f70111';
const RUN_ID_2 = '64b2f0c1a2b3c4d5e6f70222';
const WORKSPACE_ID = '507f1f77bcf86cd799439011';

const mockedService = j10RuntimeService as unknown as {
  createRun: jest.Mock;
  cancelRun: jest.Mock;
  replayRun: jest.Mock;
  listWorkflowRuns: jest.Mock;
  getRun: jest.Mock;
  listRunArtifacts: jest.Mock;
  listWorkspaceArtifacts: jest.Mock;
  downloadRunArtifact: jest.Mock;
  downloadWorkspaceArtifact: jest.Mock;
};

const runEvent = (runId: string, seq: number, payload: Record<string, unknown>): RuntimeEventEnvelope => ({
  id: `evt-${runId}-${seq}`,
  type: 'run:progressed',
  version: 1,
  aggregateType: 'run',
  aggregateId: runId,
  workspaceId: WORKSPACE_ID,
  occurredAt: '2026-12-11T00:00:00.000Z',
  payload: { seq, ...payload },
});

const sampleRun = (overrides: Record<string, unknown> = {}) => ({
  runId: RUN_ID,
  workflowId: WORKFLOW_ID,
  releaseId: '64b2f0c1a2b3c4d5e6f70833',
  draftRevision: 'rev-1',
  origin: 'interactive_test',
  triggerKey: null,
  mode: 'interactive',
  status: 'completed',
  seq: 3,
  queuedAt: '2026-12-11T00:00:00.000Z',
  startedAt: '2026-12-11T00:00:01.000Z',
  finishedAt: '2026-12-11T00:00:02.000Z',
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:02.000Z',
  lastEvent: null,
  ...overrides,
});

describe("J10AtelierRunControls (US-J10-11 — partie A : run manuel dans l'Atelier)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useCanvasViewStore.getState().reset();
    useJ10RunOverlayStore.getState().resetAll();
    useCanvasViewStore.getState().setViewMode('atelier');
    mockedService.getRun.mockResolvedValue({ ok: true, data: { events: [] } });
    mockedService.listWorkflowRuns.mockResolvedValue({ ok: true, data: { runs: [], limit: 20, nextCursor: null } });
    mockedService.listRunArtifacts.mockResolvedValue({ ok: true, data: { runId: RUN_ID, artifacts: [] } });
    mockedService.listWorkspaceArtifacts.mockResolvedValue({
      ok: true,
      data: { workflowId: WORKFLOW_ID, destination: 'workspace', artifacts: [] },
    });
  });

  it('bouton « Lancer » visible en Atelier, absent en Supervision read-only', () => {
    const { unmount } = render(<J10AtelierRunControls />);
    expect(screen.getByTestId('j10-launch-button')).toBeTruthy();
    unmount();

    useCanvasViewStore.getState().setViewMode('supervision');
    render(<J10AtelierRunControls />);
    // Supervision read-only : aucun bouton d'action (Lancer/Annuler/Rejouer), historique seul reste.
    expect(screen.queryByTestId('j10-launch-button')).toBeNull();
    expect(screen.queryByTestId('j10-cancel-button')).toBeNull();
    expect(screen.queryByTestId('j10-replay-button')).toBeNull();
    expect(screen.getByTestId('j10-runs-history-toggle')).toBeTruthy();
  });

  it('Lancer → createRun 201 avec idempotencyKey → overlay bascule sur le run actif', async () => {
    mockedService.createRun.mockResolvedValue({ ok: true, data: { runId: RUN_ID, status: 'queued', replayed: false } });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-launch-button'));

    await waitFor(() => expect(mockedService.createRun).toHaveBeenCalledTimes(1));
    expect(mockedService.createRun.mock.calls[0][0]).toBe(WORKFLOW_ID);
    expect(typeof mockedService.createRun.mock.calls[0][1].idempotencyKey).toBe('string');
    await waitFor(() => expect(useJ10RunOverlayStore.getState().activeRunId).toBe(RUN_ID));
    expect(mockedService.getRun).toHaveBeenCalledWith(RUN_ID);
  });

  it("retry après échec réutilise la même clé d'idempotence → 200 + même runId (idempotent)", async () => {
    mockedService.createRun
      .mockResolvedValueOnce({ ok: false, kind: 'error', status: 500, message: 'réseau' })
      .mockResolvedValueOnce({ ok: true, data: { runId: RUN_ID, status: 'queued', replayed: true } });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-launch-button'));
    await waitFor(() => expect(mockedService.createRun).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('j10-launch-button'));
    await waitFor(() => expect(mockedService.createRun).toHaveBeenCalledTimes(2));

    // Même clé d'idempotence sur le retry → le serveur rejoue le même run (200 replayed).
    expect(mockedService.createRun.mock.calls[1][1].idempotencyKey).toBe(mockedService.createRun.mock.calls[0][1].idempotencyKey);
    await waitFor(() => expect(useJ10RunOverlayStore.getState().activeRunId).toBe(RUN_ID));
  });

  it('createRun en erreur → message affiché, overlay inchangé', async () => {
    mockedService.createRun.mockResolvedValue({
      ok: false,
      kind: 'forbidden',
      status: 403,
      code: 'WORKFLOW_FORBIDDEN',
      message: 'autre propriétaire',
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-launch-button'));

    await waitFor(() => expect(screen.getByTestId('j10-run-action-error').textContent).toContain('WORKFLOW_FORBIDDEN'));
    expect(useJ10RunOverlayStore.getState().activeRunId).toBeNull();
  });

  it('run actif waiting_human → badge live + bouton Annuler ; Annuler 200 → reconstitution', async () => {
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent(runEvent(RUN_ID, 1, { status: 'waiting_human', nodeId: 'n-1' }));
    mockedService.cancelRun.mockResolvedValue({ ok: true, data: { runId: RUN_ID, status: 'cancelled' } });
    render(<J10AtelierRunControls />);

    expect(screen.getByTestId('j10-active-run-status').getAttribute('data-status')).toBe('waiting_human');
    expect(screen.getByTestId('j10-active-run-status').textContent).toBe('Attente humaine');

    fireEvent.click(screen.getByTestId('j10-cancel-button'));
    await waitFor(() => expect(mockedService.cancelRun).toHaveBeenCalledWith(RUN_ID));
    await waitFor(() => expect(mockedService.getRun).toHaveBeenCalledWith(RUN_ID));
  });

  it('Annuler → 409 RUN_ALREADY_TERMINAL affiché', async () => {
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent(runEvent(RUN_ID, 1, { status: 'running' }));
    mockedService.cancelRun.mockResolvedValue({
      ok: false,
      kind: 'conflict',
      status: 409,
      code: 'RUN_ALREADY_TERMINAL',
      message: 'déjà terminal',
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-cancel-button'));
    await waitFor(() => expect(screen.getByTestId('j10-run-action-error').textContent).toContain('RUN_ALREADY_TERMINAL'));
  });

  it('run terminal → bouton Rejouer ; Rejouer 201 → nouveau runId activé ; 409 RUN_NOT_TERMINAL affiché', async () => {
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent(runEvent(RUN_ID, 1, { status: 'completed' }));
    mockedService.replayRun.mockResolvedValue({ ok: true, data: { runId: RUN_ID_2, status: 'queued' } });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-replay-button'));
    await waitFor(() => expect(mockedService.replayRun).toHaveBeenCalledWith(RUN_ID));
    await waitFor(() => expect(useJ10RunOverlayStore.getState().activeRunId).toBe(RUN_ID_2));
  });

  it('Rejouer → 409 RUN_NOT_TERMINAL affiché', async () => {
    useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
    useJ10RunOverlayStore.getState().applyEvent(runEvent(RUN_ID, 1, { status: 'completed' }));
    mockedService.replayRun.mockResolvedValue({
      ok: false,
      kind: 'conflict',
      status: 409,
      code: 'RUN_NOT_TERMINAL',
      message: 'run non terminal',
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-replay-button'));
    await waitFor(() => expect(screen.getByTestId('j10-run-action-error').textContent).toContain('RUN_NOT_TERMINAL'));
  });

  it('historique : liste des runs → clic → vue Supervision du run (release portée) + artefacts relatifs', async () => {
    mockedService.listWorkflowRuns.mockResolvedValue({
      ok: true,
      data: { runs: [sampleRun()], limit: 20, nextCursor: null },
    });
    mockedService.listRunArtifacts.mockResolvedValue({
      ok: true,
      data: {
        runId: RUN_ID,
        artifacts: [{ relativePath: 'output/nodes/n-1/result.json', sha256: 'abc', contentType: 'application/json', sizeBytes: 12 }],
      },
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-runs-history-toggle'));
    await waitFor(() => expect(mockedService.listWorkflowRuns).toHaveBeenCalledWith(WORKFLOW_ID, { limit: 20 }));

    const item = await screen.findByTestId(`j10-run-history-item-${RUN_ID}`);
    fireEvent.click(item);

    await waitFor(() => expect(useJ10RunOverlayStore.getState().activeRunId).toBe(RUN_ID));
    // Vue Supervision de CE run : release portée par le run (#26), read-only.
    expect(useCanvasViewStore.getState().viewMode).toBe('supervision');
    expect(useCanvasViewStore.getState().activeReleaseId).toBe('64b2f0c1a2b3c4d5e6f70833');
    await waitFor(() => expect(mockedService.listRunArtifacts).toHaveBeenCalledWith(RUN_ID));
    const artifacts = await screen.findByTestId('j10-run-artifacts');
    expect(artifacts.textContent).toContain('output/nodes/n-1/result.json');
    expect(artifacts.textContent).toContain('application/json');
    expect(artifacts.textContent).toContain('12 B');
    expect(artifacts.textContent).toContain('abc');
    expect(screen.getByTestId('j10-artifact-abc')).toBeTruthy();
  });

  it('historique : affiche les trois destinations et remonte un échec d’intégrité au téléchargement', async () => {
    const hash = 'a'.repeat(64);
    const runArtifact = {
      path: 'output/result.json',
      sha256: hash,
      mimeType: 'application/json',
      kind: 'json',
      size: 12,
      destination: 'run',
    };
    const workspaceArtifact = { ...runArtifact, path: `output/artifacts/${hash}`, destination: 'workspace' };
    const catalogArtifact = { ...workspaceArtifact, destination: 'catalog' };
    mockedService.listWorkflowRuns.mockResolvedValue({
      ok: true,
      data: { runs: [sampleRun()], limit: 20, nextCursor: null },
    });
    mockedService.listRunArtifacts.mockResolvedValue({ ok: true, data: { runId: RUN_ID, artifacts: [runArtifact] } });
    mockedService.listWorkspaceArtifacts.mockImplementation((_workflowId: string, destination: string) =>
      Promise.resolve({
        ok: true,
        data: {
          workflowId: WORKFLOW_ID,
          destination,
          artifacts: destination === 'workspace' ? [workspaceArtifact] : [catalogArtifact],
        },
      }),
    );
    mockedService.downloadWorkspaceArtifact.mockResolvedValue({
      ok: false,
      kind: 'conflict',
      status: 409,
      code: 'ARTIFACT_HASH_MISMATCH',
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-runs-history-toggle'));
    fireEvent.click(await screen.findByTestId(`j10-run-history-item-${RUN_ID}`));
    const artifacts = await screen.findByTestId('j10-run-artifacts');
    expect(artifacts.textContent).toContain('run');
    expect(artifacts.textContent).toContain('workspace');
    expect(artifacts.textContent).toContain('catalog');
    expect(screen.getAllByTestId(`j10-artifact-${hash.slice(0, 8)}`)).toHaveLength(3);

    const downloadButtons = screen.getAllByRole('button', { name: 'Télécharger l’artefact' });
    fireEvent.click(downloadButtons[1]);
    await waitFor(() => expect(mockedService.downloadWorkspaceArtifact).toHaveBeenCalledWith(WORKFLOW_ID, workspaceArtifact));
    await waitFor(() => expect(screen.getByTestId('j10-run-action-error').textContent).toContain('ARTIFACT_HASH_MISMATCH'));
  });

  it("historique : une erreur workspace ou catalogue n'est pas masquée par la liste du run", async () => {
    mockedService.listWorkflowRuns.mockResolvedValue({
      ok: true,
      data: { runs: [sampleRun()], limit: 20, nextCursor: null },
    });
    mockedService.listWorkspaceArtifacts.mockResolvedValue({
      ok: false,
      kind: 'not-found',
      status: 404,
      code: 'WORKSPACE_NOT_FOUND',
    });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-runs-history-toggle'));
    fireEvent.click(await screen.findByTestId(`j10-run-history-item-${RUN_ID}`));

    await waitFor(() => expect(screen.getByTestId('j10-run-action-error').textContent).toContain('WORKSPACE_NOT_FOUND'));
  });

  it('historique : erreur API (401/403) affichée dans le panneau', async () => {
    mockedService.listWorkflowRuns.mockResolvedValue({ ok: false, kind: 'unauthorized', status: 401, code: 'UNAUTHORIZED' });
    render(<J10AtelierRunControls />);

    fireEvent.click(screen.getByTestId('j10-runs-history-toggle'));
    await waitFor(() => expect(screen.getByTestId('j10-runs-history-error').textContent).toContain('unauthorized'));
  });
});
