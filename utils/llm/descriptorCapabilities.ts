/**
 * US-J9-12 — Mapping exhaustif `ModelDescriptor.capabilities` → `LLMCapability[]` (enum front).
 * Remplace les lectures dans l'ancienne liste statique `llmModels.ts` (supprimée) :
 * les capacités affichées/toggables proviennent désormais du catalogue
 * (`GET /api/llm/models`). Aucun `if provider` : mapping piloté par les flags du descripteur.
 * Profil conservateur : `provenance: 'inferred'` ne mappe que `streaming` → Chat.
 *
 * RÈGLE D'EXHAUSTIVITÉ : `DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES` déclare UNE entrée
 * par champ de `ModelCapabilities`. Un champ mappé vers `[]` n'a pas de `LLMCapability`
 * équivalente et DOIT figurer dans `backlog/capabilities-specifiques.md` (jamais silencieux).
 * Le test d'exhaustivité vit dans `tests/unitaires/descriptorCapabilities.test.ts`.
 */

import { LLMCapability } from '../../types';
import type { ModelCapabilities, ModelDescriptor } from '../../types/llm/modelDescriptor.types';

/**
 * Table de mapping descripteur → LLMCapability, exhaustive sur `ModelCapabilities`
 * (une entrée par champ — tout ajout de champ au schéma fait échouer le test
 * d'exhaustivité tant que la table n'est pas mise à jour).
 */
export const DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES: Record<keyof ModelCapabilities, LLMCapability[]> = {
  streaming: [LLMCapability.Chat],
  toolCalling: [LLMCapability.FunctionCalling],
  strictStructuredOutputs: [LLMCapability.StructuredOutputs, LLMCapability.OutputFormatting],
  vision: [LLMCapability.FileUpload, LLMCapability.URLAnalysis, LLMCapability.OCR],
  reasoning: [LLMCapability.Reasoning],
  promptCaching: [LLMCapability.CacheOptimization],
  // Médias natifs + tools web natifs (US-J9-12) — boutons canvas, proposition v4 §4.7.
  imageGeneration: [LLMCapability.ImageGeneration],
  imageModification: [LLMCapability.ImageModification],
  videoGeneration: [LLMCapability.VideoGeneration],
  mapsGrounding: [LLMCapability.MapsGrounding],
  webSearchGrounding: [LLMCapability.WebSearchGrounding],
  webFetch: [LLMCapability.WebFetchTool],
  webSearchTool: [LLMCapability.WebSearchToolAnthropic],
  // Sans LLMCapability équivalente → documentés dans `backlog/capabilities-specifiques.md` (J10+).
  audio: [],
  voiceInput: [],
};

/**
 * Champs du descripteur SANS mapping `LLMCapability` (table vide ci-dessus) :
 * chacun doit avoir une entrée explicite dans `backlog/capabilities-specifiques.md`.
 */
export const DESCRIPTOR_CAPABILITIES_WITHOUT_LLM_MAPPING: Array<keyof ModelCapabilities> = (
  Object.entries(DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES) as Array<[keyof ModelCapabilities, LLMCapability[]]>
)
  .filter(([, mapped]) => mapped.length === 0)
  .map(([flag]) => flag);

export function llmCapabilitiesFromDescriptor(descriptor: ModelDescriptor): LLMCapability[] {
  // Chat toujours présent (contrat UI : tout modèle fait du chat).
  const capabilities: LLMCapability[] = [LLMCapability.Chat];

  if (descriptor.provenance === 'inferred') {
    // Profil prudent : aucune capacité déduite au-delà du chat
    return capabilities;
  }

  const caps = descriptor.capabilities;
  for (const [flag, mapped] of Object.entries(DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES) as Array<[
    keyof ModelCapabilities,
    LLMCapability[],
  ]>) {
    if (caps[flag]) capabilities.push(...mapped);
  }

  return [...new Set(capabilities)];
}
