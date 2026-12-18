/**
 * Tests US-J10-25 — panneau « Audit » (insight-25 prop. 3) :
 * - visible en mode Historique de la carte (à côté de l'historique des runs),
 *   masqué en Atelier ;
 * - liste `j10-audit-item-<auditId>` (action, date, auteur, raison) lue via
 *   `j10RuntimeService.getDeploymentAudit` ;
 * - filtre par action (toutes + actions présentes).
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { J10AuditPanel } from '../../components/workflow/J10AuditPanel';
import { useCanvasViewStore } from '../../stores/useCanvasViewStore';
import { j10RuntimeService } from '../../services/j10RuntimeService';

jest.mock('../../services/j10RuntimeService', () => ({
  j10RuntimeService: {
    getDeploymentAudit: jest.fn(),
  },
}));

jest.mock('../../hooks/useLocalization', () => {
  // `t` STABLE entre les renders (comme le service de localisation réel) — une
  // fonction recréée à chaque render fait boucler les useCallback/useEffect.
  const t = (key: string, fallback?: string | Record<string, string | number>) => (typeof fallback === 'string' ? fallback : key);
  return { useLocalization: () => ({ t }) };
});

const mockDesignState = {
  currentWorkflowId: '64b2f0c1a2b3c4d5e6f70800' as string | null,
};

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: typeof mockDesignState) => unknown) => (selector ? selector(mockDesignState) : mockDesignState),
}));

const mockedService = j10RuntimeService as unknown as {
  getDeploymentAudit: jest.Mock;
};

const audits = [
  {
    auditId: 'audit-1',
    action: 'run_deleted',
    fromReleaseId: null,
    toReleaseId: null,
    reason: 'run x supprimé de l’historique',
    authorUserId: '64b2f0c1a2b3c4d5e6f70999',
    occurredAt: '2026-12-18T10:00:00.000Z',
  },
  {
    auditId: 'audit-2',
    action: 'activate',
    fromReleaseId: null,
    toReleaseId: '64b2f0c1a2b3c4d5e6f70888',
    authorUserId: '64b2f0c1a2b3c4d5e6f70999',
    occurredAt: '2026-12-18T11:00:00.000Z',
  },
];

describe('J10AuditPanel (US-J10-25)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedService.getDeploymentAudit.mockResolvedValue({ ok: true, data: { audits } });
    // Mode Historique de la carte (segment « Historique » + run actif ou historyRequested).
    useCanvasViewStore.getState().setViewMode('supervision');
    useCanvasViewStore.getState().setHistoryRequested(true);
  });

  it('masqué en Atelier (mode atelier), visible en mode Historique', async () => {
    useCanvasViewStore.getState().setViewMode('atelier');
    const { container, rerender } = render(<J10AuditPanel />);
    expect(container).toBeEmptyDOMElement();

    useCanvasViewStore.getState().setViewMode('supervision');
    useCanvasViewStore.getState().setHistoryRequested(true);
    rerender(<J10AuditPanel />);
    expect(await screen.findByTestId('j10-audit-panel')).toBeTruthy();
  });

  it('liste les entrées d’audit avec testids stables (action, date, auteur, raison)', async () => {
    render(<J10AuditPanel />);

    expect(await screen.findByTestId('j10-audit-item-audit-1')).toBeTruthy();
    expect(screen.getByTestId('j10-audit-item-audit-2')).toBeTruthy();
    expect(screen.getByTestId('j10-audit-item-audit-1').textContent).toContain('run_deleted');
    expect(screen.getByTestId('j10-audit-item-audit-1').textContent).toContain('run x supprimé de l’historique');
    expect(mockedService.getDeploymentAudit).toHaveBeenCalledWith('64b2f0c1a2b3c4d5e6f70800');
  });

  it('filtre par action — ne garde que les entrées de l’action choisie', async () => {
    render(<J10AuditPanel />);
    await screen.findByTestId('j10-audit-item-audit-1');

    fireEvent.change(screen.getByTestId('j10-audit-filter'), { target: { value: 'run_deleted' } });

    await waitFor(() => expect(screen.queryByTestId('j10-audit-item-audit-2')).toBeNull());
    expect(screen.getByTestId('j10-audit-item-audit-1')).toBeTruthy();
  });

  it('état vide explicite quand l’audit ne retourne aucune entrée', async () => {
    mockedService.getDeploymentAudit.mockResolvedValue({ ok: true, data: { audits: [] } });
    render(<J10AuditPanel />);

    expect(await screen.findByTestId('j10-audit-panel')).toBeTruthy();
    expect(screen.queryByTestId('j10-audit-item-audit-1')).toBeNull();
  });
});
