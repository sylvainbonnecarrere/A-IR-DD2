/**
 * @file utils/transforms.ts
 * @description Shared data transformation utilities for backend responses
 * @domain Design Domain - Data Mapping
 *
 * ARCHITECTURE:
 * - Single Responsibility: Data shape transformations only
 * - Used by agent-instances.routes.ts AND workflows.routes.ts (POST /select)
 *
 * NON-RÉGRESSION:
 * - Extraite sans modification fonctionnelle depuis agent-instances.routes.ts
 * - configuration_json est reconstruit à partir des champs plats Mongoose
 */

/**
 * Transform a MongoDB AgentInstance document into the shape expected by the frontend.
 *
 * Responsibilities:
 *  - _id → id (string)
 *  - Reconstruct `configuration_json` from individual fields
 *    (the frontend relies on `configuration_json.role`, `.model`, etc.)
 *  - Provide safe defaults for arrays/objects
 *
 * @param instance - Mongoose document or plain object
 */
import { sanitizePersistenceConfigForInstanceEgress } from '../types/persistence';

import type { SnapshotAgentInstanceDoc } from '../domain/workflow/workspaceSnapshot.contract';

export function transformAgentInstanceForFrontend(instance: SnapshotAgentInstanceDoc) {
  const instanceObj: SnapshotAgentInstanceDoc = typeof instance.toObject === 'function' ? instance.toObject() : instance;
  const {
    _id,
    role,
    llmProvider,
    llmModel,
    systemPrompt,
    capabilities,
    tools: _tools,
    legacyTools,
    toolSelections,
    historyConfig,
    outputConfig,
    functionInheritance,
    localLLMProfileId,
    llmExecutionConfig,
    maxCostUsd,
    robotId,
    position,
    content: _legacyContent,
    ...rest
  } = instanceObj;

  // ⭐ FIX QA: Extract persistenceConfig from rest to include explicitly
  const { persistenceConfig, ...remaining } = rest;
  const projectedProviderTools = Array.isArray(legacyTools) ? legacyTools : undefined;

  return {
    id: _id?.toString(),
    role,
    llmProvider,
    llmModel,
    systemPrompt,
    capabilities: capabilities || [],
    tools: projectedProviderTools || [],
    toolSelections: toolSelections || [],
    historyConfig: historyConfig || {},
    outputConfig: outputConfig || {},
    robotId,
    position,
    // ⭐ FIX QA: Include persistenceConfig for media storage options
    persistenceConfig: persistenceConfig
      ? sanitizePersistenceConfigForInstanceEgress(persistenceConfig)
      : {
          saveChat: true,
          saveErrors: true,
          saveHistorySummary: false,
          saveLinks: false,
          saveTasks: false,
          saveMedia: false,
          allowWorkspaceWrite: false,
          mediaStorage: 'db',
          // cloudStorageConfig: intentionally omitted (null would fail Zod validation)
        },
    // ⭐ CRITICAL: Reconstruct configuration_json for frontend
    configuration_json: {
      role: role || 'assistant',
      model: llmModel || 'gpt-4o-mini',
      llmProvider: llmProvider || 'openai',
      systemPrompt: systemPrompt || '',
      capabilities: Array.isArray(capabilities) ? capabilities : [],
      ...(projectedProviderTools !== undefined ? { tools: projectedProviderTools } : {}),
      toolSelections: Array.isArray(toolSelections) ? toolSelections : [],
      historyConfig: historyConfig || {},
      outputConfig: outputConfig || {},
      ...(remaining.webSearchParams !== undefined && { webSearchParams: remaining.webSearchParams }),
      position: position || { x: 0, y: 0 },
      functionInheritance: functionInheritance || { inheritFromPrototype: true, overrideFunctionIds: [], overrideToolSelections: [] },
      // ⭐ LOCAL LLM: Include localLLMProfileId for correct endpoint resolution after reload
      ...(localLLMProfileId != null && { localLLMProfileId }),
      // ⬆ J9-LLM / US-J9-09 : config LLM autonome de l'instance (copy-on-write) —
      // absente sur les anciens documents = comportement actuel (fallback prototype)
      ...(llmExecutionConfig !== undefined && { llmExecutionConfig }),
      // ⬆ J9-LLM / US-J9-16 : plafond de coût USD (optionnel, absent sur les anciens documents)
      ...(maxCostUsd !== undefined && { maxCostUsd }),
    },
    ...remaining,
  };
}
