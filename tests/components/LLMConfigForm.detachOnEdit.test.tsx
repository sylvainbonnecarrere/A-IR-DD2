/**
 * US-J9-09 — `<LLMConfigForm />` en mode detach-on-edit : badge
 * « Personnalisé (Workflow) » + « Réinitialiser selon le prototype » par champ,
 * et rappel `onFieldEdited` à la première modification d'un paramètre.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { LLMConfigForm } from '../../components/llm/LLMConfigForm';
import { llmParamField } from '../../utils/llm/prototypeSync';
import type { LLMExecutionConfig, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
    },
  }),
}));

const descriptor: ModelDescriptor = {
  id: 'gpt-5',
  providerId: 'openai',
  displayName: 'GPT-5',
  family: 'gpt',
  status: 'active',
  limits: { contextWindow: 400_000, maxOutputTokens: 128_000 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: true,
    vision: true,
    audio: false,
    reasoning: true,
    promptCaching: true,
    imageGeneration: false,
    imageModification: false,
    videoGeneration: false,
    mapsGrounding: false,
    webSearchGrounding: false,
    webFetch: false,
    webSearchTool: false,
    voiceInput: false,
  },
  supportedParameters: [
    { name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 1, step: 0.1, defaultValue: 0.7 },
    { name: 'enableTools', label: 'Tools', control: 'toggle', defaultValue: true },
  ],
  pricing: { inputPerMillion: 1, outputPerMillion: 2, currency: 'USD' },
  provenance: 'curated',
};

const baseConfig: LLMExecutionConfig = { temperature: 0.7, enableTools: true };

describe('US-J9-09 LLMConfigForm — detach-on-edit', () => {
  it('badge « Personnalisé (Workflow) » + bouton reset uniquement sur le champ personnalisé', () => {
    render(
      <LLMConfigForm
        descriptor={descriptor}
        config={baseConfig}
        onChange={() => {}}
        customizedFields={[llmParamField('temperature')]}
        onResetField={() => {}}
      />,
    );
    expect(screen.getByTestId('llm-param-temperature-customized')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-temperature-reset')).toBeInTheDocument();
    expect(screen.queryByTestId('llm-param-enableTools-customized')).toBeNull();
    expect(screen.queryByTestId('llm-param-enableTools-reset')).toBeNull();
  });

  it('aucun badge sans customizedFields (rétrocompat)', () => {
    render(<LLMConfigForm descriptor={descriptor} config={baseConfig} onChange={() => {}} />);
    expect(screen.queryByTestId('llm-param-temperature-customized')).toBeNull();
  });

  it('modifier un champ appelle onChange + onFieldEdited avec `llmExecutionConfig.<param>`', () => {
    const onChange = jest.fn();
    const onFieldEdited = jest.fn();
    render(<LLMConfigForm descriptor={descriptor} config={baseConfig} onChange={onChange} onFieldEdited={onFieldEdited} />);
    fireEvent.click(screen.getByTestId('llm-param-enableTools').querySelector('input') as HTMLInputElement);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onFieldEdited).toHaveBeenCalledWith(llmParamField('enableTools'));
  });

  it('le bouton reset appelle onResetField avec le champ concerné', () => {
    const onResetField = jest.fn();
    render(
      <LLMConfigForm
        descriptor={descriptor}
        config={baseConfig}
        onChange={() => {}}
        customizedFields={[llmParamField('temperature')]}
        onResetField={onResetField}
      />,
    );
    fireEvent.click(screen.getByTestId('llm-param-temperature-reset'));
    expect(onResetField).toHaveBeenCalledWith(llmParamField('temperature'));
  });
});
