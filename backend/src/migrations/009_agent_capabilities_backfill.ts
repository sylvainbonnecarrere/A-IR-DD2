/**
 * @file 009_agent_capabilities_backfill.ts
 * @description US-J9-17 (J9-LLM, vague W4) — backfill NON DESTRUCTIF des
 * `capabilities` persistées sur `agent_prototypes` / `agent_instances`.
 *
 * Pour chaque document sans `capabilities` persistées (champ absent ou tableau
 * vide — les anciens documents créés avant US-J9-12/13/14) :
 *   1. provider canonique (`llmProvider`, ex. `OpenAI`) -> providerId logique
 *      via `llmProviderRegistry` ;
 *   2. provider actif = `llm_configs` enabled:true pour (userId, provider) —
 *      provider inconnu/local ou désactivé -> AUCUNE écriture (le resolver
 *      runtime `resolveAgentCapabilities` garde son repli descripteur/[Chat]) ;
 *   3. résolution d'alias legacy (`legacy_model_aliases`, ex. `gpt-4o` ->
 *      `gpt-5`) puis descripteur du registre curaté (repli `inferred`) ;
 *   4. écriture `$set: { capabilities }` — `customizedFields` JAMAIS touché,
 *      aucune suppression, un log par document migré (ids uniquement).
 *
 * Idempotent : un document déjà migré (capabilities non vide) n'est plus
 * resélectionné — rejouer le script n'a aucun effet de bord.
 *
 * Le champ migré (`capabilities`) existe dans les schémas Mongoose des deux
 * modèles (incident 2026-12-07 : tout champ migré DOIT exister dans le schéma,
 * test round-trip Mongo obligatoire dans `j9-17-agent-capabilities-backfill.test.ts`).
 *
 * Le mapping descripteur -> chaînes `capabilities` est le MIROIR back de
 * `utils/llm/descriptorCapabilities.ts` (front) : mêmes valeurs que l'enum
 * `LLMCapability`, même profil conservateur (`inferred` -> ['Chat'] seul),
 * pour que l'état persisté soit identique à ce que le resolver front dérive.
 */
import mongoose from 'mongoose';
import { logger } from '../services/logger';
import { normalizeLegacyAlias } from '../domain/llm/modelCatalog.contract';
import { buildInferredDescriptor, type ModelCapabilities, type ModelDescriptor } from '../domain/llm/modelDescriptor';
import { CURATED_MODEL_REGISTRY } from '../domain/llm/modelRegistry.curated';
import { llmProviderRegistry } from '../services/llm/llmProviderRegistry';
import { isCloudProvider } from '../utils/providerUtils';

const DEFAULT_MONGODB_URI = 'mongodb://localhost:27017/aitest';

/** Contrat UI par défaut : tout modèle fait du chat (valeur enum front `LLMCapability.Chat`). */
export const DEFAULT_AGENT_CAPABILITIES = ['Chat'];

/**
 * Miroir back de `DESCRIPTOR_CAPABILITY_TO_LLM_CAPABILITIES` (front,
 * `utils/llm/descriptorCapabilities.ts`) : une entrée par champ de
 * `ModelCapabilities`, valeurs = enum `LLMCapability` (types.ts front).
 * Les champs sans équivalent (`audio`, `voiceInput`) sont documentés dans
 * `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` (J10+).
 */
const DESCRIPTOR_CAPABILITY_TO_CAPABILITY_STRINGS: Record<keyof ModelCapabilities, string[]> = {
  streaming: ['Chat'],
  toolCalling: ['Function Calling'],
  strictStructuredOutputs: ['Structured Outputs', 'Output Formatting'],
  vision: ['File Analysis', 'URL Analysis', 'OCR'],
  reasoning: ['Reasoning Mode'],
  promptCaching: ['Cache Optimization'],
  imageGeneration: ['Image Generation'],
  imageModification: ['Image Modification'],
  videoGeneration: ['Video Generation'],
  mapsGrounding: ['Maps Grounding'],
  webSearchGrounding: ['Web Search Grounding'],
  webFetch: ['Web Fetch Tool'],
  webSearchTool: ['Web Search Tool (Anthropic)'],
  audio: [],
  voiceInput: [],
};

/**
 * Capabilities persistées dérivées d'un descripteur de modèle — même règle que
 * le front (`llmCapabilitiesFromDescriptor`) : `Chat` toujours présent, profil
 * conservateur `['Chat']` si `provenance: 'inferred'`. Fonction PURE.
 */
export function capabilitiesFromDescriptor(descriptor: ModelDescriptor): string[] {
  const capabilities: string[] = [...DEFAULT_AGENT_CAPABILITIES];
  if (descriptor.provenance === 'inferred') {
    return capabilities;
  }
  const caps = descriptor.capabilities;
  for (const [flag, mapped] of Object.entries(DESCRIPTOR_CAPABILITY_TO_CAPABILITY_STRINGS) as Array<
    [keyof ModelCapabilities, string[]]
  >) {
    if (caps[flag]) capabilities.push(...mapped);
  }
  return [...new Set(capabilities)];
}

interface LegacyAliasEntry {
  targetModelId: string;
  providerId?: string;
}

interface AgentDocLike {
  _id: unknown;
  userId: unknown;
  llmProvider: unknown;
  llmModel: unknown;
  capabilities?: unknown;
}

export interface CollectionBackfillSummary {
  collectionFound: boolean;
  scanned: number;
  migrated: number;
  alreadyMigrated: number;
  skippedUnknownProvider: number;
  skippedProviderInactive: number;
}

export interface AgentCapabilitiesBackfillSummary {
  prototypes: CollectionBackfillSummary;
  instances: CollectionBackfillSummary;
}

const EMPTY_SUMMARY = (): CollectionBackfillSummary => ({
  collectionFound: false,
  scanned: 0,
  migrated: 0,
  alreadyMigrated: 0,
  skippedUnknownProvider: 0,
  skippedProviderInactive: 0,
});

function toIdString(value: unknown): string | undefined {
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (typeof value === 'string' && value.trim()) return value;
  return undefined;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function hasPersistedCapabilities(value: unknown): boolean {
  return Array.isArray(value) && value.some((entry) => typeof entry === 'string' && entry.length > 0);
}

/** providerId logique (ex. `openai`) depuis le nom canonique persisté (ex. `OpenAI`). */
export function providerIdOfCanonical(llmProvider: string): string | null {
  return llmProviderRegistry.get(llmProvider)?.provider ?? null;
}

/**
 * Résout le descripteur catalogue d'un agent (alias legacy inclus) — SANS I/O
 * Mongo (l'alias est passé en paramètre). Ordre : alias -> cible curatée du
 * provider -> curatée d'un autre provider (id identique) -> `inferred`.
 */
export function resolveAgentModelDescriptor(
  providerId: string,
  llmModel: string,
  aliases: Map<string, LegacyAliasEntry>,
): ModelDescriptor {
  const alias = aliases.get(normalizeLegacyAlias(llmModel));
  const effectiveModelId = alias && (!alias.providerId || alias.providerId === providerId) ? alias.targetModelId : llmModel;

  const normalizedTarget = effectiveModelId.trim().toLowerCase();
  const providerScoped = CURATED_MODEL_REGISTRY.find(
    (model) => model.providerId === providerId && model.id.toLowerCase() === normalizedTarget,
  );
  const curated = providerScoped ?? CURATED_MODEL_REGISTRY.find((model) => model.id.toLowerCase() === normalizedTarget);
  if (curated) return curated;
  return buildInferredDescriptor({ id: effectiveModelId, providerId, family: providerId });
}

async function loadAliasMap(db: mongoose.mongo.Db): Promise<Map<string, LegacyAliasEntry>> {
  const collections = await db.listCollections({ name: 'legacy_model_aliases' }).toArray();
  const map = new Map<string, LegacyAliasEntry>();
  if (collections.length === 0) return map;
  const docs = await db.collection('legacy_model_aliases').find({}).toArray();
  for (const doc of docs) {
    const alias = asNonEmptyString(doc.alias);
    const targetModelId = asNonEmptyString(doc.targetModelId);
    if (!alias || !targetModelId) continue;
    map.set(normalizeLegacyAlias(alias), {
      targetModelId,
      ...(asNonEmptyString(doc.providerId) ? { providerId: asNonEmptyString(doc.providerId) } : {}),
    });
  }
  return map;
}

/** Set `userId:provider` des providers cloud actifs (llm_configs.enabled = true). */
async function loadActiveCloudProviders(db: mongoose.mongo.Db): Promise<Set<string>> {
  const active = new Set<string>();
  const collections = await db.listCollections({ name: 'llm_configs' }).toArray();
  if (collections.length === 0) return active;
  const docs = await db.collection('llm_configs').find({ enabled: true }).project({ userId: 1, provider: 1 }).toArray();
  for (const doc of docs) {
    const userId = toIdString(doc.userId);
    const provider = asNonEmptyString(doc.provider);
    if (userId && provider && isCloudProvider(provider)) active.add(`${userId}:${provider}`);
  }
  return active;
}

async function backfillCollection(
  db: mongoose.mongo.Db,
  collectionName: 'agent_prototypes' | 'agent_instances',
  aliases: Map<string, LegacyAliasEntry>,
  activeCloudProviders: Set<string>,
): Promise<CollectionBackfillSummary> {
  const summary = EMPTY_SUMMARY();
  const collections = await db.listCollections({ name: collectionName }).toArray();
  if (collections.length === 0) return summary;
  summary.collectionFound = true;

  const collection = db.collection(collectionName);
  const docs = (await collection
    .find({
      $or: [{ capabilities: { $exists: false } }, { capabilities: null }, { capabilities: { $size: 0 } }],
    })
    .toArray()) as AgentDocLike[];

  for (const doc of docs) {
    summary.scanned += 1;
    if (hasPersistedCapabilities(doc.capabilities)) {
      summary.alreadyMigrated += 1;
      continue;
    }

    const idString = toIdString(doc._id);
    const userId = toIdString(doc.userId);
    const llmProvider = asNonEmptyString(doc.llmProvider);
    const llmModel = asNonEmptyString(doc.llmModel);
    if (!idString || !mongoose.Types.ObjectId.isValid(idString) || !userId || !llmProvider || !llmModel) {
      logger.warn('[Migration 009] document ignoré (champs requis manquants)', { collection: collectionName, docId: idString ?? null });
      continue;
    }

    const providerId = providerIdOfCanonical(llmProvider);
    if (!providerId) {
      // Provider local/inconnu : pas de descripteur catalogue -> repli resolver, aucune écriture.
      summary.skippedUnknownProvider += 1;
      logger.info('[Migration 009] provider non résolu en providerId, document laissé tel quel (repli resolver)', {
        collection: collectionName,
        docId: idString,
        provider: llmProvider,
      });
      continue;
    }

    if (!activeCloudProviders.has(`${userId}:${llmProvider}`)) {
      // Provider désactivé pour cet utilisateur -> aucune écriture (repli resolver `descripteur ?? [Chat]`).
      summary.skippedProviderInactive += 1;
      logger.info('[Migration 009] provider inactif pour cet utilisateur, document laissé tel quel (repli resolver)', {
        collection: collectionName,
        docId: idString,
        provider: llmProvider,
        model: llmModel,
      });
      continue;
    }

    const descriptor = resolveAgentModelDescriptor(providerId, llmModel, aliases);
    const capabilities = capabilitiesFromDescriptor(descriptor);

    await collection.updateOne({ _id: new mongoose.Types.ObjectId(idString) }, { $set: { capabilities } });
    summary.migrated += 1;
    logger.info('[Migration 009] capabilities backfillées depuis le descripteur', {
      collection: collectionName,
      docId: idString,
      providerId,
      model: descriptor.id,
      aliasResolved: descriptor.id.toLowerCase() !== llmModel.trim().toLowerCase(),
      provenance: descriptor.provenance,
      capabilitiesCount: capabilities.length,
    });
  }

  return summary;
}

/**
 * Backfill idempotent des `capabilities` sur `agent_prototypes` + `agent_instances`.
 * Aucune suppression de données ; `customizedFields` jamais modifié.
 */
export async function backfillAgentCapabilities(db: mongoose.mongo.Db): Promise<AgentCapabilitiesBackfillSummary> {
  const aliases = await loadAliasMap(db);
  const activeCloudProviders = await loadActiveCloudProviders(db);
  const prototypes = await backfillCollection(db, 'agent_prototypes', aliases, activeCloudProviders);
  const instances = await backfillCollection(db, 'agent_instances', aliases, activeCloudProviders);
  return { prototypes, instances };
}

async function runUp(): Promise<void> {
  const mongoUri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI;
  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('MongoDB database handle unavailable');
    }

    const summary = await backfillAgentCapabilities(db);
    logger.info('[Migration 009] agent capabilities backfill terminé', {
      prototypes: summary.prototypes,
      instances: summary.instances,
    });
  } finally {
    await mongoose.connection.close();
  }
}

const direction = process.argv[2] || 'up';
const isDirectCliInvocation = /(^|[\\/])009_agent_capabilities_backfill\.(ts|js)$/.test(process.argv[1] ?? '');

if (isDirectCliInvocation) {
  if (direction !== 'up') {
    logger.error(`[Migration 009] Direction non supportée: ${direction}. Seule la migration 'up' est autorisée.`);
    process.exit(1);
  }

  runUp().catch((err) => {
    logger.error('[Migration 009] ERREUR:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
