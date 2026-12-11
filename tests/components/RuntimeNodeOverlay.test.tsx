import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import RuntimeNodeOverlay from '../../components/workflow/RuntimeNodeOverlay';
import { useJ10RunOverlayStore } from '../../stores/useJ10RunOverlayStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';
import type { RuntimeEventEnvelope } from '../../types/runtimeEvent.generated';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    submitHumanInput: jest.fn(),
    getRun: jest.fn(),
  },
}));

const WORKSPACE_ID = '507f1f77bcf86cd799439011';
const RUN_ID = 'run-1';
const NODE_ID = 'node-1';

const progressedEvent = (seq: number, payload: Record<string, unknown>): RuntimeEventEnvelope => ({
  id: `evt-${RUN_ID}-${seq}`,
  type: 'run:progressed',
  version: 1,
  aggregateType: 'run',
  aggregateId: RUN_ID,
  workspaceId: WORKSPACE_ID,
  occurredAt: '2026-12-10T00:00:00.000Z',
  payload: { seq, ...payload },
});

const mockedService = j10RuntimeService as unknown as {
  submitHumanInput: jest.Mock;
  getRun: jest.Mock;
};

function seedNode(payload: Record<string, unknown>, seq = 1): void {
  useJ10RunOverlayStore.getState().resetAll();
  useJ10RunOverlayStore.getState().setActiveRunId(RUN_ID);
  useJ10RunOverlayStore.getState().applyEvent(progressedEvent(seq, { nodeId: NODE_ID, ...payload }));
}

describe('RuntimeNodeOverlay (US-J10-10 — badges par état + action waiting_human, hors V2AgentNode)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useJ10RunOverlayStore.getState().resetAll();
    mockedService.getRun.mockResolvedValue({ ok: true, data: { events: [] } });
  });

  it('rend null sans run actif / sans event pour le nœud', () => {
    const { container } = render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(container.firstChild).toBeNull();
    seedNode({ status: 'running' }, 1);
    useJ10RunOverlayStore.getState().setActiveRunId(null);
    const { container: c2 } = render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(c2.firstChild).toBeNull();
  });

  it('badge running + stage courant', () => {
    seedNode({ status: 'running', stage: 'llm:turn' });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(screen.getByTestId(`runtime-node-status-${NODE_ID}`).textContent).toBe('En cours');
    expect(screen.getByTestId(`runtime-node-overlay-${NODE_ID}`).textContent).toContain('llm:turn');
    expect(screen.queryByTestId(`runtime-node-decide-${NODE_ID}`)).toBeNull();
  });

  it('badge failed + errorCode affiché (payload whitelisté)', () => {
    seedNode({ status: 'failed', errorCode: 'tool', message: 'échec outil' });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(screen.getByTestId(`runtime-node-status-${NODE_ID}`).textContent).toBe('Échoué');
    expect(screen.getByTestId(`runtime-node-error-${NODE_ID}`).textContent).toBe('tool');
  });

  it('badge completed', () => {
    seedNode({ status: 'completed' });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(screen.getByTestId(`runtime-node-status-${NODE_ID}`).textContent).toBe('Terminé');
  });

  it('waiting_human : badge mis en évidence + bouton Décider ouvre le panneau', () => {
    seedNode({ status: 'waiting_human', message: 'Approuver send_email ?' });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    expect(screen.getByTestId(`runtime-node-status-${NODE_ID}`).textContent).toBe('Attente humaine');
    fireEvent.click(screen.getByTestId(`runtime-node-decide-${NODE_ID}`));
    expect(screen.getByTestId(`human-decision-panel-${RUN_ID}`)).toBeTruthy();
  });

  it('approve via le panneau → POST human-input appelé, panneau fermé après 200', async () => {
    seedNode({ status: 'waiting_human' });
    mockedService.submitHumanInput.mockResolvedValue({ ok: true, data: { runId: RUN_ID, status: 'running', seq: 9, replayed: false } });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    fireEvent.click(screen.getByTestId(`runtime-node-decide-${NODE_ID}`));
    fireEvent.change(screen.getByTestId(`human-decision-input-${RUN_ID}`), { target: { value: 'ok pour ce mail' } });
    fireEvent.click(screen.getByTestId(`human-decision-approve-${RUN_ID}`));
    await waitFor(() =>
      expect(mockedService.submitHumanInput).toHaveBeenCalledWith(RUN_ID, { decision: 'approve', input: 'ok pour ce mail' }),
    );
    await waitFor(() => expect(screen.queryByTestId(`human-decision-panel-${RUN_ID}`)).toBeNull());
  });

  it('reject via le panneau → decision reject envoyée (sans input vide)', async () => {
    seedNode({ status: 'waiting_human' });
    mockedService.submitHumanInput.mockResolvedValue({ ok: true, data: { runId: RUN_ID, status: 'running', seq: 10, replayed: false } });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    fireEvent.click(screen.getByTestId(`runtime-node-decide-${NODE_ID}`));
    fireEvent.click(screen.getByTestId(`human-decision-reject-${RUN_ID}`));
    await waitFor(() => expect(mockedService.submitHumanInput).toHaveBeenCalledWith(RUN_ID, { decision: 'reject' }));
  });

  it('409 RUN_NOT_WAITING_HUMAN → erreur affichée dans le panneau (contrat 409 exposé)', async () => {
    seedNode({ status: 'waiting_human' });
    mockedService.submitHumanInput.mockResolvedValue({
      ok: false,
      kind: 'conflict',
      status: 409,
      code: 'RUN_NOT_WAITING_HUMAN',
      message: "Le run n'est pas en attente humaine",
    });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    fireEvent.click(screen.getByTestId(`runtime-node-decide-${NODE_ID}`));
    fireEvent.click(screen.getByTestId(`human-decision-approve-${RUN_ID}`));
    await waitFor(() => expect(screen.getByTestId(`human-decision-error-${RUN_ID}`).textContent).toContain('RUN_NOT_WAITING_HUMAN'));
    // Panneau toujours ouvert (pas de fermeture sur erreur).
    expect(screen.getByTestId(`human-decision-panel-${RUN_ID}`)).toBeTruthy();
  });

  it('422 body invalide → erreur affichée (kind error + code)', async () => {
    seedNode({ status: 'waiting_human' });
    mockedService.submitHumanInput.mockResolvedValue({
      ok: false,
      kind: 'error',
      status: 422,
      code: 'INVALID_BODY',
      message: 'Corps de requête invalide',
    });
    render(<RuntimeNodeOverlay nodeId={NODE_ID} />);
    fireEvent.click(screen.getByTestId(`runtime-node-decide-${NODE_ID}`));
    fireEvent.click(screen.getByTestId(`human-decision-approve-${RUN_ID}`));
    await waitFor(() => expect(screen.getByTestId(`human-decision-error-${RUN_ID}`).textContent).toContain('INVALID_BODY'));
  });
});
