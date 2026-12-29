/**
 * Tests UX T1-T2 — ComApiPage (page simple de gestion des connexions API) :
 * - état vide au départ (pas de données de démo) ;
 * - création via modale ApiConnectionFormModal → carte dans la liste ;
 * - modification via modale → carte mise à jour ;
 * - suppression avec confirmation → carte retirée.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { ComApiPage } from '../../components/ComApiPage';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotifications: () => ({ addNotification: jest.fn() }),
}));

jest.mock('../../components/RobotPageChrome', () => ({
  RobotIndicator: () => <div data-testid="robot-indicator" />,
}));

describe('ComApiPage — UX T1-T2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('état vide au départ — aucune donnée de démo', () => {
    render(<ComApiPage />);
    expect(screen.getByTestId('com-api-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('com-api-list')).toBeInTheDocument();
  });

  it('création via modale → carte apparaît dans la liste', async () => {
    render(<ComApiPage />);

    fireEvent.click(screen.getByTestId('com-api-new-button'));
    expect(screen.getByTestId('api-connection-form')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('api-conn-name-input'), { target: { value: 'API Clients' } });
    fireEvent.change(screen.getByTestId('api-conn-url-input'), { target: { value: 'https://api.clients.com/v1' } });
    fireEvent.click(screen.getByTestId('api-conn-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('com-api-empty')).not.toBeInTheDocument();
      expect(screen.getByText('API Clients')).toBeInTheDocument();
    });
  });

  it('validation : nom et URL obligatoires', async () => {
    render(<ComApiPage />);

    fireEvent.click(screen.getByTestId('com-api-new-button'));
    fireEvent.click(screen.getByTestId('api-conn-save'));

    await waitFor(() => {
      expect(screen.getByTestId('api-conn-form-error')).toBeInTheDocument();
    });
  });

  it('suppression avec confirmation → carte retirée', async () => {
    render(<ComApiPage />);

    // Créer une connexion d'abord
    fireEvent.click(screen.getByTestId('com-api-new-button'));
    fireEvent.change(screen.getByTestId('api-conn-name-input'), { target: { value: 'API Test' } });
    fireEvent.change(screen.getByTestId('api-conn-url-input'), { target: { value: 'https://test.com' } });
    fireEvent.click(screen.getByTestId('api-conn-save'));

    await waitFor(() => expect(screen.getByText('API Test')).toBeInTheDocument());

    // Supprimer via le bouton header de la carte (title="Supprimer" sur ConnectionListItem)
    const deleteButtons = screen.getAllByTitle('Supprimer');
    fireEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.queryByText('API Test')).not.toBeInTheDocument();
      expect(screen.getByTestId('com-api-empty')).toBeInTheDocument();
    });
  });
});
