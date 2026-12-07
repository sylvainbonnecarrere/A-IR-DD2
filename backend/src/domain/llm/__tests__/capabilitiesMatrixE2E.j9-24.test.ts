/**
 * US-J9-24 — matrice E2E échantillon (décision Q3 2026-12-07), contre-vérification
 * BACK : l'échantillon (Mistral, Grok, Gemini, Anthropic, Bedrock + 1 local Ollama)
 * doit correspondre au registre curaté RÉEL pour les capabilities clés
 * (chat, vision, toolCalling, webSearch, imageGeneration).
 *
 * Le pendant front (formulaire prototype + instance + boutons canvas + panel local)
 * vit dans `tests/unitaires/capabilitiesMatrixE2E.j9-24.test.ts` avec le MÊME
 * échantillon : si le registre évolue, ce test casse ici et le test front doit
 * être mis à jour dans la même PR (même règle que le gate de parité, insight-20 §1).
 */
import { describe, expect, it } from '@jest/globals';

import { CURATED_MODEL_REGISTRY, resolveModelDescriptor } from '../modelRegistry.curated';
import type { ModelCapabilities } from '../modelDescriptor';

interface SampleEntry {
  providerId: string;
  modelId: string;
  expected: Partial<ModelCapabilities>;
}

/** Échantillon représentatif US-J9-24 (matrice complète 11 providers en J10). */
export const US_J9_24_SAMPLE: SampleEntry[] = [
  {
    providerId: 'mistral',
    modelId: 'mistral-large-latest',
    expected: { streaming: true, vision: true, toolCalling: true, webSearchTool: true, imageGeneration: false },
  },
  {
    providerId: 'grok',
    modelId: 'grok-4',
    expected: {
      streaming: true,
      vision: true,
      toolCalling: true,
      webSearchTool: true,
      webSearchGrounding: true,
      imageGeneration: true,
      videoGeneration: true,
    },
  },
  {
    providerId: 'gemini',
    modelId: 'gemini-3-pro',
    expected: {
      streaming: true,
      vision: true,
      toolCalling: true,
      webSearchGrounding: true,
      webFetch: true,
      imageGeneration: true,
      videoGeneration: false,
    },
  },
  {
    providerId: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    expected: { streaming: true, vision: true, toolCalling: true, webSearchTool: true, webFetch: true, imageGeneration: false },
  },
  {
    providerId: 'bedrock',
    modelId: 'global.amazon.ergo-1.0',
    expected: { streaming: true, vision: false, toolCalling: true, webSearchTool: true, imageGeneration: false },
  },
];

describe('US-J9-24 — matrice E2E échantillon × registre curaté (back)', () => {
  it("chaque modèle cloud de l'échantillon est curaté et a les capabilities clés attendues", () => {
    for (const entry of US_J9_24_SAMPLE) {
      const descriptor = resolveModelDescriptor(entry.providerId, entry.modelId);
      expect(descriptor.provenance).toBe('curated');
      expect(descriptor.id).toBe(entry.modelId);
      for (const [flag, expected] of Object.entries(entry.expected) as Array<[keyof ModelCapabilities, boolean]>) {
        expect(descriptor.capabilities[flag]).toBe(expected);
      }
    }
  });

  it('le local Ollama hors registre retombe sur le profil conservateur inferred (chat seul)', () => {
    // Aucun modèle Ollama n'est curaté : le descripteur local vient de la détection
    // (profil inferred conservateur côté back si inconnu du catalogue).
    expect(CURATED_MODEL_REGISTRY.some((model) => model.providerId === 'ollama')).toBe(false);
    const local = resolveModelDescriptor('ollama', 'llava:latest');
    expect(local.provenance).toBe('inferred');
    expect(local.capabilities.streaming).toBe(true);
    expect(local.capabilities.vision).toBe(false);
    expect(local.capabilities.toolCalling).toBe(false);
    expect(local.capabilities.imageGeneration).toBe(false);
  });
});
