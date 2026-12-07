/**
 * US-J9-15 — QA test 3 (partie panels) : le panneau image s'ouvre avec le formulaire
 * conforme au modèle (champs du descripteur : Gemini aspectRatio/imageSize vs OpenAI size/quality),
 * initialisé depuis configuration_json.capabilityConfig[ImageGeneration] quand persisté.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ImageGenerationPanel } from '../../components/panels/ImageGenerationPanel';
import { LLMCapability, LLMProvider, RobotId, type Agent } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import { createTestAgentInstance } from '../builders/domainBuilders';

const mockUpdateInstanceConfig = jest.fn();
const mockGenerateImage = jest.fn();
let mockDescriptor: ModelDescriptor | null = null;

jest.mock('../../stores/useRuntimeStore', () => ({
  useRuntimeStore: () => ({ localLLMProfiles: [] }),
}));

jest.mock('../../stores/useDesignStore', () => ({
  useDesignStore: jest.fn((selector?: (state: Record<string, unknown>) => unknown) =>
    selector ? selector({ updateInstanceConfig: mockUpdateInstanceConfig }) : { updateInstanceConfig: mockUpdateInstanceConfig },
  ),
}));

jest.mock('../../hooks/useModelCatalog', () => ({
  useModelCatalog: () => ({
    findDescriptor: () => mockDescriptor,
    modelsForProvider: () => [],
    resolveAlias: () => null,
    refresh: jest.fn(),
  }),
}));

jest.mock('../../services/llmService', () => ({
  generateImage: (...args: unknown[]) => mockGenerateImage(...args),
}));

jest.mock('../../services/runtimeConfigResolver', () => ({
  resolveAgentRuntimeConfig: jest.fn(() => ({
    config: { provider: LLMProvider.Gemini, model: 'gemini-3-pro', enabled: true },
    credential: '',
  })),
}));

jest.mock('../../utils/llmProviderUtils', () => ({
  ...jest.requireActual('../../utils/llmProviderUtils'),
  isLLMConfigured: jest.fn(() => true),
}));

jest.mock('../../hooks/useLocalization', () => ({
  useLocalization: () => ({
    t: (key: string, fallbackOrParams?: string | Record<string, string | number>) =>
      typeof fallbackOrParams === 'string' ? fallbackOrParams : key,
  }),
}));

jest.mock('../../components/panels/usePanelNodeContext', () => ({
  usePanelNodeContext: jest.fn(() => ({
    normalizedNodeId: 'node-instance-1',
    resolvedAgent: mockPanelAgent,
    resolvedAgentInstance: mockPanelInstance,
  })),
}));

let mockPanelAgent: Agent;
let mockPanelInstance: ReturnType<typeof createTestAgentInstance>;

const geminiDescriptor = (): ModelDescriptor => ({
  id: 'gemini-3-pro-image',
  providerId: 'google',
  displayName: 'Gemini 3 Pro Image',
  family: 'gemini',
  status: 'active',
  limits: { contextWindow: 1_000_000, maxOutputTokens: 8_000 },
  capabilities: {
    streaming: true,
    toolCalling: true,
    strictStructuredOutputs: true,
    vision: true,
    audio: false,
    reasoning: true,
    promptCaching: true,
    imageGeneration: true,
    imageModification: true,
    videoGeneration: false,
    mapsGrounding: true,
    webSearchGrounding: true,
    webFetch: true,
    webSearchTool: false,
    voiceInput: false,
  },
  supportedParameters: [],
  provenance: 'curated',
});

const openAiDescriptor = (): ModelDescriptor => ({
  ...geminiDescriptor(),
  id: 'gpt-image-1',
  providerId: 'openai',
  family: 'gpt',
});

const makeAgent = (model: string): Agent => ({
  id: 'agent-1',
  name: 'Archi Agent',
  role: 'Architect',
  systemPrompt: 'Prompt',
  llmProvider: LLMProvider.Gemini,
  model,
  capabilities: [LLMCapability.ImageGeneration, LLMCapability.ImageModification],
  toolSelections: [],
  creator_id: RobotId.Archi,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
});

describe('ImageGenerationPanel — formulaire par modèle (US-J9-15)', () => {
  beforeEach(() => {
    mockUpdateInstanceConfig.mockReset();
    mockGenerateImage.mockReset().mockResolvedValue({ image: 'aW1hZ2U=' });
    mockDescriptor = geminiDescriptor();
    mockPanelAgent = makeAgent('gemini-3-pro-image');
    mockPanelInstance = createTestAgentInstance({
      id: 'instance-1',
      prototypeId: 'agent-1',
      configuration_json: {
        role: 'Architect',
        model: 'gemini-3-pro-image',
        llmProvider: LLMProvider.Gemini,
        systemPrompt: 'Prompt',
        tools: [],
        position: { x: 0, y: 0 },
        capabilities: [LLMCapability.ImageGeneration],
      },
    });
  });

  const renderPanel = () =>
    render(
      <ImageGenerationPanel
        isOpen={true}
        nodeId="instance-1"
        agent={mockPanelAgent}
        agentInstance={mockPanelInstance}
        llmConfigs={[]}
        onClose={jest.fn()}
        onImageGenerated={jest.fn()}
        onOpenImageModificationPanel={jest.fn()}
      />,
    );

  it('modèle Gemini : champs aspectRatio + imageSize (pas size/quality OpenAI)', () => {
    renderPanel();
    expect(screen.getByLabelText('Aspect ratio')).toBeInTheDocument();
    expect(screen.getByLabelText('Taille')).toBeInTheDocument();
    expect(screen.getByLabelText('Aspect ratio')).toHaveValue('1:1');
    const sizeSelect = screen.getByLabelText('Taille');
    expect(Array.from(sizeSelect.querySelectorAll('option')).map((o) => o.value)).toEqual(['1K', '2K', '4K']);
  });

  it('modèle OpenAI (gpt-image) : champs size + quality', () => {
    mockDescriptor = openAiDescriptor();
    mockPanelAgent = makeAgent('gpt-image-1');
    renderPanel();
    const sizeSelect = screen.getByLabelText('Taille');
    expect(Array.from(sizeSelect.querySelectorAll('option')).map((o) => o.value)).toEqual(['1024x1024', '1792x1024', '1024x1792']);
    expect(screen.getByLabelText('Qualité')).toHaveValue('standard');
  });

  it('capabilityConfig persisté : le formulaire reprend la valeur stockée (ex. aspectRatio 9:16)', () => {
    mockPanelInstance = createTestAgentInstance({
      id: 'instance-1',
      prototypeId: 'agent-1',
      configuration_json: {
        role: 'Architect',
        model: 'gemini-3-pro-image',
        llmProvider: LLMProvider.Gemini,
        systemPrompt: 'Prompt',
        tools: [],
        position: { x: 0, y: 0 },
        capabilities: [LLMCapability.ImageGeneration],
        capabilityConfig: { [LLMCapability.ImageGeneration]: { aspectRatio: '9:16' } },
      },
    });
    renderPanel();
    expect(screen.getByLabelText('Aspect ratio')).toHaveValue('9:16');
  });

  it('génération : persiste les options dans configuration_json.capabilityConfig[cap]', async () => {
    renderPanel();
    fireEvent.change(screen.getByLabelText('Aspect ratio'), { target: { value: '16:9' } });
    fireEvent.change(screen.getByPlaceholderText('imageGen_promptPlaceholder'), { target: { value: 'un chat astronaute' } });
    fireEvent.click(screen.getByText('imageGen_generate'));
    await waitFor(() => expect(mockGenerateImage).toHaveBeenCalled());
    expect(mockUpdateInstanceConfig).toHaveBeenCalledWith('instance-1', {
      capabilityConfig: { [LLMCapability.ImageGeneration]: { aspectRatio: '16:9', imageSize: '1K' } },
    });
  });
});
