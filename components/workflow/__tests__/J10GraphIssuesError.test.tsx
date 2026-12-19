import React from 'react';
import { render, screen } from '@testing-library/react';

import { J10GraphIssuesError } from '../J10GraphIssuesError';

// Mock useLocalization : retourne la clé ou le fallback.
jest.mock('../../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

describe('J10GraphIssuesError — US-J10-26', () => {
  it('affiche le message localisé pour GRAPH_CYCLE', () => {
    render(<J10GraphIssuesError code="GRAPH_CYCLE" message="Graphe invalide : boucle détectée" />);
    expect(screen.getByTestId('j10-graph-issues-error')).toBeInTheDocument();
    expect(screen.getByText('Graphe invalide : boucle détectée')).toBeInTheDocument();
  });

  it('affiche la liste des issues quand details est fourni', () => {
    const details = [
      "node 'abc123' (agent): AgentInstance has no prototypeId",
      "node 'def456' (agent): AgentInstance has no prototypeVersion",
    ];
    render(
      <J10GraphIssuesError
        code="RUN_GRAPH_INVALID"
        message="Graphe invalide — run refusé"
        details={details}
        testId="j10-run-action-error"
      />,
    );
    expect(screen.getByTestId('j10-run-action-error')).toBeInTheDocument();
    expect(screen.getByText('Graphe invalide — run refusé')).toBeInTheDocument();
    expect(screen.getByText(details[0])).toBeInTheDocument();
    expect(screen.getByText(details[1])).toBeInTheDocument();
  });

  it('n’affiche pas de liste quand details est absent ou vide', () => {
    const { container } = render(<J10GraphIssuesError code="RELEASE_GRAPH_INVALID" message="Release refusée" />);
    expect(screen.getByText('Release refusée')).toBeInTheDocument();
    expect(container.querySelector('ul')).toBeNull();
  });

  it('n’affiche pas de liste quand details est un tableau vide', () => {
    const { container } = render(<J10GraphIssuesError code="RUN_GRAPH_INVALID" message="Run refusé" details={[]} />);
    expect(container.querySelector('ul')).toBeNull();
  });

  it('utilise le fallback message quand la code est inconnu', () => {
    render(<J10GraphIssuesError code="SOME_OTHER_ERROR" message="Erreur inattendue" />);
    expect(screen.getByText('Erreur inattendue')).toBeInTheDocument();
  });
});
