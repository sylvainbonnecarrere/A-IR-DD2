/**
 * Tests composant WorkflowSaveButton — US-J10-E05 (Jalon 2, audit v3 §4.2).
 * Couvre les 3 rendus : manuel modifiable / auto loader / pastille verrouillée.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import { WorkflowSaveButton } from '../WorkflowSaveButton';
import { useWorkflowSaveStore } from '../../../stores/useWorkflowSaveStore';

jest.mock('../../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

describe('WorkflowSaveButton — US-J10-E05', () => {
  beforeEach(() => {
    useWorkflowSaveStore.getState().reset();
    useWorkflowSaveStore.getState().setSaveMode('manual');
  });

  it('pastille grise verrouillée en disabled (WF-05)', () => {
    render(<WorkflowSaveButton lifecycleState="disabled" onSaveManual={jest.fn()} />);
    const el = screen.getByTestId('workflow-save-indicator');
    expect(el).toHaveAttribute('data-state', 'locked');
    expect(el).toHaveAttribute('title', 'Modification désactivée dans cet état');
  });

  it('pastille grise verrouillée en published (lecture seule, WF-07)', () => {
    render(<WorkflowSaveButton lifecycleState="published" onSaveManual={jest.fn()} />);
    expect(screen.getByTestId('workflow-save-indicator')).toHaveAttribute('data-state', 'locked');
  });

  it('pastille grise verrouillée en publishing (verrouillé temporaire)', () => {
    render(<WorkflowSaveButton lifecycleState="publishing" onSaveManual={jest.fn()} />);
    expect(screen.getByTestId('workflow-save-indicator')).toHaveAttribute('data-state', 'locked');
  });

  it('pastille grise verrouillée si état indeterminé', () => {
    render(<WorkflowSaveButton lifecycleState={null} onSaveManual={jest.fn()} />);
    expect(screen.getByTestId('workflow-save-indicator')).toHaveAttribute('data-state', 'locked');
  });

  it('mode manuel + workshop : bouton S cliquable', () => {
    const onSave = jest.fn();
    render(<WorkflowSaveButton lifecycleState="workshop" onSaveManual={onSave} />);
    const btn = screen.getByTestId('workflow-save-button');
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('mode manuel + publish_failed : bouton S cliquable (WF-08, Atelier modifiable)', () => {
    const onSave = jest.fn();
    render(<WorkflowSaveButton lifecycleState="publish_failed" onSaveManual={onSave} />);
    expect(screen.getByTestId('workflow-save-button')).toBeInTheDocument();
  });

  it('mode manuel + isDirty : data-dirty=true et titre « modifications non enregistrées »', () => {
    useWorkflowSaveStore.getState().setDirty(true);
    render(<WorkflowSaveButton lifecycleState="workshop" onSaveManual={jest.fn()} />);
    const btn = screen.getByTestId('workflow-save-button');
    expect(btn).toHaveAttribute('data-dirty', 'true');
    expect(btn).toHaveAttribute('title', 'Modifications non enregistrées — cliquer pour sauvegarder');
  });

  it('mode auto + workshop : loader discret non cliquable (WF-03)', () => {
    useWorkflowSaveStore.getState().setSaveMode('auto');
    useWorkflowSaveStore.getState().setIndicator('saving');
    render(<WorkflowSaveButton lifecycleState="workshop" onSaveManual={jest.fn()} />);
    const el = screen.getByTestId('workflow-save-indicator');
    expect(el).toHaveAttribute('data-state', 'saving');
    expect(screen.queryByTestId('workflow-save-button')).not.toBeInTheDocument();
  });

  it('mode auto + erreur : data-state="error" (WF-04)', () => {
    useWorkflowSaveStore.getState().setSaveMode('auto');
    useWorkflowSaveStore.getState().markError('HTTP 500');
    render(<WorkflowSaveButton lifecycleState="workshop" onSaveManual={jest.fn()} />);
    expect(screen.getByTestId('workflow-save-indicator')).toHaveAttribute('data-state', 'error');
  });

  it('mode auto + saved : indicateur vert ✓', () => {
    useWorkflowSaveStore.getState().setSaveMode('auto');
    useWorkflowSaveStore.getState().markSaved();
    render(<WorkflowSaveButton lifecycleState="workshop" onSaveManual={jest.fn()} />);
    const el = screen.getByTestId('workflow-save-indicator');
    expect(el).toHaveAttribute('data-state', 'saved');
  });
});
