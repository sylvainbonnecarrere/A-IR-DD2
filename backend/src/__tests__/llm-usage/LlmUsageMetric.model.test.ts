/**
 * Tests du modèle LlmUsageMetric (J8-SEC / US-SEC-09) : compteurs + métadonnées
 * uniquement (jamais de contenu de prompt/complétion, jamais de `cost`),
 * index (userId, createdAt) et (provider, createdAt).
 */
import mongoose from 'mongoose';
import { LlmUsageMetric } from '../../models/LlmUsageMetric.model';

describe('LlmUsageMetric model (US-SEC-09)', () => {
  it('persiste compteurs + métadonnées (runId, agentInstanceId) avec timestamps', async () => {
    const userId = new mongoose.Types.ObjectId();
    const agentInstanceId = new mongoose.Types.ObjectId();
    const doc = await LlmUsageMetric.create({
      userId,
      provider: 'anthropic',
      model: 'claude-x',
      tokensIn: 25,
      tokensOut: 42,
      totalTokens: 67,
      agentInstanceId,
      runId: 'run-42',
    });

    expect(doc._id).toBeDefined();
    expect(doc.createdAt).toBeInstanceOf(Date);
    const stored = await LlmUsageMetric.findById(doc._id).lean();
    expect(stored).toMatchObject({
      userId,
      provider: 'anthropic',
      model: 'claude-x',
      tokensIn: 25,
      tokensOut: 42,
      totalTokens: 67,
      runId: 'run-42',
    });
    expect(String(stored?.agentInstanceId)).toBe(String(agentInstanceId));
  });

  it('agentInstanceId et runId optionnels', async () => {
    const doc = await LlmUsageMetric.create({
      userId: new mongoose.Types.ObjectId(),
      provider: 'openai',
      model: 'gpt-x',
      tokensIn: 1,
      tokensOut: 2,
      totalTokens: 3,
    });
    expect(doc.agentInstanceId).toBeUndefined();
    expect(doc.runId).toBeUndefined();
  });

  it('validation : compteurs négatifs ou provider/model vide rejetés', async () => {
    const userId = new mongoose.Types.ObjectId();
    await expect(
      LlmUsageMetric.create({ userId, provider: 'openai', model: 'gpt-x', tokensIn: -1, tokensOut: 0, totalTokens: 0 }),
    ).rejects.toThrow();
    await expect(
      LlmUsageMetric.create({ userId, provider: '', model: 'gpt-x', tokensIn: 0, tokensOut: 0, totalTokens: 0 }),
    ).rejects.toThrow();
    await expect(
      LlmUsageMetric.create({ userId, provider: 'openai', model: '  ', tokensIn: 0, tokensOut: 0, totalTokens: 0 }),
    ).rejects.toThrow();
  });

  it('schéma = compteurs uniquement : aucun champ prompt/content/completion/cost/apiKey', () => {
    const paths = Object.keys(LlmUsageMetric.schema.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        'userId',
        'provider',
        'model',
        'tokensIn',
        'tokensOut',
        'totalTokens',
        'agentInstanceId',
        'runId',
        'createdAt',
        'updatedAt',
      ]),
    );
    for (const forbidden of ['prompt', 'content', 'completion', 'cost', 'apiKey', 'secret', 'messages']) {
      expect(paths).not.toContain(forbidden);
    }
  });

  it('schéma strict : un champ de contenu injecté n est jamais persisté (RGPD)', async () => {
    const doc = await LlmUsageMetric.create({
      userId: new mongoose.Types.ObjectId(),
      provider: 'openai',
      model: 'gpt-x',
      tokensIn: 1,
      tokensOut: 1,
      totalTokens: 2,
      ...({ prompt: 'contenu secret du prompt', cost: 0.01 } as Record<string, unknown>),
    });
    const raw = await LlmUsageMetric.collection.findOne({ _id: doc._id });
    expect(raw).not.toBeNull();
    expect(raw).not.toHaveProperty('prompt');
    expect(raw).not.toHaveProperty('cost');
    expect(JSON.stringify(raw)).not.toContain('contenu secret du prompt');
  });

  it('index (userId, createdAt) et (provider, createdAt) déclarés', () => {
    const specs = LlmUsageMetric.schema.indexes().map(([spec]) => spec);
    expect(specs).toContainEqual({ userId: 1, createdAt: -1 });
    expect(specs).toContainEqual({ provider: 1, createdAt: -1 });
  });
});
