/**
 * US-J9-10 — Mapping pur `ModelDescriptor.capabilities` → `LLMCapability[]` (enum front).
 * Remplace les lectures dans l'ancienne liste statique `llmModels.ts` (supprimée) :
 * les capacités affichées/toggables proviennent désormais du catalogue
 * (`GET /api/llm/models`). Aucun `if provider` : mapping piloté par les flags du descripteur.
 * Profil conservateur : `provenance: 'inferred'` ne mappe que `streaming` → Chat.
 */

import { LLMCapability } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';

export function llmCapabilitiesFromDescriptor(descriptor: ModelDescriptor): LLMCapability[] {
  const capabilities: LLMCapability[] = [LLMCapability.Chat];

  if (descriptor.provenance === 'inferred') {
    // Profil prudent : aucune capacité déduite au-delà du chat
    return capabilities;
  }

  const caps = descriptor.capabilities;
  if (caps.toolCalling) capabilities.push(LLMCapability.FunctionCalling);
  if (caps.vision) {
    capabilities.push(LLMCapability.FileUpload);
    capabilities.push(LLMCapability.OCR);
  }
  if (caps.reasoning) capabilities.push(LLMCapability.Reasoning);
  if (caps.strictStructuredOutputs) {
    capabilities.push(LLMCapability.StructuredOutputs);
    capabilities.push(LLMCapability.OutputFormatting);
  }
  if (caps.promptCaching) capabilities.push(LLMCapability.CacheOptimization);

  return [...new Set(capabilities)];
}
