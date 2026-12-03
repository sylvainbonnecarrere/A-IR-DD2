import { z } from 'zod';

import { ModelDescriptorSchema } from './modelDescriptor';

/**
 * Contrat du catalogue de modèles hybride (J9-LLM / US-J9-02) : réponse de
 * `GET /api/llm/models` + table `legacyAliases` + constantes du cache.
 *
 * Domaine pur (Zod + types + constantes), zéro dépendance Express/Mongoose.
 * AJOUT rétrocompatible au contrat figé `domain/llm/` : aucun schéma existant
 * n'est modifié.
 *
 * RÈGLE ZERO-SECRET : aucun champ de secret n'existe ici. Le catalogue ne
 * transporte que des descripteurs de capacités et des alias d'ids.
 */

// ---------------------------------------------------------------------------
// Alias legacy (collection Mongo `legacy_model_aliases`)
// ---------------------------------------------------------------------------

export const LEGACY_ALIAS_SOURCE_VALUES = ['seed', 'migration', 'manual'] as const;

export const LegacyAliasSourceSchema = z.enum(LEGACY_ALIAS_SOURCE_VALUES);

export type LegacyAliasSource = z.infer<typeof LegacyAliasSourceSchema>;

/**
 * Alias d'un ancien id de modèle vers l'id canonique courant
 * (ex. `gpt-4o` -> `gpt-5`). Persisté en Mongo (seule source persistante).
 */
export const LegacyModelAliasSchema = z.object({
  /** Ancien id, normalisé en minuscules (unique en base). */
  alias: z.string().min(1),
  /** Id canonique du modèle courant ciblé. */
  targetModelId: z.string().min(1),
  /** Provider logique du modèle cible (ex. `openai`). */
  providerId: z.string().min(1).optional(),
  /** Origine de l'alias (seed versionné, migration, saisie manuelle). */
  source: LegacyAliasSourceSchema.default('manual'),
  /** Raison lisible (ex. 'modèle déprécié par le provider'). */
  reason: z.string().optional(),
});

export type LegacyModelAlias = z.infer<typeof LegacyModelAliasSchema>;

/** Normalise un alias saisi (minuscules, trim) avant lookup. */
export function normalizeLegacyAlias(alias: string): string {
  return alias.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// Réponse du catalogue
// ---------------------------------------------------------------------------

export const ModelCatalogResponseSchema = z.object({
  /** Descripteurs fusionnés (registre curaté + découverte dynamique). */
  models: z.array(ModelDescriptorSchema),
  /** Table des alias legacy (collection Mongo). */
  aliases: z.array(LegacyModelAliasSchema),
  /** Date ISO de génération du catalogue. */
  generatedAt: z.iso.datetime(),
});

export type ModelCatalogResponse = z.infer<typeof ModelCatalogResponseSchema>;

// ---------------------------------------------------------------------------
// Constantes du cache (isolé par (userId, credential) — jamais global)
// ---------------------------------------------------------------------------

/** TTL du cache catalogue : ~6 h. */
export const CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/** Timeout d'un appel `/models` provider côté serveur. */
export const CATALOG_FETCH_TIMEOUT_MS = 8_000;

/** Nombre max de pages `/models` suivies par provider (pagination Anthropic). */
export const CATALOG_MAX_PAGES = 5;

/**
 * Clé de cache = (userId, credential) : le catalogue d'un utilisateur ne
 * dépend que de SES credentials. `credentialId` = `_id` du document
 * `LLMConfig` (change quand la clé est remplacée/supprimée).
 */
export function catalogCacheKey(userId: string, credentialId: string): string {
  return `${userId}:${credentialId}`;
}
