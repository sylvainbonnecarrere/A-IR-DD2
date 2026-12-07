/**
 * US-J9-15 — QA test 3 (partie boutons) : visibilité des boutons du bloc canvas pilotée par
 * la capability EFFECTIVE résolue (resolver US-J9-14), mappée par bouton.
 * Matrice : cloud proxied / local × capability on/off (surcharge instance, prototype, descripteur).
 */
import React from 'react';
import { render } from '@testing-library/react';
import { V2AgentNode } from '../../components/V2AgentNode';
import { LLMCapability, LLMProvider, RobotId, type Agent } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import type { UserFunction } from '../../types/function.types';
import { createTestAgentInstance, createToolSelection } from '../builders/domainBuilders';
import { resetV2AgentNodeHarness, getV2AgentNodeHarness } from '../harnesses/v2AgentNodeHarness';

let v2AgentNodeHarness = resetV2AgentNodeHarness();

const mockFindDescriptor = jest.fn<(providerId: string, modelId: string) => ModelDescriptor | null>(() => null);
let mockRuntimeConfig: Record<string, unknown> = { provider: LLMProvider.OpenAI, model: 'gpt-4o-mini' };

jest.mock('reactflow', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
}));

jest.mock('../../components/modals/ConfirmationModal', () => ({
  ConfirmationModal: () => null,
}));

jest.mock('../../components/panels/WebSearchGroundingPanel', () => ({
  WebSearchGroundingPanel: () => null,
}));

jest.mock('../../components/workflow/ToolCallBlock', () => ({
  ToolCallBlock: () => null,
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallbackOrParams?: string | Record<string, string | number>) =>
      typeof fallbackOrParams === 'string' ? fallbackOrParams : key,
  }),
}));

jest.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ accessToken: 'token-123' }),
}));

jest.mock('../../hooks/useJournalQueue', () => ({
  useJournalQueue: () => ({ enqueueEntry: jest.fn() }),
}));

jest.mock('../../hooks/useModelCatalog', () => ({
  useModelCatalog: () => ({
    models: [],
    aliases: [],
    generatedAt: null,
    loading: false,
    error: null,
    refresh: jest.fn(async () => undefined),
    findDescriptor: (providerId: string, modelId: string) => mockFindDescriptor(providerId, modelId),
    resolveAlias: () => null,
    modelsForProvider: () => [],
  }),
}));

jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: jest.fn((selector?: (state: Record<string, unknown>) => unknown) => {
    const state = getV2AgentNodeHarness().runtimeStore;
    return selector ? selector(state) : state;
  }),
}));

jest.mock('../../stores/useDesignStore', () => {
  const actual = jest.requireActual('../../stores/useDesignStore');
  return {
    ...actual,
    useDesignStore: jest.fn((selector?: (state: Record<string, unknown>) => unknown) => {
      const state = getV2AgentNodeHarness().designStore;
      return selector ? selector(state) : state;
    }),
  };
});

jest.mock('../../stores/useFunctionStore', () => ({
  useFunctionStore: jest.fn(
    (selector?: (state: { functions: UserFunction[]; loadFunctions: (workflowId?: string) => Promise<void> }) => unknown) => {
      const state = getV2AgentNodeHarness().functionStore;
      return selector ? selector(state) : state;
    },
  ),
}));

jest.mock('../../contexts/WorkflowCanvasContext', () => ({
  useWorkflowCanvasContext: () => getV2AgentNodeHarness().workflowCanvasContext,
}));

jest.mock('../../services/llmService', () => ({}));
jest.mock('../../services/adapters/AdapterFactory', () => ({ createAdapter: jest.fn() }));
jest.mock('../../services/llm/AgentLoop', () => ({ runAgentLoop: jest.fn() }));
jest.mock('../../utils/toolExecutor', () => ({ executeTool: jest.fn() }));
jest.mock('../../services/runtimeConfigResolver', () => ({
  resolveAgentRuntimeConfig: jest.fn(() => ({ config: mockRuntimeConfig })),
  resolveHistoryRuntimeConfig: jest.fn(() => null),
}));
jest.mock('../../services/bosRunProjectionService', () => ({
  buildBosHydrationFingerprint: jest.fn(() => ''),
  hydrateToolMessagesFromPersistedRuns: jest.fn(async (messages) => messages),
}));
jest.mock('../../services/webSearchParamsConfigService', () => ({
  persistInstanceWebSearchParams: jest.fn(async () => undefined),
}));

const makeAgent = (capabilities: LLMCapability[]): Agent => ({
  id: 'agent-1',
  name: 'Archi Agent',
  role: 'Architect',
  systemPrompt: 'Prompt',
  llmProvider: LLMProvider.OpenAI,
  model: 'gpt-4o-mini',
  capabilities,
  toolSelections: [createToolSelection({ toolId: 'tool.default' })],
  creator_id: RobotId.Archi,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

const makeInstance = (agent: Agent, overrides: Record<string, unknown> = {}) =>
  createTestAgentInstance({
    id: 'instance-1',
    prototypeId: agent.id,
    workflowId: 'wf-1',
    name: 'Instance',
    configuration_json: {
      role: 'Architect',
      model: agent.model,
      llmProvider: agent.llmProvider,
      systemPrompt: 'Prompt',
      tools: [],
      toolSelections: [createToolSelection({ toolId: 'tool.default' })],
      position: { x: 0, y: 0 },
    },
    ...overrides,
  });

const renderNode = (agent: Agent, agentInstance: ReturnType<typeof makeInstance>) =>
  render(
    <V2AgentNode
      id="node-1"
      type="customAgent"
      selected={false}
      xPos={0}
      yPos={0}
      dragging={false}
      zIndex={1}
      isConnectable={true}
      data={{ robotId: RobotId.Archi, label: 'Archi', agent, agentInstance }}
    />,
  );

const actionButtons = (container: HTMLElement): HTMLButtonElement[] =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('.flex.flex-col.space-y-1 > button'));

describe('V2AgentNode — boutons pilotés par les capabilities effectives (US-J9-15)', () => {
  beforeEach(() => {
    mockFindDescriptor.mockReset().mockReturnValue(null);
    mockRuntimeConfig = { provider: LLMProvider.OpenAI, model: 'gpt-4o-mini' };
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: jest.fn() });
  });

  it('local + surcharge instance tracée (customizedFields) : boutons image/vidéo visibles', () => {
    const agent = makeAgent([]);
    const instance = makeInstance(agent, {
      customizedFields: ['capabilities'],
      configuration_json: {
        role: 'Architect',
        model: 'gpt-4o-mini',
        llmProvider: LLMProvider.OpenAI,
        systemPrompt: 'Prompt',
        tools: [],
        toolSelections: [createToolSelection({ toolId: 'tool.default' })],
        position: { x: 0, y: 0 },
        capabilities: [LLMCapability.ImageGeneration, LLMCapability.VideoGeneration],
      },
    });
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { container, queryByTitle } = renderNode(agent, instance);
    // send toujours présent + image + vidéo = 3 boutons d'action
    expect(actionButtons(container)).toHaveLength(3);
    expect(queryByTitle('Générer une vidéo')).toBeInTheDocument();
  });

  it('local + héritage prototype : bouton maps visible via capabilities du prototype', () => {
    const agent = makeAgent([LLMCapability.MapsGrounding]);
    const instance = makeInstance(agent);
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { queryByTitle } = renderNode(agent, instance);
    expect(queryByTitle('Recherche de lieux')).toBeInTheDocument();
  });

  it('local + défaut descripteur : bouton maps visible via le descripteur du modèle quand rien n\'est persisté', () => {
    mockFindDescriptor.mockReturnValue({
      id: 'gemini-3-pro',
      providerId: 'google',
      displayName: 'Gemini 3 Pro',
      family: 'gemini',
      status: 'active',
      limits: { contextWindow: 1_000_000, maxOutputTokens: 8_000 },
      capabilities: {
        streaming: true, toolCalling: true, strictStructuredOutputs: true, vision: true, audio: false,
        reasoning: true, promptCaching: true, imageGeneration: true, imageModification: true,
        videoGeneration: false, mapsGrounding: true, webSearchGrounding: true, webFetch: true,
        webSearchTool: false, voiceInput: false,
      },
      supportedParameters: [],
      provenance: 'curated',
    });
    // Prototype legacy sans champ capabilities persisté → repli descripteur (US-J9-14)
    const agent = { ...makeAgent([]), capabilities: undefined as unknown as LLMCapability[] };
    const instance = makeInstance(agent);
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { queryByTitle } = renderNode(agent, instance);
    expect(queryByTitle('Recherche de lieux')).toBeInTheDocument();
    expect(queryByTitle('Recherche web')).toBeInTheDocument();
  });

  it('cloud proxied : médias masqués (Q2) même avec la capability, web natif = descripteur ∩ serverHas', () => {
    mockRuntimeConfig = {
      provider: LLMProvider.Anthropic,
      model: 'claude-4',
      enabled: true,
      serverCapabilities: ['web_search', 'web_fetch'],
    };
    const agent = makeAgent([LLMCapability.ImageGeneration, LLMCapability.VideoGeneration, LLMCapability.MapsGrounding, LLMCapability.WebSearchGrounding, LLMCapability.WebFetchTool]);
    const instance = makeInstance(agent);
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { container, queryByTitle } = renderNode(agent, instance);
    expect(queryByTitle('Générer une vidéo')).not.toBeInTheDocument();
    expect(queryByTitle('Recherche de lieux')).not.toBeInTheDocument();
    // web search grounding + web fetch visibles (cap on + serverHas)
    expect(queryByTitle('Recherche web')).toBeInTheDocument();
    // send + webSearchGrounding + webFetch = 3 boutons (image/vidéo/maps masqués en cloud)
    expect(actionButtons(container)).toHaveLength(3);
  });

  it('cloud proxied sans serverHas web_search : bouton web search grounding masqué malgré la capability', () => {
    mockRuntimeConfig = {
      provider: LLMProvider.Anthropic,
      model: 'claude-4',
      enabled: true,
      serverCapabilities: ['chat', 'tools'],
    };
    const agent = makeAgent([LLMCapability.WebSearchGrounding, LLMCapability.WebFetchTool]);
    const instance = makeInstance(agent);
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { container, queryByTitle } = renderNode(agent, instance);
    expect(queryByTitle('Recherche web')).not.toBeInTheDocument();
    expect(actionButtons(container)).toHaveLength(1); // send seul
  });

  it('capability off partout : aucun bouton capability (send seul)', () => {
    const agent = makeAgent([]);
    const instance = makeInstance(agent);
    v2AgentNodeHarness = resetV2AgentNodeHarness({ agent, agentInstance: instance });
    const { container } = renderNode(agent, instance);
    expect(actionButtons(container)).toHaveLength(1);
  });
});
