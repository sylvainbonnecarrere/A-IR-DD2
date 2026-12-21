/**
 * Tests US-EZIM-G2-01 — panneau de supervision fidèle d'un run historique :
 * - badge release : « active » quand run.releaseId = deployment.activeReleaseId,
 *   « historique » avec hash court sinon, « brouillon » pour un run interactif ;
 * - section repliable « Détail par nœud » (règle A2 — dans le flux, pas d'overlay) ;
 * - bloc par nœud : nom, état, durée, tokens/coût, erreur lisible ;
 * - artefacts par nœud affichés avec chemin relatif + hash court.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { J10RunSupervisionPanel } from '../../components/workflow/J10RunSupervisionPanel';
import { j10RuntimeService } from '../../services/j10RuntimeService';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    getRun: jest.fn(),
    getRunTrace: jest.fn(),
    getDeployment: jest.fn(),
    listRunArtifacts: jest.fn(),
    replayRun: jest.fn(),
    submitHumanInput: jest.fn(),
  },
}));

jest.mock('../../stores/useJ10RunOverlayStore', () => ({
  useJ10RunOverlayStore: {
    getState: () => ({ setActiveRunId: jest.fn() }),
  },
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotificationsOptional: () => ({ addNotification: jest.fn() }),
}));

jest.mock('../../hooks/useLocalization', () => {
  const t = (key: string, fallbackOrParams?: string | Record<string, string | number>, params?: Record<string, string | number>) => {
    let fallback: string | undefined;
    let interp: Record<string, string | number> = {};
    if (typeof fallbackOrParams === 'string') {
      fallback = fallbackOrParams;
      interp = params ?? {};
    } else if (fallbackOrParams && typeof fallbackOrParams === 'object') {
      interp = fallbackOrParams;
    }
    let result = fallback ?? key;
    for (const [k, v] of Object.entries(interp)) {
      result = result.replace(`{${k}}`, String(v));
    }
    return result;
  };
  return { useLocalization: () => ({ t }) };
});

const mockedService = j10RuntimeService as unknown as {
  getRun: jest.Mock;
  getRunTrace: jest.Mock;
  getDeployment: jest.Mock;
  listRunArtifacts: jest.Mock;
  replayRun: jest.Mock;
  submitHumanInput: jest.Mock;
};

const RUN_ID = '64b2f0c1a2b3c4d5e6f70111';
const WORKFLOW_ID = '64b2f0c1a2b3c4d5e6f70800';
const RELEASE_ID = '64b2f0c1a2b3c4d5e6f70833';
const ACTIVE_RELEASE_ID = '64b2f0c1a2b3c4d5e6f70844';

const frozenRelease = {
  releaseId: RELEASE_ID,
  workflowId: WORKFLOW_ID,
  version: 3,
  contentHash: 'a'.repeat(64),
  createdAt: '2026-12-18T10:00:00.000Z',
  snapshot: {
    nodes: [
      { nodeId: 'node-1', name: 'Mon Nœud Agent', kind: 'agent' },
      { nodeId: 'node-2', name: 'Trigger CRON', kind: 'trigger' },
    ],
    edges: [],
  },
};

function mockRunDetail(overrides: Record<string, unknown> = {}) {
  mockedService.getRun.mockResolvedValue({
    ok: true,
    data: {
      runId: RUN_ID,
      workflowId: WORKFLOW_ID,
      status: 'failed',
      mode: 'production',
      origin: 'cron',
      seq: 5,
      releaseId: RELEASE_ID,
      release: frozenRelease,
      events: [],
      transcript: [],
      trace: [],
      ...overrides,
    },
  });
}

function mockTrace(nodes: unknown[] = []) {
  mockedService.getRunTrace.mockResolvedValue({
    ok: true,
    data: { runId: RUN_ID, status: 'failed', seq: 5, trace: [], events: [], transcript: [], nodes },
  });
}

function mockDeployment(activeReleaseId: string | null = ACTIVE_RELEASE_ID) {
  mockedService.getDeployment.mockResolvedValue({
    ok: true,
    data: {
      deployment: {
        deploymentId: 'dep-1',
        workflowId: WORKFLOW_ID,
        status: 'active',
        activeReleaseId,
        maxConcurrentRuns: 3,
        killSwitch: false,
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
      acceptsNewTriggers: true,
      audit: [],
    },
  });
}

function mockArtifacts(artifacts: unknown[] = []) {
  mockedService.listRunArtifacts.mockResolvedValue({ ok: true, data: { runId: RUN_ID, artifacts } });
}

describe('US-EZIM-G2-01 — J10RunSupervisionPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('badge « release active » quand run.releaseId = deployment.activeReleaseId', async () => {
    mockRunDetail({ releaseId: ACTIVE_RELEASE_ID, release: { ...frozenRelease, releaseId: ACTIVE_RELEASE_ID } });
    mockTrace([]);
    mockDeployment(ACTIVE_RELEASE_ID);
    mockArtifacts([]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId('j10-run-release-badge')).toHaveTextContent('release active');
    });
    expect(screen.getByTestId('j10-run-release-badge')).toHaveAttribute('data-release-tone', 'cyan');
  });

  it('badge « release <hash> (historique) » quand run.releaseId ≠ activeReleaseId', async () => {
    mockRunDetail();
    mockTrace([]);
    mockDeployment(ACTIVE_RELEASE_ID); // différent de RELEASE_ID
    mockArtifacts([]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      const badge = screen.getByTestId('j10-run-release-badge');
      expect(badge).toHaveTextContent('release aaaaaaaa (historique)');
    });
    expect(screen.getByTestId('j10-run-release-badge')).toHaveAttribute('data-release-tone', 'amber');
  });

  it('badge « brouillon » pour un run interactif sans release', async () => {
    mockRunDetail({ releaseId: null, release: null });
    mockTrace([]);
    mockDeployment(null);
    mockArtifacts([]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId('j10-run-release-badge')).toHaveTextContent('Run interactif (brouillon)');
    });
    expect(screen.getByTestId('j10-run-release-badge')).toHaveAttribute('data-release-tone', 'slate');
  });

  it('section nœuds repliable : dépli → bloc par nœud avec état, durée, erreur', async () => {
    mockRunDetail();
    mockTrace([
      {
        nodeId: 'node-1',
        status: 'failed',
        durationMs: 2000,
        tokensIn: 100,
        tokensOut: 50,
        costUsd: 0.001,
        error: { message: 'échec du nœud', errorClass: 'unknown' },
        lastSeq: 5,
      },
    ]);
    mockDeployment(ACTIVE_RELEASE_ID);
    mockArtifacts([]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    // Attendre la fin du chargement.
    await waitFor(() => {
      expect(screen.getByTestId('j10-run-nodes-toggle')).toBeInTheDocument();
    });

    // Section repliée par défaut.
    expect(screen.queryByTestId('j10-run-nodes-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('j10-run-nodes-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('j10-run-nodes-panel')).toBeInTheDocument();
    });
    expect(screen.getByTestId('j10-run-node-node-1')).toBeInTheDocument();
    expect(screen.getByTestId('j10-run-node-status-node-1')).toHaveTextContent('échoué');
    expect(screen.getByTestId('j10-run-node-error-node-1')).toHaveTextContent('échec du nœud');
    expect(screen.getByText('Mon Nœud Agent')).toBeInTheDocument();
  });

  it('artefacts par nœud affichés avec chemin relatif + hash court', async () => {
    mockRunDetail();
    mockTrace([
      {
        nodeId: 'node-1',
        status: 'completed',
        durationMs: 1500,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        error: null,
        lastSeq: 3,
      },
    ]);
    mockDeployment(ACTIVE_RELEASE_ID);
    mockArtifacts([
      {
        path: 'output/nodes/node-1/result.json',
        sha256: 'b'.repeat(64),
        mimeType: 'application/json',
        kind: 'json',
        size: 1024,
      },
    ]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    // Attendre la fin du chargement.
    await waitFor(() => {
      expect(screen.getByTestId('j10-run-nodes-toggle')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('j10-run-nodes-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('j10-run-node-artifact-node-1-bbbbbbbb')).toBeInTheDocument();
    });
    expect(screen.getByText('output/nodes/node-1/result.json')).toBeInTheDocument();
  });

  it('affiche une erreur lisible si getRun échoue', async () => {
    mockedService.getRun.mockResolvedValue({ ok: false, kind: 'not-found', code: 'RUN_NOT_FOUND' });
    mockTrace([]);
    mockDeployment(null);
    mockArtifacts([]);

    render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

    await waitFor(() => {
      expect(screen.getByTestId('j10-run-supervision-panel')).toHaveTextContent('not-found');
    });
  });

  describe("US-EZIM-G2-02 — bouton « Rejouer à l'identique »", () => {
    beforeEach(() => {
      mockedService.replayRun.mockResolvedValue({
        ok: true,
        data: { runId: '64b2f0c1a2b3c4d5e6f70999', replayOf: RUN_ID, releaseId: RELEASE_ID, status: 'queued', replayed: false },
      });
    });

    it('bouton présent sur un run historique (release non active)', async () => {
      mockRunDetail(); // releaseId = RELEASE_ID
      mockTrace([]);
      mockDeployment(ACTIVE_RELEASE_ID); // différent → run historique
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId(`j10-run-replay-identical-${RUN_ID}`)).toBeInTheDocument();
      });
    });

    it('bouton absent sur un run avec la release active', async () => {
      mockRunDetail({ releaseId: ACTIVE_RELEASE_ID, release: { ...frozenRelease, releaseId: ACTIVE_RELEASE_ID } });
      mockTrace([]);
      mockDeployment(ACTIVE_RELEASE_ID); // même → run avec release active
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-release-badge')).toHaveTextContent('release active');
      });
      expect(screen.queryByTestId(`j10-run-replay-identical-${RUN_ID}`)).not.toBeInTheDocument();
    });

    it('bouton absent pour un run interactif (pas de release)', async () => {
      mockRunDetail({ releaseId: null, release: null });
      mockTrace([]);
      mockDeployment(null);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-release-badge')).toHaveTextContent('Run interactif (brouillon)');
      });
      expect(screen.queryByTestId(`j10-run-replay-identical-${RUN_ID}`)).not.toBeInTheDocument();
    });

    it('clic → replayRun → badge « rejoué de » affiché', async () => {
      mockRunDetail();
      mockTrace([]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId(`j10-run-replay-identical-${RUN_ID}`)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId(`j10-run-replay-identical-${RUN_ID}`));

      await waitFor(() => {
        expect(mockedService.replayRun).toHaveBeenCalledWith(RUN_ID);
      });
      await waitFor(() => {
        expect(screen.getByTestId('j10-run-replayed-from-badge')).toBeInTheDocument();
      });
    });

    it('erreur replay affichée lisiblement', async () => {
      mockedService.replayRun.mockResolvedValue({ ok: false, kind: 'conflict', code: 'RELEASE_NOT_FOUND' });
      mockRunDetail();
      mockTrace([]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId(`j10-run-replay-identical-${RUN_ID}`)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId(`j10-run-replay-identical-${RUN_ID}`));

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-supervision-panel')).toHaveTextContent('RELEASE_NOT_FOUND');
      });
    });
  });

  describe('US-EZIM-G2-03 — waiting_human par stepId', () => {
    const STEP_ID = 'step-validate-001';
    const TOOL_CALL_ID = '64b2f0c1a2b3c4d5e6f70999';

    function mockTraceWithPendingHuman(steps: unknown[] = []) {
      mockedService.getRunTrace.mockResolvedValue({
        ok: true,
        data: {
          runId: RUN_ID,
          status: 'waiting_human',
          seq: 5,
          trace: [],
          events: [],
          transcript: [],
          nodes: [],
          pendingHumanSteps: steps,
        },
      });
    }

    beforeEach(() => {
      mockedService.submitHumanInput = jest.fn().mockResolvedValue({
        ok: true,
        data: { runId: RUN_ID, status: 'running', seq: 6, replayed: false },
      });
    });

    it('section « Attente humaine » visible quand run.status = waiting_human et pendingHumanSteps présent', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([
        { stepId: STEP_ID, nodeId: 'node-1', toolCallId: TOOL_CALL_ID, occurredAt: '2026-12-18T10:00:00.000Z' },
      ]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-section')).toBeInTheDocument();
      });
      expect(screen.getByTestId('j10-run-human-toggle')).toBeInTheDocument();
    });

    it('section absente quand run.status ≠ waiting_human', async () => {
      mockRunDetail({ status: 'completed' });
      mockTraceWithPendingHuman([]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-supervision-panel')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('j10-run-human-section')).not.toBeInTheDocument();
    });

    it('section absente quand pendingHumanSteps est vide', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-supervision-panel')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('j10-run-human-section')).not.toBeInTheDocument();
    });

    it('dépli → formulaire par stepId avec textarea + boutons Approuver/Rejeter', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([
        { stepId: STEP_ID, nodeId: 'node-1', toolCallId: TOOL_CALL_ID, occurredAt: '2026-12-18T10:00:00.000Z' },
      ]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-toggle')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('j10-run-human-toggle'));

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-panel')).toBeInTheDocument();
      });
      expect(screen.getByTestId(`j10-human-step-${STEP_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId(`j10-human-input-${STEP_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId(`j10-human-approve-${STEP_ID}`)).toBeInTheDocument();
      expect(screen.getByTestId(`j10-human-reject-${STEP_ID}`)).toBeInTheDocument();
    });

    it('clic Approuver → submitHumanInput avec stepId + decision approve', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([
        { stepId: STEP_ID, nodeId: 'node-1', toolCallId: TOOL_CALL_ID, occurredAt: '2026-12-18T10:00:00.000Z' },
      ]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-toggle')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('j10-run-human-toggle'));

      await waitFor(() => {
        expect(screen.getByTestId(`j10-human-approve-${STEP_ID}`)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId(`j10-human-approve-${STEP_ID}`));

      await waitFor(() => {
        expect(mockedService.submitHumanInput).toHaveBeenCalledWith(RUN_ID, {
          decision: 'approve',
          stepId: STEP_ID,
          toolCallId: TOOL_CALL_ID,
        });
      });
    });

    it('clic Rejeter → submitHumanInput avec stepId + decision reject', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([
        { stepId: STEP_ID, nodeId: 'node-1', toolCallId: TOOL_CALL_ID, occurredAt: '2026-12-18T10:00:00.000Z' },
      ]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-toggle')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('j10-run-human-toggle'));

      await waitFor(() => {
        expect(screen.getByTestId(`j10-human-reject-${STEP_ID}`)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId(`j10-human-reject-${STEP_ID}`));

      await waitFor(() => {
        expect(mockedService.submitHumanInput).toHaveBeenCalledWith(RUN_ID, {
          decision: 'reject',
          stepId: STEP_ID,
          toolCallId: TOOL_CALL_ID,
        });
      });
    });

    it('saisie dans textarea → input passé à submitHumanInput', async () => {
      mockRunDetail({ status: 'waiting_human' });
      mockTraceWithPendingHuman([
        { stepId: STEP_ID, nodeId: 'node-1', toolCallId: TOOL_CALL_ID, occurredAt: '2026-12-18T10:00:00.000Z' },
      ]);
      mockDeployment(ACTIVE_RELEASE_ID);
      mockArtifacts([]);

      render(<J10RunSupervisionPanel runId={RUN_ID} workflowId={WORKFLOW_ID} />);

      await waitFor(() => {
        expect(screen.getByTestId('j10-run-human-toggle')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('j10-run-human-toggle'));

      await waitFor(() => {
        expect(screen.getByTestId(`j10-human-input-${STEP_ID}`)).toBeInTheDocument();
      });

      fireEvent.change(screen.getByTestId(`j10-human-input-${STEP_ID}`), {
        target: { value: 'Mon commentaire humain' },
      });
      fireEvent.click(screen.getByTestId(`j10-human-approve-${STEP_ID}`));

      await waitFor(() => {
        expect(mockedService.submitHumanInput).toHaveBeenCalledWith(RUN_ID, {
          decision: 'approve',
          stepId: STEP_ID,
          toolCallId: TOOL_CALL_ID,
          input: 'Mon commentaire humain',
        });
      });
    });
  });
});
