import {
  CATALOG_CACHE_TTL_MS,
  LegacyModelAliasSchema,
  ModelCatalogResponseSchema,
  catalogCacheKey,
  normalizeLegacyAlias,
} from '../modelCatalog.contract';
import { buildInferredDescriptor } from '../modelDescriptor';

describe('modelCatalog.contract (US-J9-02)', () => {
  it('valide un alias legacy conforme et normalise en minuscules', () => {
    const parsed = LegacyModelAliasSchema.parse({
      alias: 'gpt-4o',
      targetModelId: 'gpt-5',
      providerId: 'openai',
      source: 'seed',
      reason: 'modèle déprécié',
    });
    expect(parsed.alias).toBe('gpt-4o');
    expect(parsed.source).toBe('seed');
    expect(normalizeLegacyAlias('  GPT-4O ')).toBe('gpt-4o');
  });

  it('rejette un alias sans targetModelId et une source inconnue', () => {
    expect(LegacyModelAliasSchema.safeParse({ alias: 'gpt-4o' }).success).toBe(false);
    expect(LegacyModelAliasSchema.safeParse({ alias: 'x', targetModelId: 'y', source: 'inconnu' }).success).toBe(false);
  });

  it('source a une valeur par défaut (manual)', () => {
    const parsed = LegacyModelAliasSchema.parse({ alias: 'a', targetModelId: 'b' });
    expect(parsed.source).toBe('manual');
  });

  it('valide une réponse de catalogue { models, aliases, generatedAt }', () => {
    const response = ModelCatalogResponseSchema.parse({
      models: [buildInferredDescriptor({ id: 'gpt-9-ultra', providerId: 'openai' })],
      aliases: [{ alias: 'gpt-4o', targetModelId: 'gpt-5', providerId: 'openai', source: 'seed' }],
      generatedAt: new Date().toISOString(),
    });
    expect(response.models).toHaveLength(1);
    expect(response.models[0].provenance).toBe('inferred');
    expect(response.aliases[0].alias).toBe('gpt-4o');
  });

  it('rejette une réponse sans generatedAt ISO', () => {
    expect(ModelCatalogResponseSchema.safeParse({ models: [], aliases: [], generatedAt: 'pas-une-date' }).success).toBe(false);
  });

  it('clé de cache = (userId, credential), TTL ~6 h', () => {
    expect(catalogCacheKey('u1', 'c1')).toBe('u1:c1');
    expect(catalogCacheKey('u1', 'c1')).not.toBe(catalogCacheKey('u2', 'c1'));
    expect(CATALOG_CACHE_TTL_MS).toBe(6 * 60 * 60 * 1000);
  });
});
