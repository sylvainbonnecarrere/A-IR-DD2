import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { LLMConfigForm } from '../../components/llm/LLMConfigForm';
import { InferredModelNotice, ModelDeprecatedBanner, NormalizationAdjustmentsBanner } from '../../components/llm/ModelDescriptorBanners';
import type { LLMExecutionConfig, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      const interpolated = Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
      return Object.values(params).length > 0 && interpolated === key ? `${key}(${Object.values(params).join(',')})` : interpolated;
    },
  }),
}));

const reasoningModel: ModelDescriptor = {
  id: 'claude-sonnet-5-5',
  providerId: 'anthropic',
  displayName: 'Claude Sonnet 5.5',
  family: 'claude',
  status: 'active',
  limits: { contextWindow: 200_000, maxOutputTokens: 64_000 },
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
    { name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1, max: 64_000, defaultValue: 4_096 },
    {
      name: 'reasoningEffort',
      label: 'Reasoning effort',
      control: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' },
      ],
      defaultValue: 'low',
    },
    {
      name: 'thinkingBudgetTokens',
      label: 'Budget thinking',
      control: 'number',
      min: 1_024,
      disables: [{ parameters: ['temperature'] }],
    },
    { name: 'enableTools', label: 'Tools', control: 'toggle', defaultValue: true },
    {
      name: 'responseFormat',
      label: 'Format',
      control: 'select',
      options: [
        { value: 'text', label: 'Text' },
        { value: 'json_schema', label: 'JSON schema' },
      ],
      visibleWhen: [{ parameter: 'reasoningEffort', op: 'not_equals', value: 'none' }],
    },
    { name: 'jsonSchema', label: 'JSON schema', control: 'json_schema' },
  ],
  provenance: 'curated',
};

const deprecatedModel: ModelDescriptor = {
  ...reasoningModel,
  id: 'gpt-4o-old',
  displayName: 'GPT-4o (old)',
  status: 'deprecated',
  replacedBy: 'gpt-5',
};

describe('US-J9-08 — <LLMConfigForm /> polymorphe piloté par le descripteur', () => {
  it('rend un champ par paramètre visible (slider, number, select, toggle, json_schema) — sans `if provider`', () => {
    const config: LLMExecutionConfig = { modelId: reasoningModel.id, reasoningEffort: 'low' };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={() => {}} />);

    expect(screen.getByTestId('llm-config-form')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-temperature')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-maxTokens')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-reasoningEffort')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-thinkingBudgetTokens')).toBeInTheDocument();
    expect(screen.getByTestId('llm-param-enableTools')).toBeInTheDocument();
    // visibleWhen : responseFormat visible car reasoningEffort = 'low' (≠ 'none')
    expect(screen.getByTestId('llm-param-responseFormat')).toBeInTheDocument();
  });

  it("masque les paramètres dont visibleWhen n'est pas satisfait", () => {
    const config: LLMExecutionConfig = { modelId: reasoningModel.id, reasoningEffort: 'none' };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={() => {}} />);
    expect(screen.queryByTestId('llm-param-responseFormat')).toBeNull();
  });

  it('émet la config complète au changement de slider (temperature)', () => {
    const onChange = jest.fn();
    const config: LLMExecutionConfig = { modelId: reasoningModel.id, temperature: 0.7 };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={onChange} />);

    const slider = screen.getByTestId('llm-param-temperature').querySelector('input[type="range"]') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '0.3' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ temperature: 0.3 }));
  });

  it('émet la valeur du select (reasoningEffort) et du toggle (enableTools)', () => {
    const onChange = jest.fn();
    const config: LLMExecutionConfig = { modelId: reasoningModel.id, reasoningEffort: 'low', enableTools: true };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={onChange} />);

    fireEvent.change(screen.getByTestId('llm-param-reasoningEffort').querySelector('select') as HTMLSelectElement, {
      target: { value: '"high"' },
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ reasoningEffort: 'high' }));

    fireEvent.click(screen.getByTestId('llm-param-enableTools').querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enableTools: false }));
  });

  it("json_schema : JSON invalide = erreur affichée, pas d'émission ; JSON valide = émission", () => {
    const onChange = jest.fn();
    const config: LLMExecutionConfig = { modelId: reasoningModel.id };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={onChange} />);

    const textarea = screen.getByTestId('llm-param-jsonSchema').querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '{invalid' } });
    expect(screen.getByRole('alert')).toHaveTextContent('llmConfigForm_jsonInvalid');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(textarea, { target: { value: '{"type":"object"}' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ jsonSchema: { type: 'object' } }));
  });

  it('variantes full/compact : attribut data-variant porté par le composant', () => {
    const config: LLMExecutionConfig = { modelId: reasoningModel.id };
    const { rerender } = render(<LLMConfigForm variant="full" descriptor={reasoningModel} config={config} onChange={() => {}} />);
    expect(screen.getByTestId('llm-config-form')).toHaveAttribute('data-variant', 'full');
    rerender(<LLMConfigForm variant="compact" descriptor={reasoningModel} config={config} onChange={() => {}} />);
    expect(screen.getByTestId('llm-config-form')).toHaveAttribute('data-variant', 'compact');
  });

  it('sans descripteur : état prudent affiché (aucun champ imposé)', () => {
    render(<LLMConfigForm descriptor={null} config={{}} onChange={() => {}} />);
    expect(screen.getByTestId('llm-config-form-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('llm-config-form')).toBeNull();
  });

  it('indice des paramètres désactivés (disables[]) affiché quand thinkingBudgetTokens est réglé', () => {
    const config: LLMExecutionConfig = { modelId: reasoningModel.id, thinkingBudgetTokens: 8_192 };
    render(<LLMConfigForm descriptor={reasoningModel} config={config} onChange={() => {}} />);
    expect(screen.getByTestId('llm-config-form-disabled-hint')).toHaveTextContent('temperature');
  });

  it('PREUVE démo : 3 modèles différents rendus par le MÊME composant (champs pilotés par le descripteur uniquement)', () => {
    const geminiLike: ModelDescriptor = {
      ...reasoningModel,
      id: 'gemini-3-pro',
      providerId: 'gemini',
      displayName: 'Gemini 3 Pro',
      supportedParameters: [
        { name: 'temperature', label: 'Temperature', control: 'slider', min: 0, max: 2, step: 0.1, defaultValue: 1 },
        {
          name: 'reasoningEffort',
          label: 'Reasoning',
          control: 'select',
          options: [
            { value: 'none', label: 'Off' },
            { value: 'high', label: 'High' },
          ],
        },
      ],
    };
    const minimalLocal: ModelDescriptor = {
      ...reasoningModel,
      id: 'qwen-local',
      providerId: 'lmstudio',
      displayName: 'Qwen local',
      provenance: 'inferred',
      supportedParameters: [{ name: 'maxTokens', label: 'Max tokens', control: 'number', min: 1 }],
    };

    const first = render(<LLMConfigForm descriptor={reasoningModel} config={{ modelId: reasoningModel.id }} onChange={() => {}} />);
    expect(screen.getByTestId('llm-param-thinkingBudgetTokens')).toBeInTheDocument();
    first.unmount();

    const second = render(<LLMConfigForm descriptor={geminiLike} config={{ modelId: geminiLike.id }} onChange={() => {}} />);
    expect(screen.getByTestId('llm-param-temperature')).toBeInTheDocument();
    expect(screen.queryByTestId('llm-param-thinkingBudgetTokens')).toBeNull();
    second.unmount();

    render(<LLMConfigForm descriptor={minimalLocal} config={{ modelId: minimalLocal.id }} onChange={() => {}} />);
    expect(screen.getByTestId('llm-param-maxTokens')).toBeInTheDocument();
    expect(screen.queryByTestId('llm-param-temperature')).toBeNull();
  });
});

describe("US-J9-08 — bannières d'état du descripteur", () => {
  it('modèle déprécié : bannière + replacedBy + action migrer', () => {
    const onMigrate = jest.fn();
    render(<ModelDeprecatedBanner descriptor={deprecatedModel} onMigrate={onMigrate} />);
    expect(screen.getByTestId('llm-banner-deprecated')).toHaveTextContent('gpt-5');
    fireEvent.click(screen.getByTestId('llm-banner-deprecated-migrate'));
    expect(onMigrate).toHaveBeenCalledWith('gpt-5');
  });

  it('modèle actif : pas de bannière de dépréciation', () => {
    const { container } = render(<ModelDeprecatedBanner descriptor={reasoningModel} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('provenance inferred : notice prudente ; curated : rien', () => {
    const inferred: ModelDescriptor = { ...reasoningModel, provenance: 'inferred' };
    const { container, rerender } = render(<InferredModelNotice descriptor={inferred} />);
    expect(screen.getByTestId('llm-banner-inferred')).toBeInTheDocument();
    rerender(<InferredModelNotice descriptor={reasoningModel} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('ajustements de normalisation : liste + actions accepter/corriger', () => {
    const onAccept = jest.fn();
    const onCorrect = jest.fn();
    render(
      <NormalizationAdjustmentsBanner
        model="gpt-5"
        adjustments={[{ field: 'temperature', rule: 'temperature-vs-reasoning', reason: 'exclusif', previousValue: 0.8 }]}
        onAccept={onAccept}
        onCorrect={onCorrect}
      />,
    );
    expect(screen.getByTestId('llm-banner-normalization')).toBeInTheDocument();
    expect(screen.getByTestId('llm-banner-normalization-item-temperature')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('llm-banner-normalization-accept'));
    expect(onAccept).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('llm-banner-normalization-correct'));
    expect(onCorrect).toHaveBeenCalled();
  });
});
