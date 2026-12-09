/**
 * Correctif QA 2026-12-08 — miroir des capacités modèle entre onglets :
 * le panneau « Fonctions provider/cloud » doit afficher TOUTES les capacités du
 * descripteur (availableCapabilities), y compris celles HORS CATALOG (repli de
 * libellé), comme le bloc « Capacités du modèle » de l'onglet Configuration.
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { LLMNativeFunctionsPanel } from '../../components/LLMNativeFunctionsPanel';
import { LLMCapability, LLMProvider } from '../../types';

describe('LLMNativeFunctionsPanel — miroir des capacités (2026-12-08)', () => {
  it('affiche une capacité hors CATALOG (repli de libellé) fournie par le descripteur', () => {
    render(
      <LLMNativeFunctionsPanel
        llmProvider={LLMProvider.Anthropic}
        model="claude-x"
        capabilities={[]}
        availableCapabilities={[LLMCapability.WebSearch, LLMCapability.ExtendedThinking]}
        onChangeSelectedCapabilities={jest.fn()}
      />,
    );
    // CATALOG : nom catalogué ; hors CATALOG : repli = valeur de l'enum, toujours visible
    expect(screen.getByText('Web Search')).toBeInTheDocument();
    expect(screen.getByText(LLMCapability.ExtendedThinking)).toBeInTheDocument();
    expect(screen.getByText(/miroir de l/i)).toBeInTheDocument();
  });

  it('le badge compte toutes les capacités disponibles (pas seulement le CATALOG)', () => {
    render(
      <LLMNativeFunctionsPanel
        llmProvider={LLMProvider.OpenAI}
        capabilities={[LLMCapability.WebSearch]}
        availableCapabilities={[LLMCapability.WebSearch, LLMCapability.ExtendedThinking, LLMCapability.PDFSupport]}
        onChangeSelectedCapabilities={jest.fn()}
      />,
    );
    expect(screen.getByText('1/3')).toBeInTheDocument();
  });

  it('toggle d’une capacité hors CATALOG appelle onChangeSelectedCapabilities', () => {
    const onChange = jest.fn();
    render(
      <LLMNativeFunctionsPanel
        llmProvider={LLMProvider.OpenAI}
        capabilities={[]}
        availableCapabilities={[LLMCapability.ExtendedThinking]}
        onChangeSelectedCapabilities={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: LLMCapability.ExtendedThinking }));
    expect(onChange).toHaveBeenCalledWith([LLMCapability.ExtendedThinking]);
  });
});
