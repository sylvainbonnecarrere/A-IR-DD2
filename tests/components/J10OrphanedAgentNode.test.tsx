import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { J10OrphanedAgentNode } from '../../components/workflow/J10OrphanedAgentNode';
import { LLMProvider, RobotId, type Agent } from '../../types';

// Mock useLocalization : retourne le fallback (libellé) ou la clé.
jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

const makePrototype = (id: string, name: string): Agent => ({
  id,
  name,
  role: 'assistant',
  systemPrompt: 'test',
  llmProvider: LLMProvider.OpenAI,
  model: 'gpt-4o-mini',
  capabilities: [],
  creator_id: RobotId.Archi,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

describe('J10OrphanedAgentNode — US-J10-27 (instance orpheline)', () => {
  it('affiche l’état cassé avec le testid stable j10-agent-node-orphaned-<nodeId>', () => {
    render(<J10OrphanedAgentNode nodeId="node-inst-1" prototypes={[]} onReattach={jest.fn()} />);

    expect(screen.getByTestId('j10-agent-node-orphaned-node-inst-1')).toBeInTheDocument();
    expect(screen.getByTestId('j10-agent-node-orphaned-badge-node-inst-1')).toHaveTextContent('Instance orpheline');
    expect(screen.getByText('Prototype manquant — runs et releases bloqués.')).toBeInTheDocument();
  });

  it('le CTA ouvre le picker listant les prototypes', () => {
    const prototypes = [makePrototype('proto-1', 'Prototype Archi'), makePrototype('proto-2', 'Prototype Bos')];
    render(<J10OrphanedAgentNode nodeId="node-inst-1" prototypes={prototypes} onReattach={jest.fn()} />);

    expect(screen.queryByTestId('j10-agent-node-orphaned-picker-node-inst-1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-cta-node-inst-1'));

    expect(screen.getByTestId('j10-agent-node-orphaned-picker-node-inst-1')).toBeInTheDocument();
    expect(screen.getByTestId('j10-agent-node-orphaned-prototype-proto-1')).toHaveTextContent('Prototype Archi');
    expect(screen.getByTestId('j10-agent-node-orphaned-prototype-proto-2')).toHaveTextContent('Prototype Bos');
  });

  it('la sélection d’un prototype déclenche onReattach (flow from-prototype) et ferme le picker', async () => {
    const onReattach = jest.fn().mockResolvedValue(undefined);
    const prototype = makePrototype('proto-1', 'Prototype Archi');
    render(<J10OrphanedAgentNode nodeId="node-inst-1" prototypes={[prototype]} onReattach={onReattach} />);

    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-cta-node-inst-1'));
    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-prototype-proto-1'));

    await waitFor(() => expect(onReattach).toHaveBeenCalledTimes(1));
    expect(onReattach).toHaveBeenCalledWith(prototype);
    await waitFor(() => expect(screen.queryByTestId('j10-agent-node-orphaned-picker-node-inst-1')).not.toBeInTheDocument());
  });

  it('signale l’absence de prototype disponible dans le picker', () => {
    render(<J10OrphanedAgentNode nodeId="node-inst-1" prototypes={[]} onReattach={jest.fn()} />);

    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-cta-node-inst-1'));

    expect(screen.getByText('Aucun prototype disponible — crées-en un d’abord.')).toBeInTheDocument();
  });

  it('annule la sélection sans appeler onReattach', () => {
    const onReattach = jest.fn();
    render(<J10OrphanedAgentNode nodeId="node-inst-1" prototypes={[makePrototype('proto-1', 'P1')]} onReattach={onReattach} />);

    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-cta-node-inst-1'));
    fireEvent.click(screen.getByTestId('j10-agent-node-orphaned-picker-cancel-node-inst-1'));

    expect(onReattach).not.toHaveBeenCalled();
    expect(screen.queryByTestId('j10-agent-node-orphaned-picker-node-inst-1')).not.toBeInTheDocument();
  });
});
