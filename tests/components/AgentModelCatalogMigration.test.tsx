/**
 * US-J9-10 — Tests e2e composants de la migration depuis le catalogue :
 * - création d'agent avec un nouveau modèle servi par `GET /api/llm/models` ;
 * - workflow/prototype avec modèle déprécié → bannière « remplacé par X » + migration assistée ;
 * - badge « capacités non vérifiées » sur les modèles `provenance: 'inferred'`.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentFormModal } from '../../components/modals/AgentFormModal';
import { AgentConfigurationModal } from '../../components/modals/AgentConfigurationModal';
import { LLMCapability, LLMProvider, RobotId, type Agent, type LLMConfig, type LocalLLMProfile } from '../../types';
import type { UserFunction } from '../../types/function.types';
import type { ModelCatalogResponse } from '../../types/llm/modelCatalog.types';
import { authSessionStorage } from '../../utils/authSessionStorage';

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: jest.fn(() => ({
    t: (key: string, params?: Record<string, string | number>) => {
      if (!params) return key;
      return Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), key);
    },
  })),
}));

jest.mock('../../hooks/useAuth', () => ({
  useAuth: jest.fn(() => ({ user: { id: 'user-1' }, accessToken: 'token-1' })),
}));

jest.mock('../../hooks/useLMStudioDetection', () => ({
  useLMStudioDetection: jest.fn(() => ({ detection: null, isDetecting: false, redetect: jest.fn() })),
}));

jest.mock('../../contexts/NotificationContext', () => ({
  useNotifications: jest.fn(() => ({ addNotification: jest.fn() })),
}));

const llmConfigs: LLMConfig[] = [
  {
    provider: LLMProvider.OpenAI,
    enabled: true,
    apiKey: 'sk-test',
    capabilities: { [LLMCapability.Chat]: true, [LLMCapability.FunctionCalling]: true },
  },
];

const runtimeStoreState: Record<string, unknown> = {
  llmConfigs,
  localLLMProfiles: [],
  configModalInstanceId: 'inst-1',
  setConfigModalInstanceId: jest.fn(),
};

jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: jest.fn((selector?: (state: Record<string, unknown>) => unknown) =>
    selector ? selector(runtimeStoreState) : runtimeStoreState,
  ),
}));

const functionStoreState = { functions: [] as UserFunction[], isLoading: false, loadFunctions: jest.fn() };

jest.mock('../../stores/useFunctionStore', () => ({
  useFunctionStore: jest.fn((selector?: (state: typeof functionStoreState) => unknown) =>
    selector ? selector(functionStoreState) : functionStoreState,
  ),
}));

const prototypeAgent: Agent = {
  id: 'proto-1',
  name: 'Proto',
  role: 'Assistant',
  systemPrompt: 'Tu es un assistant.',
  llmProvider: LLMProvider.OpenAI,
  model: 'gpt-4o',
  capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling],
  tools: [],
  creator_id: RobotId.Archi,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

const designStoreState: Record<string, unknown> = {
  getResolvedInstance: jest.fn(() => ({
    instance: {
      id: 'inst-1',
      prototypeId: 'proto-1',
      name: 'Instance',
      position: { x: 0, y: 0 },
      isMinimized: false,
      isMaximized: false,
      configuration_json: {
        role: 'Assistant',
        model: 'gpt-4o',
        llmProvider: LLMProvider.OpenAI,
        systemPrompt: 'Tu es un assistant.',
        tools: [],
        capabilities: [LLMCapability.Chat],
        position: { x: 0, y: 0 },
      },
    },
    prototype: prototypeAgent,
  })),
  updateInstanceConfig: jest.fn(),
  updateAgentInstance: jest.fn(),
};

jest.mock('../../stores/useDesignStore', () => {
  const useDesignStore = jest.fn((selector?: (state: Record<string, unknown>) => unknown) =>
    selector ? selector(designStoreState) : designStoreState,
  );
  Object.assign(useDesignStore, { getState: jest.fn(() => designStoreState) });
  return { useDesignStore };
});

const catalogResponse: ModelCatalogResponse = {
  models: [
    {
      id: 'gpt-5',
      providerId: 'openai',
      displayName: 'GPT-5',
      family: 'gpt',
      status: 'active',
      limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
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
      supportedParameters: [],
      provenance: 'curated',
    },
    {
      id: 'gpt-4o',
      providerId: 'openai',
      displayName: 'GPT-4 Omni',
      family: 'gpt',
      status: 'deprecated',
      replacedBy: 'gpt-5',
      limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
      capabilities: {
        streaming: true,
        toolCalling: true,
        strictStructuredOutputs: false,
        vision: true,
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
      supportedParameters: [],
      provenance: 'curated',
    },
    {
      id: 'gpt-5-nano-unknown',
      providerId: 'openai',
      displayName: 'GPT-5 Nano',
      family: 'gpt',
      status: 'active',
      limits: { contextWindow: 128_000, maxOutputTokens: 4_000 },
      capabilities: {
        streaming: true,
        toolCalling: false,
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
      supportedParameters: [],
      provenance: 'inferred',
    },
  ],
  aliases: [{ alias: 'gpt-4-turbo', targetModelId: 'gpt-5', providerId: 'openai', source: 'seed' }],
  generatedAt: '2026-12-03T12:00:00.000Z',
};

const originalFetch = global.fetch;

beforeEach(() => {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/llm/models')) {
      return { ok: true, status: 200, json: async () => catalogResponse };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }) as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

const existingAgent: Agent = {
  ...prototypeAgent,
  id: 'agent-1',
  model: 'gpt-4o',
};

const emptyLocalProfiles: LocalLLMProfile[] = [];

// QA 2026-12-08 : session factice pour que fetchModelCatalog ne bascule pas en repli invité
// (le catalogue /api/llm/models est requireAuth ; sans session = catalogue vide, 0 requête).
beforeEach(() => {
  // Lot L2 : session factice en mémoire (plus de localStorage).
  authSessionStorage.clear();
  authSessionStorage.write({
    user: { id: 'u-test', email: 'u-test@test.local', role: 'user' as const },
    accessToken: 'test-token',
    refreshToken: 'rt',
  });
});

describe('US-J9-10 — création agent via le catalogue (AgentFormModal)', () => {
  it('sert la liste des modèles depuis GET /api/llm/models (nouveau modèle + badges)', async () => {
    render(
      <AgentFormModal
        onClose={jest.fn()}
        onSave={jest.fn()}
        llmConfigs={llmConfigs}
        existingAgent={null}
        localLLMProfiles={emptyLocalProfiles}
      />,
    );

    const modelSelect = (await screen.findByLabelText('agentForm_modelLabel')) as HTMLSelectElement;
    await waitFor(() => {
      const options = Array.from(modelSelect.options).map((o) => o.value);
      expect(options).toContain('gpt-5');
      expect(options).toContain('gpt-4o');
      expect(options).toContain('gpt-5-nano-unknown');
    });

    const optionTexts = Array.from(modelSelect.options).map((o) => o.textContent ?? '');
    expect(optionTexts.some((label) => label.includes('llmModelOption_deprecatedBadge'))).toBe(true);
    expect(optionTexts.some((label) => label.includes('llmModelOption_inferredBadge'))).toBe(true);
  });
});

describe('US-J9-10 — modèle déprécié : bannière + migration assistée', () => {
  it('AgentFormModal : bannière « remplacé par » + action migrer vers replacedBy', async () => {
    render(
      <AgentFormModal
        onClose={jest.fn()}
        onSave={jest.fn()}
        llmConfigs={llmConfigs}
        existingAgent={existingAgent}
        localLLMProfiles={emptyLocalProfiles}
      />,
    );

    const banner = await screen.findByTestId('llm-banner-deprecated');
    expect(banner.textContent).toContain('llmBanner_deprecated_replacedBy');

    const modelSelect = (await screen.findByLabelText('agentForm_modelLabel')) as HTMLSelectElement;
    await waitFor(() => expect(modelSelect.value).toBe('gpt-4o'));

    fireEvent.click(screen.getByTestId('llm-banner-deprecated-migrate'));
    await waitFor(() => expect(modelSelect.value).toBe('gpt-5'));
  });

  it('AgentConfigurationModal (nœud workflow) : bannière + migration vers le modèle de remplacement', async () => {
    render(<AgentConfigurationModal llmConfigs={llmConfigs} />);

    const banner = await screen.findByTestId('llm-banner-deprecated', {}, { timeout: 5000 });
    expect(banner.textContent).toContain('llmBanner_deprecated_replacedBy');

    // Le <select> modèle est le second select de l'onglet config (après celui du provider)
    const modelSelect = document.querySelectorAll('select')[1] as HTMLSelectElement;
    await waitFor(() => expect(modelSelect.value).toBe('gpt-4o'));
    fireEvent.click(screen.getByTestId('llm-banner-deprecated-migrate'));

    await waitFor(() => expect(modelSelect.value).toBe('gpt-5'));
  });
});
