/**
 * US-J9-13 — tests des 3 parcours du prototype (create/edit) :
 * 1. cloud  : select modèle dynamique depuis le catalogue (alias résolu, badge deprecated),
 *             capabilities descripteur-driven affichées au choix du modèle, défaut = toutes
 *             supportées, persistées dans le payload de save ;
 * 2. local  : création d'agent local (profil LMStudio) non cassée ;
 * 3. template : édition d'un template (id 'temp') avec alias legacy résolu vers l'id canonique.
 * Spec UX QA 2026-12-07 : les selects LLM passent par SearchableSelect (test ids `<id>-select`).
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentFormModal } from '../../components/modals/AgentFormModal';
import { LLMCapability, LLMProvider, RobotId, type Agent, type LLMConfig, type LocalLLMProfile } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import type { LegacyModelAlias } from '../../types/llm/modelCatalog.types';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: jest.fn(() => ({
    t: (key: string) => key,
  })),
}));

jest.mock('../../hooks/useAuth', () => ({
  useAuth: jest.fn(() => ({
    user: { id: 'user-1' },
    accessToken: 'token-1',
  })),
}));

jest.mock('../../hooks/useLMStudioDetection', () => ({
  useLMStudioDetection: jest.fn(() => ({
    detection: null,
    isDetecting: false,
    redetect: jest.fn(),
  })),
}));

// États module-stables : un nouveau tableau à chaque render = boucle infinie d'effets (insight-17 §1)
const runtimeStoreState = {
  llmConfigs: [] as LLMConfig[],
  localLLMProfiles: [] as LocalLLMProfile[],
};

jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: jest.fn((selector: (state: typeof runtimeStoreState) => unknown) => selector(runtimeStoreState)),
}));

const functionStoreState = {
  functions: [] as unknown[],
  isLoading: false,
  loadFunctions: jest.fn(),
};

jest.mock('../../stores/useFunctionStore', () => ({
  useFunctionStore: jest.fn((selector?: (state: typeof functionStoreState) => unknown) =>
    selector ? selector(functionStoreState) : functionStoreState,
  ),
}));

jest.mock('../../services/lmStudioModelCatalog', () => ({
  LMSTUDIO_STATIC_MODELS: [],
  getLMStudioMergedModels: jest.fn(async () => []),
}));

const mockCatalog: { models: ModelDescriptor[]; aliases: LegacyModelAlias[] } = {
  models: [],
  aliases: [],
};

jest.mock('../../hooks/useModelCatalog', () => ({
  useModelCatalog: () => ({
    models: mockCatalog.models,
    aliases: mockCatalog.aliases,
    generatedAt: '2026-12-07T00:00:00.000Z',
    loading: false,
    error: null,
    refresh: jest.fn(async () => undefined),
    findDescriptor: (providerId: string, modelId: string) => {
      if (!modelId) return null;
      const scoped = mockCatalog.models.find((m) => m.providerId === providerId && m.id === modelId);
      return scoped ?? mockCatalog.models.find((m) => m.id === modelId) ?? null;
    },
    resolveAlias: (modelId: string, providerId?: string) => {
      const alias = mockCatalog.aliases.find((a) => a.alias === modelId && (!providerId || !a.providerId || a.providerId === providerId));
      return alias ? alias.targetModelId : null;
    },
    modelsForProvider: (providerId: string) =>
      mockCatalog.models
        .filter((m) => m.providerId === providerId)
        .sort((a, b) => {
          const rank = (m: ModelDescriptor) => (m.status === 'deprecated' ? 1 : 0);
          return rank(a) - rank(b) || a.id.localeCompare(b.id);
        }),
  }),
}));

const baseCapabilities = {
  streaming: true,
  toolCalling: false,
  strictStructuredOutputs: false,
  vision: false,
  reasoning: false,
  promptCaching: false,
  audio: false,
  imageGeneration: false,
  imageModification: false,
  videoGeneration: false,
  mapsGrounding: false,
  webSearchGrounding: false,
  webFetch: false,
  webSearchTool: false,
  voiceInput: false,
};

function makeDescriptor(id: string, overrides: Partial<ModelDescriptor> = {}): ModelDescriptor {
  return {
    id,
    providerId: 'openai',
    displayName: id,
    family: 'gpt',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 16_384 },
    capabilities: { ...baseCapabilities, ...(overrides.capabilities ?? {}) },
    supportedParameters: [],
    provenance: 'curated',
    ...overrides,
  };
}

const gpt5 = makeDescriptor('gpt-5', {
  displayName: 'GPT-5',
  capabilities: { ...baseCapabilities, toolCalling: true, strictStructuredOutputs: true, vision: true },
});
const gpt4oDeprecated = makeDescriptor('gpt-4o', {
  displayName: 'GPT-4o',
  status: 'deprecated',
  replacedBy: 'gpt-5',
});

const openAIConfig: LLMConfig = {
  provider: LLMProvider.OpenAI,
  enabled: true,
  hasApiKey: true,
  capabilities: {
    [LLMCapability.Chat]: true,
  },
};

const EMPTY_PROFILES: LocalLLMProfile[] = [];

const localProfile: LocalLLMProfile = {
  id: 'profile-1',
  name: 'Ollama local',
  endpoint: 'http://127.0.0.1:11434',
  capabilities: {
    [LLMCapability.Chat]: true,
    [LLMCapability.FunctionCalling]: true,
  },
  enabled: true,
  detectedModel: 'llama3.2:latest',
  isLocalEndpoint: true,
};

const lmStudioConfig: LLMConfig = {
  provider: LLMProvider.LMStudio,
  enabled: true,
  localEndpoint: 'http://127.0.0.1:1234',
  capabilities: {
    [LLMCapability.Chat]: true,
  },
};

describe('AgentFormModal US-J9-13', () => {
  beforeEach(() => {
    mockCatalog.models = [gpt5, gpt4oDeprecated];
    mockCatalog.aliases = [{ alias: 'gpt-4-turbo', targetModelId: 'gpt-5', providerId: 'openai', source: 'seed' }];
  });

  it('parcours cloud : select modèle dynamique (tri FR + badge deprecated), capabilities du modèle au choix, défaut toutes supportées, save OK', async () => {
    const onSave = jest.fn();
    render(
      <AgentFormModal
        onClose={jest.fn()}
        onSave={onSave}
        llmConfigs={[openAIConfig]}
        existingAgent={null}
        localLLMProfiles={EMPTY_PROFILES}
      />,
    );

    const modelSelect = screen.getByTestId('llm-model-select') as HTMLSelectElement;
    // Tri alphabétique FR + badge deprecated sur le modèle déprécié
    const optionLabels = Array.from(modelSelect.options).map((o) => o.textContent ?? '');
    expect(optionLabels).toEqual(['GPT-4o (llmModelOption_deprecatedBadge)', 'GPT-5']);

    // Défaut : premier modèle actif du catalogue, toutes ses capabilities sélectionnées
    expect(modelSelect.value).toBe('gpt-5');
    const checkedCaps = screen.getAllByRole('checkbox').filter((c) => (c as HTMLInputElement).checked);
    // Chat (fixe) + FunctionCalling + StructuredOutputs + OutputFormatting + FileUpload + URLAnalysis + OCR (vision)
    expect(checkedCaps.length).toBe(7);

    // Au choix d'un autre modèle, ses capabilities remplacent la sélection (défaut = toutes supportées)
    fireEvent.change(modelSelect, { target: { value: 'gpt-4o' } });
    const afterSwitch = screen.getAllByRole('checkbox').filter((c) => (c as HTMLInputElement).checked);
    expect(afterSwitch.length).toBe(1); // Chat uniquement (gpt-4o : streaming seul)

    // Retour sur gpt-5 : toutes ses capabilities réactivées par défaut
    fireEvent.change(modelSelect, { target: { value: 'gpt-5' } });
    const restored = screen.getAllByRole('checkbox').filter((c) => (c as HTMLInputElement).checked);
    expect(restored.length).toBe(7);

    fireEvent.change(screen.getByLabelText('agentForm_nameLabel'), { target: { value: 'Agent cloud' } });
    fireEvent.click(screen.getByRole('button', { name: 'agentForm_createButton' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        llmProvider: LLMProvider.OpenAI,
        model: 'gpt-5',
        capabilities: expect.arrayContaining([
          LLMCapability.Chat,
          LLMCapability.FunctionCalling,
          LLMCapability.StructuredOutputs,
          LLMCapability.OutputFormatting,
          LLMCapability.FileUpload,
          LLMCapability.URLAnalysis,
          LLMCapability.OCR,
        ]),
      }),
      undefined,
    );
  });

  it('parcours local : création avec profil LMStudio (détection conservée), save OK', async () => {
    const onSave = jest.fn();
    render(
      <AgentFormModal
        onClose={jest.fn()}
        onSave={onSave}
        llmConfigs={[lmStudioConfig]}
        existingAgent={null}
        localLLMProfiles={[localProfile]}
      />,
    );

    // Le provider local est proposé via sa valeur composite 'local:<id>'
    const providerSelect = screen.getByTestId('llm-provider-select') as HTMLSelectElement;
    expect(providerSelect.value).toBe('local:profile-1');
    expect(Array.from(providerSelect.options).some((o) => o.textContent === 'Ollama local')).toBe(true);

    // Modèle détecté du profil affiché (pas de select cassé)
    expect(screen.getByText('llama3.2:latest')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('agentForm_nameLabel'), { target: { value: 'Agent local' } });
    fireEvent.click(screen.getByRole('button', { name: 'agentForm_createButton' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        llmProvider: LLMProvider.LMStudio,
        model: 'llama3.2:latest',
        localLLMProfileId: 'profile-1',
        capabilities: expect.arrayContaining([LLMCapability.Chat, LLMCapability.FunctionCalling]),
      }),
      undefined,
    );
  });

  it("parcours template : édition (id 'temp') avec alias legacy résolu vers l'id canonique, save OK", async () => {
    const templateAgent: Agent = {
      id: 'temp',
      name: 'Template agent',
      role: 'Template',
      systemPrompt: 'Tu es un template.',
      llmProvider: LLMProvider.OpenAI,
      model: 'gpt-4-turbo',
      capabilities: [LLMCapability.FunctionCalling],
      tools: [],
      creator_id: RobotId.Archi,
      created_at: '2026-05-13T09:00:00.000Z',
      updated_at: '2026-05-13T09:30:00.000Z',
    };
    const onSave = jest.fn();
    render(
      <AgentFormModal
        onClose={jest.fn()}
        onSave={onSave}
        llmConfigs={[openAIConfig]}
        existingAgent={templateAgent}
        localLLMProfiles={EMPTY_PROFILES}
      />,
    );

    await waitFor(() => {
      expect((screen.getByTestId('llm-model-select') as HTMLSelectElement).value).toBe('gpt-5');
    });

    fireEvent.click(screen.getByRole('button', { name: 'agentForm_saveButton' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-5',
        capabilities: expect.arrayContaining([LLMCapability.Chat, LLMCapability.FunctionCalling]),
      }),
      'temp',
    );
  });
});
