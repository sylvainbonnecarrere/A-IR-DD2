import React from 'react';

import { fireEvent, render, screen, act } from '@testing-library/react';

import { NotificationProvider, useNotifications } from '../../contexts/NotificationContext';
import { NotificationDisplay } from '../../components/NotificationDisplay';

/**
 * US-J10-E04 (audit v3 §2.2, §7) — toaster unifié :
 * - tones green/orange/red (+ blue info) ;
 * - déduplication par id fixe (`workflow-save`) : remplacement, pas d'empilement ;
 * - rouge persistant (duration: 0) ;
 * - ancrage SOUS #app-header (Header + bandeau Workflow Actuel).
 */

const Harness: React.FC = () => {
  const { addNotification } = useNotifications();
  return (
    <>
      <div id="app-header" data-testid="app-header" />
      <button
        data-testid="emit-save"
        onClick={() => addNotification({ id: 'workflow-save', type: 'success', title: 'Workflow enregistré', message: 'Sauvegarde OK' })}
      />
      <button
        data-testid="emit-save-updated"
        onClick={() => addNotification({ id: 'workflow-save', type: 'success', title: 'Modifications enregistrées', message: 'MAJ' })}
      />
      <button data-testid="emit-warning" onClick={() => addNotification({ type: 'warning', title: 'Attention', message: 'warn' })} />
      <button
        data-testid="emit-error-persistent"
        onClick={() =>
          addNotification({
            id: 'runtime-blocked',
            type: 'error',
            tone: 'red',
            duration: 0,
            title: 'Runtime bloqué',
            message: 'Mongo < 7.0',
          })
        }
      />
      <button
        data-testid="emit-link"
        onClick={() =>
          addNotification({
            type: 'error',
            duration: 0,
            title: 'Erreur',
            message: 'boom',
            link: { label: 'Monitoring Live', to: '/bos/monitoring-live?tab=overview' },
          })
        }
      />
      <NotificationDisplay />
    </>
  );
};

const renderHarness = () =>
  render(
    <NotificationProvider>
      <Harness />
    </NotificationProvider>,
  );

describe('NotificationDisplay US-J10-E04 (toaster unifié)', () => {
  beforeEach(() => {
    jest.useRealTimers();
  });

  it('mappe les types sur les tones green/orange/red (+ blue info)', () => {
    renderHarness();
    fireEvent.click(screen.getByTestId('emit-save'));
    expect(screen.getByTestId('notification-toast')).toHaveAttribute('data-tone', 'green');
    fireEvent.click(screen.getByTestId('emit-warning'));
    const toasts = screen.getAllByTestId('notification-toast');
    expect(toasts.some((toast) => toast.getAttribute('data-tone') === 'orange')).toBe(true);
  });

  it('déduplique sur id fixe workflow-save : un seul toast, contenu mis à jour', () => {
    renderHarness();
    fireEvent.click(screen.getByTestId('emit-save'));
    fireEvent.click(screen.getByTestId('emit-save-updated'));
    const toasts = screen.getAllByTestId('notification-toast');
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveAttribute('data-notification-id', 'workflow-save');
    expect(toasts[0]).toHaveTextContent('Modifications enregistrées');
  });

  it('rouge persistant (duration: 0) reste affiché après le délai par défaut', () => {
    jest.useFakeTimers();
    renderHarness();
    fireEvent.click(screen.getByTestId('emit-error-persistent'));
    expect(screen.getByTestId('notification-toast')).toHaveAttribute('data-tone', 'red');
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    // duration: 0 = persistant jusqu'à fermeture manuelle
    expect(screen.getByTestId('notification-toast')).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('s’ancre SOUS #app-header : top = header bottom + 12px (WF-12)', () => {
    const rectSpy = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ bottom: 100, top: 0, height: 100, width: 500, left: 0, right: 500, x: 0, y: 0 } as DOMRect);
    renderHarness();
    fireEvent.click(screen.getByTestId('emit-save'));
    const container = screen.getByTestId('notification-toasts');
    // header bottom = 100 → top = 112 (>= header bottom, jamais par-dessus)
    expect(container.style.top).toBe('112px');
    expect(container.className).toContain('right-4');
    rectSpy.mockRestore();
  });

  it('affiche le lien optionnel du toast', () => {
    renderHarness();
    fireEvent.click(screen.getByTestId('emit-link'));
    const link = screen.getByTestId('notification-toast-link');
    expect(link).toHaveAttribute('href', '/bos/monitoring-live?tab=overview');
    expect(link).toHaveTextContent('Monitoring Live');
  });
});
