/**
 * US-J9-17 — backfill non destructif des `capabilities` des anciens
 * `AgentPrototype` / `AgentInstance` vers le modèle descripteur-driven.
 *
 * Suite Mongo (CI `backend-tests-mongo`) : round-trip obligatoire via les modèles
 * Mongoose (incident 2026-12-07 — tout champ migré DOIT exister dans le schéma).
 *
 * Fixtures couvertes :
 * - doc legacy sans champ `capabilities` ($unset) + modèle déprécié aliasé
 *   (`gpt-4o` -> `gpt-5` via `legacy_model_aliases`) + provider actif
 *   -> migration correcte depuis le descripteur de la cible ;
 * - provider désactivé (`llm_configs.enabled: false`) -> aucune écriture,
 *   repli resolver (['Chat']) ;
 * - provider local/inconnu -> aucune écriture ;
 * - modèle inconnu (hors registre) + provider actif -> profil `inferred` ['Chat'] ;
 * - doc déjà migré -> inchangé ;
 * - idempotence : 2 runs = même état, 0 écriture au second run ;
 * - `customizedFields` jamais modifié.
 */
import mongoose from 'mongoose';

import {
  backfillAgentCapabilities,
  capabilitiesFromDescriptor,
  providerIdOfCanonical,
  resolveAgentModelDescriptor,
  DEFAULT_AGENT_CAPABILITIES,
} from '../migrations/009_agent_capabilities_backfill';
import { AgentPrototype } from '../models/AgentPrototype.model';
import { AgentInstance } from '../models/AgentInstance.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { LegacyModelAlias } from '../models/LegacyModelAlias.model';
import { User } from '../models/User.model';
import { buildInferredDescriptor } from '../domain/llm/modelDescriptor';
import { CURATED_MODEL_REGISTRY } from '../domain/llm/modelRegistry.curated';

const GPT5_CAPABILITIES = [
  'Chat',
  'Function Calling',
  'Structured Outputs',
  'Output Formatting',
  'File Analysis',
  'URL Analysis',
  'OCR',
  'Reasoning Mode',
  'Cache Optimization',
  'Web Fetch Tool',
  'Web Search Tool (Anthropic)',
];

function db(): mongoose.mongo.Db {
  const handle = mongoose.connection.db;
  if (!handle) throw new Error('MongoDB handle unavailable in test');
  return handle;
}

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  return User.create({
    email: `j9-17-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `j917${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
}

async function createLegacyPrototype(userId: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) {
  const doc = await AgentPrototype.create({
    userId,
    name: 'Proto legacy',
    role: 'assistant',
    systemPrompt: 'sys',
    llmProvider: 'OpenAI',
    llmModel: 'gpt-4o',
    robotId: 'AR_001',
    ...overrides,
  });
  // Simule un ancien document : le champ capabilities n'existait pas.
  await db().collection('agent_prototypes').updateOne({ _id: doc._id }, { $unset: { capabilities: '' } });
  return doc;
}

async function createLegacyInstance(userId: mongoose.Types.ObjectId, overrides: Record<string, unknown> = {}) {
  const doc = await AgentInstance.create({
    workflowId: new mongoose.Types.ObjectId(),
    userId,
    executionId: `run-j9-17-${Math.random().toString(36).slice(2)}`,
    status: 'completed',
    name: 'Instance legacy',
    role: 'assistant',
    systemPrompt: 'sys',
    llmProvider: 'OpenAI',
    llmModel: 'gpt-4o',
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
    ...overrides,
  });
  await db().collection('agent_instances').updateOne({ _id: doc._id }, { $unset: { capabilities: '' } });
  return doc;
}

async function seedAliasGpt4o() {
  await LegacyModelAlias.create({
    alias: 'gpt-4o',
    targetModelId: 'gpt-5',
    providerId: 'openai',
    source: 'seed',
    reason: 'gpt-4o déprécié par OpenAI, remplacé par gpt-5',
  });
}

afterEach(async () => {
  await User.deleteMany({ email: /^j9-17-.*@test\.com$/i });
});

describe('US-J9-17 — fonctions pures (sans Mongo)', () => {
  it('providerIdOfCanonical résout les noms canoniques et rejette les locaux/inconnus', () => {
    expect(providerIdOfCanonical('OpenAI')).toBe('openai');
    expect(providerIdOfCanonical('Anthropic')).toBe('anthropic');
    expect(providerIdOfCanonical('LLM local (on premise)')).toBeNull();
    expect(providerIdOfCanonical('provider-inconnu')).toBeNull();
  });

  it('capabilitiesFromDescriptor : curated -> mapping complet avec Chat en tête, inferred -> [Chat]', () => {
    const gpt5 = CURATED_MODEL_REGISTRY.find((m) => m.id === 'gpt-5');
    expect(gpt5).toBeDefined();
    expect(capabilitiesFromDescriptor(gpt5!)).toEqual(GPT5_CAPABILITIES);

    const inferred = buildInferredDescriptor({ id: 'modele-inconnu', providerId: 'openai' });
    expect(capabilitiesFromDescriptor(inferred)).toEqual(DEFAULT_AGENT_CAPABILITIES);
  });

  it('resolveAgentModelDescriptor : alias résolu, alias provider-mismatch ignoré, inconnu -> inferred', () => {
    const aliases = new Map([['gpt-4o', { targetModelId: 'gpt-5', providerId: 'openai' }]]);

    const viaAlias = resolveAgentModelDescriptor('openai', 'gpt-4o', aliases);
    expect(viaAlias.id).toBe('gpt-5');
    expect(viaAlias.provenance).toBe('curated');

    // Alias avec providerId mismatch -> ignoré ; repli sur le curaté cross-provider (règle US-J9-04).
    const mismatch = resolveAgentModelDescriptor('anthropic', 'gpt-4o', aliases);
    expect(mismatch.id).toBe('gpt-4o');
    expect(mismatch.providerId).toBe('openai');

    const unknown = resolveAgentModelDescriptor('openai', 'modele-inconnu-xyz', new Map());
    expect(unknown.provenance).toBe('inferred');
  });
});

describe('US-J9-17 — backfill Mongo (round-trip)', () => {
  it('prototype legacy + modèle déprécié aliasé + provider actif -> capabilities du descripteur cible, round-trip Mongoose', async () => {
    const user = await createUserFixture('alias');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    await seedAliasGpt4o();
    const proto = await createLegacyPrototype(user._id);

    const summary = await backfillAgentCapabilities(db());

    expect(summary.prototypes.migrated).toBe(1);
    expect(summary.prototypes.skippedProviderInactive).toBe(0);

    // Round-trip via le modèle Mongoose : le champ existe bien dans le schéma.
    const reloaded = await AgentPrototype.findById(proto._id).lean();
    expect(reloaded?.capabilities).toEqual(GPT5_CAPABILITIES);
  });

  it('instance legacy -> backfill + customizedFields inchangé', async () => {
    const user = await createUserFixture('instance');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    await seedAliasGpt4o();
    const instance = await createLegacyInstance(user._id, {
      customizedFields: ['llmExecutionConfig.temperature'],
    });

    const summary = await backfillAgentCapabilities(db());

    expect(summary.instances.migrated).toBe(1);
    const reloaded = await AgentInstance.findById(instance._id).lean();
    expect(reloaded?.capabilities).toEqual(GPT5_CAPABILITIES);
    expect(reloaded?.customizedFields).toEqual(['llmExecutionConfig.temperature']);
  });

  it('provider désactivé -> aucune écriture (repli resolver [Chat])', async () => {
    const user = await createUserFixture('inactive');
    await LLMConfig.create({ userId: user._id, provider: 'Mistral', enabled: false });
    const proto = await createLegacyPrototype(user._id, { llmProvider: 'Mistral', llmModel: 'mistral-large-latest' });

    const summary = await backfillAgentCapabilities(db());

    expect(summary.prototypes.migrated).toBe(0);
    expect(summary.prototypes.skippedProviderInactive).toBe(1);
    const reloaded = await AgentPrototype.findById(proto._id).lean();
    expect(reloaded?.capabilities ?? []).toEqual([]); // aucun champ persisté -> resolver de repli
  });

  it('provider local/inconnu -> aucune écriture', async () => {
    const user = await createUserFixture('local');
    const proto = await createLegacyPrototype(user._id, {
      llmProvider: 'LLM local (on premise)',
      llmModel: 'qwen3-8b',
    });

    const summary = await backfillAgentCapabilities(db());

    expect(summary.prototypes.migrated).toBe(0);
    expect(summary.prototypes.skippedUnknownProvider).toBe(1);
    const reloaded = await AgentPrototype.findById(proto._id).lean();
    expect(reloaded?.capabilities ?? []).toEqual([]);
  });

  it('modèle inconnu + provider actif -> profil conservateur [Chat] persisté', async () => {
    const user = await createUserFixture('inferred');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const proto = await createLegacyPrototype(user._id, { llmModel: 'modele-inconnu-xyz' });

    const summary = await backfillAgentCapabilities(db());

    expect(summary.prototypes.migrated).toBe(1);
    const reloaded = await AgentPrototype.findById(proto._id).lean();
    expect(reloaded?.capabilities).toEqual(['Chat']);
  });

  it('document déjà migré -> inchangé', async () => {
    const user = await createUserFixture('already');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    const proto = await AgentPrototype.create({
      userId: user._id,
      name: 'Proto déjà migré',
      llmProvider: 'OpenAI',
      llmModel: 'gpt-5',
      robotId: 'AR_001',
      capabilities: ['Chat', 'Embedding'],
    });

    const summary = await backfillAgentCapabilities(db());

    expect(summary.prototypes.scanned).toBe(0);
    expect(summary.prototypes.migrated).toBe(0);
    const reloaded = await AgentPrototype.findById(proto._id).lean();
    expect(reloaded?.capabilities).toEqual(['Chat', 'Embedding']);
  });

  it('idempotence : 2 runs = même état, 0 écriture au second run', async () => {
    const user = await createUserFixture('idempotent');
    await LLMConfig.create({ userId: user._id, provider: 'OpenAI', enabled: true });
    await seedAliasGpt4o();
    await createLegacyPrototype(user._id);
    const instance = await createLegacyInstance(user._id, {
      customizedFields: ['capabilities', 'llmExecutionConfig.maxTokens'],
    });

    const first = await backfillAgentCapabilities(db());
    expect(first.prototypes.migrated).toBe(1);
    expect(first.instances.migrated).toBe(1);

    const snapshotAfterFirst = await db()
      .collection('agent_prototypes')
      .find({})
      .toArray();
    const snapshotInstancesAfterFirst = await db()
      .collection('agent_instances')
      .find({})
      .toArray();

    const second = await backfillAgentCapabilities(db());
    expect(second.prototypes.migrated).toBe(0);
    expect(second.instances.migrated).toBe(0);
    expect(second.prototypes.scanned).toBe(0);
    expect(second.instances.scanned).toBe(0);

    const snapshotAfterSecond = await db()
      .collection('agent_prototypes')
      .find({})
      .toArray();
    const snapshotInstancesAfterSecond = await db()
      .collection('agent_instances')
      .find({})
      .toArray();
    expect(snapshotAfterSecond).toEqual(snapshotAfterFirst);
    expect(snapshotInstancesAfterSecond).toEqual(snapshotInstancesAfterFirst);

    const reloaded = await AgentInstance.findById(instance._id).lean();
    expect(reloaded?.capabilities).toEqual(GPT5_CAPABILITIES);
    expect(reloaded?.customizedFields).toEqual(['capabilities', 'llmExecutionConfig.maxTokens']);
  });
});
