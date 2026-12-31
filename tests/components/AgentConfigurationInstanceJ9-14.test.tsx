/**
 * US-J9-14 — tests composant de l'onglet Configuration de l'instance (QA test 3) :
 * - select modèle dynamique depuis le catalogue + recherche (SearchableSelect, spec UX 2026-12-07) ;
 * - capabilities affichées dynamiquement depuis le descripteur du modèle choisi ;
 * - changement de modèle SANS surcharge → re-dérivation depuis le NOUVEAU descripteur (non tracée) ;
 * - toggle d'une capability → surcharge tracée dans `customizedFields` ('capabilities').
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentConfigurationModal } from '../../components/modals/AgentConfigurationModal';
import { LLMCapability, LLMProvider, RobotId, type Agent, type LLMConfig } from '../../types';
import type { UserFunction } from '../../types/function.types';
import type { ModelCatalogResponse } from '../../types/llm/modelCatalog.types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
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
  model: 'gpt-5',
  capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling],
  tools: [],
  creator_id: RobotId.Archi,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

const updateAgentInstance = jest.fn();
const updateInstanceConfig = jest.fn();

const designStoreState: Record<string, unknown> = {
  getResolvedInstance: jest.fn(() => ({
    instance: {
      id: 'inst-1',
      prototypeId: 'proto-1',
      prototypeVersion: '2026-12-01T00:00:00.000Z',
      customizedFields: [] as string[],
      name: 'Instance',
      position: { x: 0, y: 0 },
      isMinimized: false,
      isMaximized: false,
      configuration_json: {
        role: 'Assistant',
        model: 'gpt-5',
        llmProvider: LLMProvider.OpenAI,
        systemPrompt: 'Tu es un assistant.',
        tools: [],
        capabilities: [LLMCapability.Chat],
        position: { x: 0, y: 0 },
      },
    },
    prototype: prototypeAgent,
  })),
  updateInstanceConfig,
  updateAgentInstance,
};

jest.mock('../../stores/useDesignStore', () => {
  const useDesignStore = jest.fn((selector?: (state: Record<string, unknown>) => unknown) =>
    selector ? selector(designStoreState) : designStoreState,
  );
  Object.assign(useDesignStore, { getState: jest.fn(() => designStoreState) });
  return { useDesignStore };
});

const modelEntry = (id: string, displayName: string, overrides: Record<string, unknown>): ModelDescriptor =>
  ({
    id,
    providerId: 'openai',
    displayName,
    family: 'gpt',
    status: 'active',
    limits: { contextWindow: 128_000, maxOutputTokens: 16_000 },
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
      ...((overrides.capabilities as Record<string, unknown> | undefined) ?? {}),
    },
    supportedParameters: [],
    provenance: 'curated',
    ...overrides,
  }) as ModelDescriptor;

const catalogResponse: ModelCatalogResponse = {
  models: [
    modelEntry('gpt-5', 'GPT-5', { capabilities: { toolCalling: true, vision: true, strictStructuredOutputs: true } }),
    modelEntry('gpt-4o', 'GPT-4 Omni', { status: 'deprecated', replacedBy: 'gpt-5' }),
    modelEntry('gpt-5-nano-unknown', 'GPT-5 Nano', { provenance: 'inferred' }),
  ],
  aliases: [],
  generatedAt: '2026-12-07T12:00:00.000Z',
};

const originalFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/llm/models')) {
      return { ok: true, status: 200, json: async () => catalogResponse };
    }
    if (url.includes('/api/agent-instances/')) {
      return { ok: true, status: 200, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }) as unknown as jest.Mock;
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

const capabilityCheckbox = (label: string): HTMLInputElement => {
  const input = Array.from(document.querySelectorAll('input[type="checkbox"]')).find((el) =>
    (el as HTMLInputElement).closest('label')?.textContent?.startsWith(label),
  );
  if (!input) throw new Error(`checkbox introuvable pour ${label}`);
  return input as HTMLInputElement;
};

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

describe('US-J9-14 — onglet Configuration de l\u2019instance (QA test 3)', () => {
  it('select modèle dynamique (catalogue) + recherche + tri alphabétique FR + caps dynamiques du descripteur', async () => {
    render(<AgentConfigurationModal llmConfigs={llmConfigs} />);

    const modelSelect = (await screen.findByTestId('agent-config-model-select')) as HTMLSelectElement;
    await waitFor(() => {
      const values = Array.from(modelSelect.options).map((o) => o.value);
      expect(values).toEqual(expect.arrayContaining(['gpt-5', 'gpt-4o', 'gpt-5-nano-unknown']));
    });

    // Tri alphabétique FR (SearchableSelect) : GPT-4 Omni < GPT-5 < GPT-5 Nano
    const values = Array.from(modelSelect.options).map((o) => o.value);
    expect(values).toEqual(['gpt-4o', 'gpt-5', 'gpt-5-nano-unknown']);

    // Champ de recherche (spec UX 2026-12-07) : filtre les options
    const searchInput = screen.getByTestId('agent-config-model-search-input');
    fireEvent.change(searchInput, { target: { value: 'nano' } });
    await waitFor(() => {
      const filtered = Array.from(modelSelect.options).map((o) => o.value);
      expect(filtered).toEqual(['gpt-5-nano-unknown']);
    });
    fireEvent.change(searchInput, { target: { value: '' } });

    // Provider aussi en SearchableSelect
    expect(screen.getByTestId('agent-config-provider-search-input')).toBeTruthy();
    expect((screen.getByTestId('agent-config-provider-select') as HTMLSelectElement).value).toBe(LLMProvider.OpenAI);

    // Capabilities dynamiques = descripteur de gpt-5 (curated : toolCalling + vision + structured outputs)
    await waitFor(() => expect(capabilityCheckbox('Function Calling').checked).toBe(true));
    expect(screen.getAllByText('File Analysis').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Structured Outputs').length).toBeGreaterThan(0);
    // Chat toujours présent et verrouillé
    expect(capabilityCheckbox('Chat').disabled).toBe(true);
  });

  it('changement de modèle SANS surcharge → re-dérivation depuis le NOUVEAU descripteur, NON tracée dans customizedFields', async () => {
    render(<AgentConfigurationModal llmConfigs={llmConfigs} />);

    const modelSelect = (await screen.findByTestId('agent-config-model-select')) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(modelSelect.options).map((o) => o.value)).toContain('gpt-5-nano-unknown'));

    // gpt-5-nano-unknown est `inferred` → profil conservateur : Chat seul
    fireEvent.change(modelSelect, { target: { value: 'gpt-5-nano-unknown' } });
    await waitFor(() => {
      expect(screen.queryByText('Function Calling')).toBeNull();
      expect(capabilityCheckbox('Chat').checked).toBe(true);
    });

    fireEvent.click(screen.getByText('agentConfig_saveButton'));
    await waitFor(() => expect(updateAgentInstance).toHaveBeenCalled());

    const savedFieldsCall = updateAgentInstance.mock.calls
      .map((c) => c[1] as { customizedFields?: string[] })
      .find((b) => b?.customizedFields);
    expect(savedFieldsCall?.customizedFields).toContain('model');
    expect(savedFieldsCall?.customizedFields).not.toContain('capabilities');

    const putCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/agent-instances/inst-1'));
    expect(putCall).toBeTruthy();
    const putBody = JSON.parse(String(putCall?.[1]?.body));
    expect(putBody.customizedFields).not.toContain('capabilities');
    // capabilities re-dérivées du nouveau descripteur (inferred → Chat seul)
    expect(putBody.configuration_json.capabilities).toEqual([LLMCapability.Chat]);
  });

  it('toggle d\u2019une capability → surcharge enregistrée et tracée dans customizedFields.capabilities', async () => {
    render(<AgentConfigurationModal llmConfigs={llmConfigs} />);

    const modelSelect = (await screen.findByTestId('agent-config-model-select')) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(modelSelect.options).map((o) => o.value)).toContain('gpt-5'));

    // décoche Function Calling (surcharge utilisateur)
    const checkbox = capabilityCheckbox('Function Calling');
    await waitFor(() => expect(checkbox.checked).toBe(true));
    fireEvent.click(checkbox);

    fireEvent.click(screen.getByText('agentConfig_saveButton'));
    await waitFor(() => expect(updateAgentInstance).toHaveBeenCalled());

    const savedFieldsCall = updateAgentInstance.mock.calls
      .map((c) => c[1] as { customizedFields?: string[] })
      .find((b) => b?.customizedFields);
    expect(savedFieldsCall?.customizedFields).toContain('capabilities');

    const putCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/agent-instances/inst-1'));
    const putBody = JSON.parse(String(putCall?.[1]?.body));
    expect(putBody.customizedFields).toContain('capabilities');
    expect(putBody.configuration_json.capabilities).toEqual([LLMCapability.Chat]);
  });
});
