import React from 'react';

import { render, screen } from '@testing-library/react';

import { GlobalWorkflowBanner } from '../../components/GlobalWorkflowBanner';

/**
 * US-J10-E03 (audit v3 §2.1) — bandeau global « Workflow Actuel : <Nom> » en
 * lecture seule, source canonique = design store.
 */

const mockDesignState: {
  currentWorkflowId: string | null;
  workflows: unknown;
} = {
  currentWorkflowId: 'wf-1' as string | null,
  workflows: [
    { _id: 'wf-1', name: 'Workflow Alpha' },
    { _id: 'wf-2', name: 'Workflow Beta' },
  ] as unknown,
};

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: (selector?: (state: typeof mockDesignState) => unknown) => (selector ? selector(mockDesignState) : mockDesignState),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

describe('GlobalWorkflowBanner US-J10-E03', () => {
  beforeEach(() => {
    mockDesignState.currentWorkflowId = 'wf-1';
    mockDesignState.workflows = [
      { _id: 'wf-1', name: 'Workflow Alpha' },
      { _id: 'wf-2', name: 'Workflow Beta' },
    ];
  });

  it('affiche le workflow courant en lecture seule (testids dédiés)', () => {
    render(<GlobalWorkflowBanner />);
    expect(screen.getByTestId('global-workflow-banner')).toBeInTheDocument();
    expect(screen.getByTestId('global-workflow-current-name')).toHaveTextContent('Workflow Alpha');
    // Lecture seule : aucun champ de sélection
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('retombe sur le workflow actif du store si currentWorkflowId est absent', () => {
    mockDesignState.currentWorkflowId = null;
    mockDesignState.workflows = [
      { _id: 'wf-1', name: 'Workflow Alpha', isActive: true },
      { _id: 'wf-2', name: 'Workflow Beta' },
    ];
    render(<GlobalWorkflowBanner />);
    expect(screen.getByTestId('global-workflow-current-name')).toHaveTextContent('Workflow Alpha');
  });

  it('affiche un fallback si aucun workflow et ne crash pas si workflows est malformé', () => {
    mockDesignState.currentWorkflowId = null;
    mockDesignState.workflows = null;
    render(<GlobalWorkflowBanner />);
    expect(screen.getByTestId('global-workflow-current-name')).toHaveTextContent('Aucun workflow sélectionné');
  });
});
