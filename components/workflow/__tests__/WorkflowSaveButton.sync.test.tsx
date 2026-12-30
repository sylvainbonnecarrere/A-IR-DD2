/**
 * Tests composant — US-QA point 4 (2026-12-30) : synchro LIVE du mode de
 * sauvegarde. La préférence persistée (`useSaveModeStore`, API
 * `PUT /api/user-settings` pour un authentifié, `localStorage['guest_save_mode']`
 * pour un guest) est propagée à `useWorkflowSaveStore` (lu par le bouton S) via
 * `useSaveMode` — le bouton suit la pref SANS rechargement.
 *
 * Non-régression WF-02 : en mode manuel, le clic S émet toujours la sauvegarde
 * (onSaveManual appelé — le PUT est émis par useWorkflowSave.saveManual, code
 * inchangé, couvert en E2E par le replay WF-02).
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { WorkflowSaveButton } from '../WorkflowSaveButton';
import { useSaveMode } from '../../../hooks/useSaveMode';
import { useSaveModeStore, type SaveMode } from '../../../stores/useSaveModeStore';
import { useWorkflowSaveStore } from '../../../stores/useWorkflowSaveStore';

jest.mock('../../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

let mockAuthState: { isAuthenticated: boolean; accessToken: string | null } = {
  isAuthenticated: true,
  accessToken: 'test-token',
};

jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('../../../utils/backendReachability', () => ({
  isBackendDown: () => false,
}));

/** Harness : monte useSaveMode (chargement pref + synchro) + le bouton S. */
let exposedSetSaveMode: ((mode: SaveMode) => Promise<void>) | null = null;

function Harness({ onSaveManual = jest.fn() }: { onSaveManual?: () => void }) {
  const { setSaveMode } = useSaveMode();
  exposedSetSaveMode = setSaveMode;
  return <WorkflowSaveButton lifecycleState="workshop" onSaveManual={onSaveManual} />;
}

function mockFetchGetSaveMode(mode: SaveMode) {
  (global.fetch as jest.Mock).mockImplementation((_url: string, init?: { method?: string }) => {
    if (init?.method === 'PUT') {
      return Promise.resolve({ ok: true, json: async () => ({}) });
    }
    return Promise.resolve({ ok: true, json: async () => ({ preferences: { saveMode: mode } }) });
  });
}

describe('WorkflowSaveButton — synchro live du mode de sauvegarde (US-QA point 4)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockAuthState = { isAuthenticated: true, accessToken: 'test-token' };
    exposedSetSaveMode = null;
    useSaveModeStore.getState().initialize('manual');
    useWorkflowSaveStore.getState().reset();
    useWorkflowSaveStore.getState().setSaveMode('manual');
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pref API « auto » au montage → loader discret sans rechargement', async () => {
    mockFetchGetSaveMode('auto');
    render(<Harness />);
    // Le bouton S manuel est d'abord présent (état initial), puis la pref API
    // « auto » est chargée et propagée : le loader discret apparaît SANS reload.
    await waitFor(() => expect(screen.getByTestId('workflow-save-indicator')).toBeInTheDocument());
    expect(screen.queryByTestId('workflow-save-button')).not.toBeInTheDocument();
    expect(useWorkflowSaveStore.getState().saveMode).toBe('auto');
  });

  it('changement de pref via Settings (setSaveMode) → bouton mis à jour sans rechargement', async () => {
    mockFetchGetSaveMode('manual');
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('workflow-save-button')).toBeInTheDocument());

    // L'utilisateur change la pref dans Settings → setSaveMode('auto')
    await act(async () => {
      await exposedSetSaveMode?.('auto');
    });

    await waitFor(() => expect(screen.getByTestId('workflow-save-indicator')).toBeInTheDocument());
    expect(screen.queryByTestId('workflow-save-button')).not.toBeInTheDocument();
    // La pref a bien été persistée via l'API.
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/user-settings'), expect.objectContaining({ method: 'PUT' }));
  });

  it('guest non authentifié : setSaveMode écrit localStorage + met le bouton à jour', async () => {
    mockAuthState = { isAuthenticated: false, accessToken: null };
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('workflow-save-button')).toBeInTheDocument());

    await act(async () => {
      await exposedSetSaveMode?.('auto');
    });

    // Fallback guest : localStorage est la source.
    expect(localStorage.getItem('guest_save_mode')).toBe('auto');
    await waitFor(() => expect(screen.getByTestId('workflow-save-indicator')).toBeInTheDocument());
    // Aucune requête API en invité.
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('WF-02 non-régression : mode manuel → bouton S cliquable, clic émet la sauvegarde', async () => {
    mockFetchGetSaveMode('manual');
    const onSaveManual = jest.fn();
    render(<Harness onSaveManual={onSaveManual} />);
    await waitFor(() => expect(screen.getByTestId('workflow-save-button')).toBeInTheDocument());

    await userEvent.click(screen.getByTestId('workflow-save-button'));
    expect(onSaveManual).toHaveBeenCalledTimes(1);
    expect(useWorkflowSaveStore.getState().saveMode).toBe('manual');
  });
});
