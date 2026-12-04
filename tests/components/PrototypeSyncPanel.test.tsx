/**
 * US-J9-09 — composant `<PrototypeSyncPanel />` : indicateur « Profil Prototype »
 * + action « Synchroniser avec le prototype ».
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { PrototypeSyncPanel } from '../../components/llm/PrototypeSyncPanel';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      const interpolated = Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
      return Object.values(params).length > 0 && interpolated === key ? `${key}(${Object.values(params).join(',')})` : interpolated;
    },
  }),
}));

describe('US-J9-09 PrototypeSyncPanel', () => {
  it('affiche l’indicateur discret « Profil Prototype » avec le nom du prototype', () => {
    render(<PrototypeSyncPanel prototypeName="Assistant" customizedCount={0} onSync={() => {}} />);
    const indicator = screen.getByTestId('prototype-sync-indicator');
    expect(indicator.textContent).toContain('prototypeSync_indicator');
    expect(indicator.textContent).toContain('Assistant');
  });

  it('affiche le compteur de champs personnalisés quand > 0', () => {
    render(<PrototypeSyncPanel prototypeName="Assistant" customizedCount={2} onSync={() => {}} />);
    expect(screen.getByTestId('prototype-sync-customized-count').textContent).toContain('prototypeSync_customizedCount(2)');
  });

  it('n’affiche pas le compteur quand aucun champ personnalisé', () => {
    render(<PrototypeSyncPanel customizedCount={0} onSync={() => {}} />);
    expect(screen.queryByTestId('prototype-sync-customized-count')).toBeNull();
  });

  it('le bouton « Synchroniser avec le prototype » déclenche onSync', () => {
    const onSync = jest.fn();
    render(<PrototypeSyncPanel onSync={onSync} />);
    fireEvent.click(screen.getByTestId('prototype-sync-button'));
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it('bouton désactivé quand disabled', () => {
    render(<PrototypeSyncPanel onSync={() => {}} disabled />);
    expect(screen.getByTestId('prototype-sync-button')).toBeDisabled();
  });
});
