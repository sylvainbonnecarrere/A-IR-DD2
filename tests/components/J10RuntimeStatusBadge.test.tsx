/**
 * Bandeau global du runtime J10 (US-EZIM-G1-04 — Gate 1) :
 * - 3 états du contrat (Simulation / Runtime prêt / Runtime bloqué + cause) ;
 * - « statut inconnu » sans statut connu ; suffixe « périmé » si fetch KO ;
 * - aria-live + testid `j10-runtime-status-badge` ;
 * - mode invité → aucun badge ;
 * - panneau « Préparer le runtime » (testid `j10-runtime-prepare-panel`, lien doc
 *   3 modes + commande `runtime:check`).
 */
import React from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { J10RuntimeStatusBadge } from '../../components/workflow/J10RuntimeStatusBadge';

import { useJ10RuntimeStatusStore } from '../../stores/useJ10RuntimeStatusStore';

import * as authSessionService from '../../utils/authSessionService';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallbackOrParams?: string | Record<string, string | number>, params?: Record<string, string | number>) => {
      let s = typeof fallbackOrParams === 'string' ? fallbackOrParams : key;
      const p = typeof fallbackOrParams === 'object' && fallbackOrParams !== null ? fallbackOrParams : (params ?? {});
      for (const [k, v] of Object.entries(p)) s = s.replaceAll(`{${k}}`, String(v));
      return s;
    },
  }),
}));

jest.mock('../../hooks/useJ10RuntimeStatus', () => {
  const actual = jest.requireActual('../../hooks/useJ10RuntimeStatus');
  return {
    ...actual,
    useJ10RuntimeStatusPolling: () => {},
  };
});

function setRuntimeStatus(status: Record<string, unknown> | null, freshness: 'unknown' | 'fresh' | 'stale') {
  useJ10RuntimeStatusStore.setState({ status: status as never, freshness, lastCheckedAt: status ? 1 : null });
}

const SIMULATION_STATUS = {
  effectHandlers: 'stub',
  workerMode: 'embedded',
  storageWritable: true,
  mongoVersion: '8.0.4',
  runtimeReady: false,
  status: 'simulation',
  label: 'Simulation',
  causes: [],
};

const READY_STATUS = {
  ...SIMULATION_STATUS,
  effectHandlers: 'wired',
  runtimeReady: true,
  status: 'ready',
  label: 'Runtime prêt',
};

const BLOCKED_STATUS = {
  ...READY_STATUS,
  storageWritable: false,
  runtimeReady: false,
  status: 'blocked',
  label: 'Runtime bloqué',
  causes: ['STORAGE_NOT_WRITABLE'],
};

describe('J10RuntimeStatusBadge (US-EZIM-G1-04)', () => {
  beforeEach(() => {
    useJ10RuntimeStatusStore.getState().reset();
    jest.spyOn(authSessionService, 'readStoredAuthDataForSession').mockReturnValue({
      accessToken: 'token',
      refreshToken: 'refresh',
    } as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Simulation (stub) : badge ambre, aria-live, testid dédié', () => {
    setRuntimeStatus(SIMULATION_STATUS, 'fresh');
    render(<J10RuntimeStatusBadge />);

    const badge = screen.getByTestId('j10-runtime-status-badge');
    expect(badge).toHaveAttribute('data-status', 'simulation');
    expect(badge).toHaveAttribute('aria-live', 'polite');
    expect(badge).toHaveTextContent('Simulation');
    expect(badge).toHaveAttribute('title', 'Ce processus exécute des handlers stub — aucune automatisation réelle');
  });

  it('Runtime prêt (wired) : badge vert avec le libellé canonique', () => {
    setRuntimeStatus(READY_STATUS, 'fresh');
    render(<J10RuntimeStatusBadge />);

    const badge = screen.getByTestId('j10-runtime-status-badge');
    expect(badge).toHaveAttribute('data-status', 'ready');
    expect(badge).toHaveTextContent('Runtime prêt');
    expect(badge).toHaveAttribute('title', 'Runtime réel câblé (wired)');
  });

  it('Runtime bloqué : badge rouge + cause courte (avec version Mongo si pertinente)', () => {
    setRuntimeStatus(BLOCKED_STATUS, 'fresh');
    render(<J10RuntimeStatusBadge />);

    const badge = screen.getByTestId('j10-runtime-status-badge');
    expect(badge).toHaveAttribute('data-status', 'blocked');
    expect(badge).toHaveTextContent('Runtime bloqué');
    expect(badge).toHaveTextContent('STORAGE_NOT_WRITABLE');
  });

  it('cause MONGO_VERSION_UNSUPPORTED (prod, seuil 7) : « Mongo < 7.0 » + version entre parenthèses', () => {
    setRuntimeStatus(
      { ...BLOCKED_STATUS, storageWritable: true, mongoVersion: '6.0.27', mongoMinimumMajor: 7, causes: ['MONGO_VERSION_UNSUPPORTED'] },
      'fresh',
    );
    render(<J10RuntimeStatusBadge />);

    expect(screen.getByTestId('j10-runtime-status-badge')).toHaveTextContent('Mongo < 7.0 (6.0.27)');
  });

  it('cause MONGO_VERSION_UNSUPPORTED (local, seuil 6) : « Mongo < 6.0 » si version < 6', () => {
    setRuntimeStatus(
      { ...BLOCKED_STATUS, storageWritable: true, mongoVersion: '5.0.28', mongoMinimumMajor: 6, causes: ['MONGO_VERSION_UNSUPPORTED'] },
      'fresh',
    );
    render(<J10RuntimeStatusBadge />);

    expect(screen.getByTestId('j10-runtime-status-badge')).toHaveTextContent('Mongo < 6.0 (5.0.28)');
  });

  it('statut inconnu (jamais interrogé / backend down) : badge gris dédié', () => {
    setRuntimeStatus(null, 'unknown');
    render(<J10RuntimeStatusBadge />);

    const badge = screen.getByTestId('j10-runtime-status-badge');
    expect(badge).toHaveAttribute('data-status', 'unknown');
    expect(badge).toHaveTextContent('Statut runtime inconnu');
  });

  it('dernier statut connu mais fetch KO : suffixe « statut périmé »', () => {
    setRuntimeStatus(READY_STATUS, 'stale');
    render(<J10RuntimeStatusBadge />);

    const badge = screen.getByTestId('j10-runtime-status-badge');
    expect(badge).toHaveAttribute('data-freshness', 'stale');
    expect(badge).toHaveTextContent('statut périmé');
  });

  it('mode invité : AUCUN badge rendu', () => {
    (authSessionService.readStoredAuthDataForSession as jest.Mock).mockReturnValue(null);
    setRuntimeStatus(SIMULATION_STATUS, 'fresh');
    const { container } = render(<J10RuntimeStatusBadge />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('j10-runtime-status-badge')).toBeNull();
  });

  it('panneau « Préparer le runtime » : ouvert par le lien, doc 3 modes + runtime:check, refermable', () => {
    setRuntimeStatus(SIMULATION_STATUS, 'fresh');
    render(<J10RuntimeStatusBadge />);

    expect(screen.queryByTestId('j10-runtime-prepare-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('j10-runtime-prepare-open'));

    const panel = screen.getByTestId('j10-runtime-prepare-panel');
    expect(panel).toBeInTheDocument();
    expect(screen.getByTestId('j10-runtime-prepare-command')).toHaveTextContent('npm run runtime:check');
    expect(screen.getByTestId('j10-runtime-prepare-doc-link')).toHaveAttribute('href', expect.stringContaining('GATE-0-VALIDATION.md'));
    expect(screen.getByTestId('j10-runtime-prepare-mode-demo')).toBeInTheDocument();
    expect(screen.getByTestId('j10-runtime-prepare-mode-local')).toBeInTheDocument();
    expect(screen.getByTestId('j10-runtime-prepare-mode-prod')).toBeInTheDocument();
    // État courant du process rapporté (sans secret ni chemin).
    expect(screen.getByTestId('j10-runtime-prepare-effectHandlers')).toHaveTextContent('stub');

    fireEvent.click(screen.getByTestId('j10-runtime-prepare-close'));
    expect(screen.queryByTestId('j10-runtime-prepare-panel')).toBeNull();
  });
});
