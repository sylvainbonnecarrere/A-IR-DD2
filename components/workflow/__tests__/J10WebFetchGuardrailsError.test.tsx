import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { J10WebFetchGuardrailsError, WEB_FETCH_GUARDRAILS_MISSING_CODE } from '../J10WebFetchGuardrailsError';

// Mock useLocalization : retourne le fallback (2e argument string) ou la clé.
jest.mock('../../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallbackOrParams?: string | Record<string, string | number>) =>
      typeof fallbackOrParams === 'string' ? fallbackOrParams : key,
  }),
}));

jest.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ accessToken: 'test-token', isAuthenticated: true }),
}));

// Modal mocké : marqueur de présence uniquement (le wiring de sauvegarde est
// couvert par les tests V2AgentNode / WebSearchParamsModal existants).
jest.mock('../../modals/WebSearchParamsModal', () => ({
  WebSearchParamsModal: () => <div data-testid="web-search-params-modal" />,
}));

// Store design mocké (pattern selector : useDesignStore((state) => ...)).
const mockUpdateInstanceConfig = jest.fn();
const mockDesignState = {
  agentInstances: [
    {
      id: 'inst-1',
      name: 'Agent Recherche',
      configuration_json: { webSearchParams: undefined },
    },
  ],
  updateInstanceConfig: mockUpdateInstanceConfig,
};
jest.mock('../../../stores/useDesignStore', () => ({
  useDesignStore: (selector: (state: typeof mockDesignState) => unknown) => selector(mockDesignState),
}));

const GUARDRAIL_ISSUES = [
  {
    code: 'WEB_FETCH_GUARDRAILS_MISSING',
    message: "L'agent utilise l'outil web_fetch : les garde-fous allowed_domains + max_uses sont obligatoires.",
    details: { instanceId: 'inst-1', instanceName: 'Agent Recherche', missing: ['allowed_domains', 'max_uses'] },
  },
];

describe('J10WebFetchGuardrailsError — H6(b) : 422 WEB_FETCH_GUARDRAILS_MISSING actionnable', () => {
  beforeEach(() => {
    mockUpdateInstanceConfig.mockClear();
  });

  it('affiche l explication + le nom de l agent + le bouton configurer (instance résolvable)', () => {
    render(
      <J10WebFetchGuardrailsError
        code={WEB_FETCH_GUARDRAILS_MISSING_CODE}
        message="Garde-fous web_fetch manquants — publication refusée"
        issues={GUARDRAIL_ISSUES}
      />,
    );
    expect(screen.getByTestId('j10-webfetch-guardrails-error')).toBeInTheDocument();
    expect(screen.getByText('Garde-fous web_fetch manquants — publication refusée')).toBeInTheDocument();
    expect(screen.getByText('Agent Recherche — garde-fous manquants : allowed_domains + max_uses')).toBeInTheDocument();
    expect(screen.getByTestId('j10-webfetch-configure-inst-1')).toBeInTheDocument();
  });

  it('ouvre le WebSearchParamsModal au clic sur « Configurer les garde-fous web »', () => {
    render(<J10WebFetchGuardrailsError code={WEB_FETCH_GUARDRAILS_MISSING_CODE} message="Refusée" issues={GUARDRAIL_ISSUES} />);
    expect(screen.queryByTestId('web-search-params-modal')).toBeNull();
    fireEvent.click(screen.getByTestId('j10-webfetch-configure-inst-1'));
    expect(screen.getByTestId('web-search-params-modal')).toBeInTheDocument();
  });

  it('dégradation gracieuse : pas de bouton configurer si l instance n est pas dans le store', () => {
    render(
      <J10WebFetchGuardrailsError
        code={WEB_FETCH_GUARDRAILS_MISSING_CODE}
        issues={[{ ...GUARDRAIL_ISSUES[0], details: { instanceId: 'inst-inconnue', instanceName: 'Agent Absent', missing: ['max_uses'] } }]}
      />,
    );
    expect(screen.getByText('Agent Absent — garde-fous manquants : max_uses')).toBeInTheDocument();
    expect(screen.queryByTestId('j10-webfetch-configure-inst-inconnue')).toBeNull();
  });

  it('code inconnu : message simple, pas de liste d issues', () => {
    const { container } = render(<J10WebFetchGuardrailsError code="SOME_OTHER_ERROR" message="Erreur inattendue" />);
    expect(screen.getByText('Erreur inattendue')).toBeInTheDocument();
    expect(container.querySelector('ul')).toBeNull();
  });

  it('issues absentes : pas de liste, message du backend affiché', () => {
    render(<J10WebFetchGuardrailsError code={WEB_FETCH_GUARDRAILS_MISSING_CODE} message="Garde-fous web_fetch manquants" />);
    expect(screen.getByText('Garde-fous web_fetch manquants')).toBeInTheDocument();
  });
});
