/**
 * Tests composant — GuestSessionWarning (US-QA / CI 2026-12-30, PR #193).
 * Verrouille le garde `isLoading` : la warning « session invitée fermée » ne
 * doit JAMAIS se déclencher avant la RÉSOLUTION de l'authentification (race
 * enfant/provider au mount qui produisait un faux positif persistant bloquant
 * les boutons en semi-E2E).
 */

import React from 'react';
import { render, waitFor } from '@testing-library/react';

import { GuestSessionWarning } from '../GuestSessionWarning';

const mockAddNotification = jest.fn();
let mockAuthState = { isAuthenticated: false, isLoading: false };
let mockGuestData = { nonSecret: true, secrets: false };

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotificationsOptional: () => ({ addNotification: mockAddNotification }),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

jest.mock('../../utils/guestDataUtils', () => ({
  hasGuestNonSecretData: () => mockGuestData.nonSecret,
  hasGuestSecrets: () => mockGuestData.secrets,
}));

describe('GuestSessionWarning — garde isLoading (race au mount, PR #193)', () => {
  beforeEach(() => {
    mockAddNotification.mockClear();
    mockAuthState = { isAuthenticated: false, isLoading: false };
    mockGuestData = { nonSecret: true, secrets: false };
  });

  it('isLoading=true (auth pas encore résolue) → AUCUNE notification, même en conditions guest', async () => {
    mockAuthState = { isAuthenticated: false, isLoading: true };
    render(<GuestSessionWarning />);
    // La warning ne doit pas se déclencher pendant la résolution de l'auth.
    await waitFor(() => expect(mockAddNotification).not.toHaveBeenCalled());
  });

  it('auth résolue + guest + données non secrètes + aucun secret → notification (vrai positif préservé)', async () => {
    mockAuthState = { isAuthenticated: false, isLoading: false };
    render(<GuestSessionWarning />);
    await waitFor(() => expect(mockAddNotification).toHaveBeenCalledTimes(1));
    expect(mockAddNotification.mock.calls[0][0]).toMatchObject({ type: 'warning', duration: 0 });
  });

  it('authentifié → aucune notification', async () => {
    mockAuthState = { isAuthenticated: true, isLoading: false };
    render(<GuestSessionWarning />);
    await waitFor(() => expect(mockAddNotification).not.toHaveBeenCalled());
  });

  it('guest avec secrets présents → aucune notification', async () => {
    mockAuthState = { isAuthenticated: false, isLoading: false };
    mockGuestData = { nonSecret: true, secrets: true };
    render(<GuestSessionWarning />);
    await waitFor(() => expect(mockAddNotification).not.toHaveBeenCalled());
  });
});
