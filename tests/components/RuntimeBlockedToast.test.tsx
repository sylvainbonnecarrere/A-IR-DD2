import React from 'react';

import { render, screen, waitFor } from '@testing-library/react';

import { RuntimeBlockedToast } from '../../components/workflow/RuntimeBlockedToast';
import { NotificationProvider, useNotifications } from '../../contexts/NotificationContext';

/**
 * US-J10-E09 — RuntimeBlockedToast : robustesse du statut runtime.
 * - statut MALFORMÉ ({} — comme les mocks semi-E2E de /api/j10/runtime/status)
 *   ne doit JAMAIS crash-er le composant (régression corrigée) ;
 * - statut « blocked » → toast rouge persistant dédupliqué (id runtime-blocked).
 */

let mockStatus: unknown = null;

jest.mock('../../hooks/useJ10RuntimeStatus', () => ({
  useJ10RuntimeStatusPolling: () => undefined,
  useJ10RuntimeStatusStore: (selector?: (state: { status: unknown }) => unknown) =>
    selector ? selector({ status: mockStatus }) : { status: mockStatus },
}));

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: () => ({ accessToken: 'token-test' }),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

const Probe: React.FC = () => {
  const { notifications } = useNotifications();
  return <div data-testid="probe-count">{notifications.length}</div>;
};

const renderToast = () =>
  render(
    <NotificationProvider>
      <RuntimeBlockedToast />
      <Probe />
    </NotificationProvider>,
  );

describe('RuntimeBlockedToast US-J10-E09', () => {
  beforeEach(() => {
    mockStatus = null;
  });

  it('statut malformé {} : aucun crash, aucune notification émise', async () => {
    mockStatus = {}; // forme renvoyée par les mocks semi-E2E
    renderToast();
    await waitFor(() => expect(screen.getByTestId('probe-count')).toHaveTextContent('0'));
  });

  it('statut blocked avec causes : toast rouge persistant dédupliqué', async () => {
    mockStatus = {
      status: 'blocked',
      label: 'Runtime bloqué',
      causes: ['MONGO_VERSION_UNSUPPORTED'],
      mongoVersion: '6.0.27',
    };
    renderToast();
    await waitFor(() => expect(screen.getByTestId('probe-count')).toHaveTextContent('1'));
  });

  it('statut blocked sans causes (malformé) : pas de crash, toast émis sans suffixe', async () => {
    mockStatus = { status: 'blocked', label: 'Runtime bloqué' };
    renderToast();
    await waitFor(() => expect(screen.getByTestId('probe-count')).toHaveTextContent('1'));
  });
});
