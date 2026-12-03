/**
 * US-J9-10 — Catalogue LMStudio (local, HORS catalogue `GET /api/llm/models`) :
 * la détection des modèles locaux reste côté navigateur sans clé (règle US-SEC-06),
 * avec cache TTL 10 min + déduplication in-flight, et liste statique de repli.
 *
 * Reprend la logique déplacée depuis `llmModels.ts` (supprimé en US-J9-10) :
 * les providers cloud sont servis par le catalogue hybride backend, LMStudio reste local.
 */

import { LLMCapability, LLMProvider } from '../types';
import { detectAvailableModels, type LMStudioModelInfo } from './lmStudioService';

export interface LLMModelDefinition {
  id: string;
  name: string;
  capabilities: LLMCapability[];
  recommended?: boolean;
  description?: string;
  isDynamic?: boolean; // 🔌 Modèle détecté dynamiquement depuis LMStudio
  contextWindow?: number; // Taille du contexte (tokens)
}

// ===========================
// DYNAMIC MODELS CACHE
// ===========================
interface DynamicModelsCache {
  models: LLMModelDefinition[];
  timestamp: number;
  endpoint: string;
}

let lmStudioCache: DynamicModelsCache | null = null;
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
// In-flight deduplication: if multiple callers request models simultaneously before the
// first resolves, they all share the same promise instead of each making an HTTP call.
let lmStudioPendingFetch: Promise<LLMModelDefinition[]> | null = null;
let lmStudioPendingEndpoint: string | null = null;

// ===========================
// STATIC FALLBACK (LMStudio local uniquement)
// ===========================
export const LMSTUDIO_STATIC_MODELS: LLMModelDefinition[] = [
  {
    id: 'mistral-3:8b',
    name: 'Mistral 3 8B',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.Embedding],
    recommended: true,
    description: 'Mistral 3 8B quantized model for local deployment',
  },
  {
    id: 'qwen2.5-coder-7b',
    name: 'Qwen 2.5 Coder 7B',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.CodeSpecialization],
    recommended: true,
    description: 'Alibaba coding specialist',
  },
  {
    id: 'mistral-7b-instruct-v0.2',
    name: 'Mistral 7B Instruct v0.2',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.Embedding],
    recommended: true,
    description: 'Mistral AI open source 7B instruct model v0.2',
  },
  {
    id: 'mistral-7b-instruct-v0.3',
    name: 'Mistral 7B Instruct v0.3',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.Embedding],
    recommended: true,
    description: 'Mistral AI open source 7B instruct model v0.3',
  },
  {
    id: 'mistral-small-3.1',
    name: 'Mistral Small 3.1',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling, LLMCapability.OutputFormatting, LLMCapability.Embedding],
    description: 'Mistral Small v25.03 for local deployment',
  },
  {
    id: 'mistral-large-3.1',
    name: 'Mistral Large 3.1',
    capabilities: [
      LLMCapability.Chat,
      LLMCapability.FunctionCalling,
      LLMCapability.OutputFormatting,
      LLMCapability.Embedding,
      LLMCapability.Reasoning,
    ],
    recommended: true,
    description: 'Mistral Large flagship model for complex tasks',
  },
  {
    id: 'gemma3-8b-instruct',
    name: 'Gemma 3 8B Instruct',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling],
    description: 'Google general purpose',
  },
  {
    id: 'gemma3-2b-instruct',
    name: 'Gemma 3 2B Instruct',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling],
    description: 'Efficient edge model',
  },
  {
    id: 'llama-3.2-1b',
    name: 'Llama 3.2 1B',
    capabilities: [LLMCapability.Chat],
    description: 'Meta efficient model',
  },
  {
    id: 'llama-3.2-3b',
    name: 'Llama 3.2 3B',
    capabilities: [LLMCapability.Chat, LLMCapability.FunctionCalling],
    description: 'Meta balanced model',
  },
];

// ===========================
// DYNAMIC LMSTUDIO MODELS
// ===========================

/**
 * Map LMStudioModelInfo capabilities to LLMCapability[]
 */
const mapLMStudioCapabilities = (info: LMStudioModelInfo): LLMCapability[] => {
  const capabilities: LLMCapability[] = [LLMCapability.Chat];

  if (info.capabilities.functionCalling) capabilities.push(LLMCapability.FunctionCalling);
  if (info.capabilities.reasoning) capabilities.push(LLMCapability.Reasoning);
  if (info.capabilities.codeSpecialization) capabilities.push(LLMCapability.CodeSpecialization);
  if (info.capabilities.multimodal) {
    capabilities.push(LLMCapability.FileUpload);
    capabilities.push(LLMCapability.OCR);
  }
  if (info.capabilities.jsonMode) capabilities.push(LLMCapability.OutputFormatting);

  return capabilities;
};

/**
 * Convert LMStudioModelInfo to LLMModelDefinition
 */
const convertLMStudioModel = (info: LMStudioModelInfo): LLMModelDefinition => {
  return {
    id: info.id,
    name: `${info.name} 🔌`,
    capabilities: mapLMStudioCapabilities(info),
    description: `${info.description} (Local)`,
    isDynamic: true,
    contextWindow: info.contextWindow,
    recommended: info.available && info.type === 'coding',
  };
};

/**
 * Fetch dynamic models from LMStudio with caching
 */
export const fetchLMStudioDynamicModels = async (endpoint?: string): Promise<LLMModelDefinition[]> => {
  const currentEndpoint = endpoint || 'http://localhost:1234';

  // Check cache validity
  if (lmStudioCache &&
    lmStudioCache.endpoint === currentEndpoint &&
    Date.now() - lmStudioCache.timestamp < CACHE_TTL) {
    return lmStudioCache.models;
  }

  // In-flight deduplication: return existing promise if same endpoint is already being fetched
  if (lmStudioPendingFetch && lmStudioPendingEndpoint === currentEndpoint) {
    return lmStudioPendingFetch;
  }

  lmStudioPendingEndpoint = currentEndpoint;
  lmStudioPendingFetch = (async () => {
    try {
      const detectedModels = await detectAvailableModels({ endpoint: currentEndpoint });

      const dynamicModels = detectedModels
        .filter((m) => m.available)
        .map(convertLMStudioModel);

      // Update cache
      lmStudioCache = {
        models: dynamicModels,
        timestamp: Date.now(),
        endpoint: currentEndpoint,
      };

      return dynamicModels;
    } catch (error) {
      console.warn('[LMStudio] Failed to fetch dynamic models:', error);
      return [];
    } finally {
      lmStudioPendingFetch = null;
      lmStudioPendingEndpoint = null;
    }
  })();

  return lmStudioPendingFetch;
};

/**
 * Invalidate LMStudio cache (force refresh)
 */
export const invalidateLMStudioCache = (): void => {
  lmStudioCache = null;
  lmStudioPendingFetch = null;
  lmStudioPendingEndpoint = null;
};

/**
 * Get merged models: Static + Dynamic (dynamic models take priority)
 */
export const getLMStudioMergedModels = async (endpoint?: string): Promise<LLMModelDefinition[]> => {
  const dynamicModels = await fetchLMStudioDynamicModels(endpoint);

  if (dynamicModels.length === 0) {
    // Fallback to static models if dynamic fetch fails
    return LMSTUDIO_STATIC_MODELS;
  }

  // Merge: Dynamic models first (with 🔌), then static models not in dynamic
  const dynamicIds = new Set(dynamicModels.map((m) => m.id));
  const uniqueStaticModels = LMSTUDIO_STATIC_MODELS.filter((m) => !dynamicIds.has(m.id));

  return [...dynamicModels, ...uniqueStaticModels];
};

export const LMSTUDIO_PROVIDER = LLMProvider.LMStudio;
