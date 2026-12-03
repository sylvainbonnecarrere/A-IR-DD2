/**
 * Miroir front du contrat catalogue `ModelCatalogResponse` (J9-LLM / US-J9-02).
 *
 * Les schémas Zod vivent côté backend (`backend/src/domain/llm/modelCatalog.contract.ts`) ;
 * ce fichier expose les MÊMES types côté front pour `GET /api/llm/models`, sans tirer
 * de dépendance serveur dans le bundle. Aucun secret n'est jamais typé ici.
 */

import type { ModelDescriptor } from './modelDescriptor.types';

export const LEGACY_ALIAS_SOURCE_VALUES = ['seed', 'migration', 'manual'] as const;

export type LegacyAliasSource = (typeof LEGACY_ALIAS_SOURCE_VALUES)[number];

/**
 * Alias d'un ancien id de modèle vers l'id canonique courant
 * (ex. `gpt-4o` -> `gpt-5`).
 */
export interface LegacyModelAlias {
  /** Ancien id, normalisé en minuscules (unique en base). */
  alias: string;
  /** Id canonique du modèle courant ciblé. */
  targetModelId: string;
  /** Provider logique du modèle cible (ex. `openai`). */
  providerId?: string;
  /** Origine de l'alias (seed versionné, migration, saisie manuelle). */
  source: LegacyAliasSource;
  /** Raison lisible (ex. 'modèle déprécié par le provider'). */
  reason?: string;
}

/** Normalise un alias saisi (minuscules, trim) avant lookup. */
export function normalizeLegacyAlias(alias: string): string {
  return alias.trim().toLowerCase();
}

/** Réponse de `GET /api/llm/models`. */
export interface ModelCatalogResponse {
  /** Descripteurs fusionnés (registre curaté + découverte dynamique). */
  models: ModelDescriptor[];
  /** Table des alias legacy. */
  aliases: LegacyModelAlias[];
  /** Date ISO de génération du catalogue. */
  generatedAt: string;
}

/** TTL du cache catalogue côté front (miroir de CATALOG_CACHE_TTL_MS backend, ~6 h). */
export const CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
