/**
 * Tests UX T1-T2 — ComDatabasesPage (page simple de gestion des connexions BDD) :
 * - état vide au départ ;
 * - création via modale DatabaseConnectionFormModal → carte dans la liste ;
 * - suppression avec confirmation.
 */
import React from 'react';

import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { ComDatabasesPage } from '../../components/ComDatabasesPage';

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

describe('ComDatabasesPage — UX T1-T2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('état vide au départ — aucune donnée de démo', () => {
    render(<ComDatabasesPage />);
    expect(screen.getByTestId('com-db-empty')).toBeInTheDocument();
  });

  it('création via modale → carte apparaît dans la liste', async () => {
    render(<ComDatabasesPage />);

    fireEvent.click(screen.getByTestId('com-db-new-button'));
    expect(screen.getByTestId('database-connection-form')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('db-conn-name-input'), { target: { value: 'Base Clients' } });
    fireEvent.change(screen.getByTestId('db-conn-host-input'), { target: { value: 'localhost' } });
    fireEvent.click(screen.getByTestId('db-conn-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('com-db-empty')).not.toBeInTheDocument();
      expect(screen.getByText('Base Clients')).toBeInTheDocument();
    });
  });

  it('validation : nom et hôte obligatoires', async () => {
    render(<ComDatabasesPage />);

    fireEvent.click(screen.getByTestId('com-db-new-button'));
    fireEvent.click(screen.getByTestId('db-conn-save'));

    await waitFor(() => {
      expect(screen.getByTestId('db-conn-form-error')).toBeInTheDocument();
    });
  });

  it('suppression avec confirmation → carte retirée', async () => {
    render(<ComDatabasesPage />);

    fireEvent.click(screen.getByTestId('com-db-new-button'));
    fireEvent.change(screen.getByTestId('db-conn-name-input'), { target: { value: 'DB Test' } });
    fireEvent.change(screen.getByTestId('db-conn-host-input'), { target: { value: 'localhost' } });
    fireEvent.click(screen.getByTestId('db-conn-save'));

    await waitFor(() => expect(screen.getByText('DB Test')).toBeInTheDocument());

    const deleteButtons = screen.getAllByTitle('Supprimer');
    fireEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(screen.queryByText('DB Test')).not.toBeInTheDocument();
      expect(screen.getByTestId('com-db-empty')).toBeInTheDocument();
    });
  });
});
