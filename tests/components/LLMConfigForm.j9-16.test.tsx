import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { LLMConfigForm } from '../../components/llm/LLMConfigForm';
import type { LLMExecutionConfig, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
    },
  }),
}));

const model: ModelDescriptor = {
  id: 'claude-x',
  providerId: 'anthropic',
  displayName: 'Claude X',
  family: 'claude',
  status: 'active',
  limits: { contextWindow: 200_000, maxOutputTokens: 8_192 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: false,
    vision: false,
    audio: false,
    reasoning: false,
    promptCaching: false,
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
    // max du descripteur volontairement supérieur à limits.maxOutputTokens : le clamp US-J9-16 doit gagner
    { name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1, max: 64_000, defaultValue: 4_096 },
  ],
  provenance: 'curated',
};

const config: LLMExecutionConfig = { modelId: model.id, providerId: model.providerId };

describe('US-J9-16 — plafond tokens/coût dans <LLMConfigForm />', () => {
  it('maxTokens est clampé à limits.maxOutputTokens du descripteur (8 192 < max param 64 000)', () => {
    render(<LLMConfigForm descriptor={model} config={config} onChange={() => {}} />);
    const input = screen.getByTestId('llm-param-maxTokens').querySelector('input[type="number"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.max).toBe('8192');
  });

  it('rend le champ maxCostUsd quand budgetCap est fourni et remonte la valeur (nombre, ou undefined si vidé)', () => {
    const onChange = jest.fn();
    render(
      <LLMConfigForm descriptor={model} config={config} onChange={() => {}} budgetCap={{ value: 2.5, onChange }} />,
    );
    const input = screen.getByTestId('llm-budget-cap').querySelector('input#llm-budget-cap-maxCostUsd') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('2.5');
    expect(input.min).toBe('0');

    fireEvent.change(input, { target: { value: '5' } });
    expect(onChange).toHaveBeenCalledWith(5);

    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('ne rend pas le champ maxCostUsd sans budgetCap (rétrocompatible)', () => {
    render(<LLMConfigForm descriptor={model} config={config} onChange={() => {}} />);
    expect(screen.queryByTestId('llm-budget-cap')).toBeNull();
  });
});
