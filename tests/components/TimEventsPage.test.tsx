/**
 * Tests UX T3 — TimEventsPage (page Triggers & Webhooks, J10 uniquement) :
 * - ne rend PAS le formulaire V1 local (EventPrototype) ;
 * - rend J10TriggersPanel (domaine J10 unique).
 */
import React from 'react';

import { render, screen } from '@testing-library/react';

import { TimEventsPage } from '../../components/TimEventsPage';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

jest.mock('../../components/RobotPageChrome', () => ({
  RobotIndicator: () => <div data-testid="robot-indicator" />,
}));

jest.mock('../../components/workflow/J10TriggersPanel', () => ({
  J10TriggersPanel: () => <div data-testid="j10-triggers-panel">J10TriggersPanel</div>,
}));

describe('TimEventsPage — UX T3 (J10 uniquement)', () => {
  it('rend J10TriggersPanel (domaine J10 unique)', () => {
    render(<TimEventsPage />);
    expect(screen.getByTestId('tim-events-page')).toBeInTheDocument();
    expect(screen.getByTestId('j10-triggers-panel')).toBeInTheDocument();
  });

  it('ne rend PAS le formulaire V1 local (plus de tim_new_event inline)', () => {
    render(<TimEventsPage />);
    // Le bouton V1 « Nouvel événement » a disparu.
    expect(screen.queryByText('tim_new_event')).not.toBeInTheDocument();
    // Pas de formulaire EventPrototype inline.
    expect(screen.queryByTestId('tim-event-form')).not.toBeInTheDocument();
  });
});
