/**
 * US-J9-14 — Resolver runtime des capabilities d'une instance d'agent (fonction PURE, aucun I/O).
 *
 * Règle runtime unique :
 *   `instance.customizedFields ∋ 'capabilities'` (surcharge tracée, US-J9-09)
 *     → `instance.configuration_json.capabilities`
 *     ?? `prototype.capabilities` (héritage prototype)
 *     ?? descripteur du modèle du catalogue (`llmCapabilitiesFromDescriptor`, ∩ provider
 *        est sans objet depuis US-J9-11 : les capabilities provider-level sont ignorées)
 *     ?? `[Chat]` (défaut contrat UI : tout modèle fait du chat).
 *
 * La surcharge n'est JAMAIS écrite dans l'ancien champ provider (`LLMConfig.capabilities`) :
 * elle est tracée dans `AgentInstance.customizedFields` ('capabilities') et lue ici.
 *
 * Les garde-fous web_fetch continuent de lire `AgentInstance.capabilities` (champ persistant
 * back, inchangé) — ce resolver ne touche pas la persistance.
 */

import { LLMCapability } from '../../types';
import type { ModelDescriptor } from '../../types/llm/modelDescriptor.types';
import { llmCapabilitiesFromDescriptor } from './descriptorCapabilities';
import { isFieldCustomized } from './prototypeSync';

export const CAPABILITIES_FIELD = 'capabilities';

/** Instance minimale lue par le resolver (rétrocompatible : tous les champs optionnels). */
export interface AgentCapabilitiesInstanceLike {
  customizedFields?: unknown;
  configuration_json?: { capabilities?: unknown } | null;
}

/** Prototype minimal lu par le resolver. */
export interface AgentCapabilitiesPrototypeLike {
  capabilities?: unknown;
}

const asCapabilityList = (value: unknown): LLMCapability[] | null => {
  if (!Array.isArray(value)) return null;
  return value.filter((entry): entry is LLMCapability => typeof entry === 'string' && entry.length > 0);
};

/**
 * Résout les capabilities effectives d'une instance d'agent.
 *
 * @param instance  instance (customizedFields + configuration_json.capabilities)
 * @param prototype prototype d'origine (héritage) — null si aucun
 * @param descriptor descripteur du modèle courant (défaut) — null si inconnu/local
 */
export function resolveAgentCapabilities(
  instance: AgentCapabilitiesInstanceLike | null | undefined,
  prototype: AgentCapabilitiesPrototypeLike | null | undefined,
  descriptor: ModelDescriptor | null | undefined,
): LLMCapability[] {
  // 1. Surcharge tracée sur l'instance (detach-on-edit)
  if (instance && isFieldCustomized(instance.customizedFields as string[] | undefined, CAPABILITIES_FIELD)) {
    const overridden = asCapabilityList(instance.configuration_json?.capabilities);
    if (overridden) return overridden;
  }

  // 2. Héritage prototype
  const inherited = asCapabilityList(prototype?.capabilities);
  if (inherited) return inherited;

  // 3. Défaut : descripteur du modèle (∩ provider ignoré depuis US-J9-11)
  if (descriptor) return llmCapabilitiesFromDescriptor(descriptor);

  // 4. Défaut ultime : Chat (contrat UI)
  return [LLMCapability.Chat];
}
