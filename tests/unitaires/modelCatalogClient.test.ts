import { describe, expect, it, jest, beforeEach } from '@jest/globals';

import { fetchModelCatalog, ModelCatalogClientError } from '../../services/llm/modelCatalogClient';
import { authSessionStorage } from '../../utils/authSessionStorage';

const catalogPayload = {
  models: [
    {
      id: 'gpt-5',
      providerId: 'openai',
      displayName: 'GPT-5',
      family: 'gpt',
      status: 'active',
      limits: { contextWindow: 400_000, maxOutputTokens: 128_000 },
      capabilities: {
        streaming: true,
        toolCalling: true,
        strictStructuredOutputs: true,
        vision: true,
        audio: false,
        reasoning: true,
        promptCaching: true,
        imageGeneration: false,
        imageModification: false,
        videoGeneration: false,
        mapsGrounding: false,
        webSearchGrounding: false,
        webFetch: false,
        webSearchTool: false,
        voiceInput: false,
      },
      supportedParameters: [],
      provenance: 'curated',
    },
  ],
  aliases: [{ alias: 'gpt-4o', targetModelId: 'gpt-5', providerId: 'openai', source: 'seed' }],
  generatedAt: '2026-12-03T18:30:00.000Z',
};

const jsonResponse = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

// QA 2026-12-08 : session factice pour que fetchModelCatalog ne bascule pas en repli invité
// (le catalogue /api/llm/models est requireAuth ; sans session = catalogue vide, 0 requête).
beforeEach(() => {
  // Lot L2 : session factice en mémoire (plus de localStorage).
  authSessionStorage.clear();
  authSessionStorage.write({
    user: { id: 'u-test', email: 'u-test@test.local', role: 'user' as const },
    accessToken: 'test-token',
    refreshToken: 'rt',
  });
});

describe('US-J9-08 — modelCatalogClient (GET /api/llm/models)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('retourne le catalogue quand la réponse est conforme (aucun secret requis, Bearer seul)', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(catalogPayload)) as unknown as typeof fetch;
    const catalog = await fetchModelCatalog({ fetchImpl });
    expect(catalog.models).toHaveLength(1);
    expect(catalog.aliases[0].alias).toBe('gpt-4o');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const calledUrl = String((fetchImpl as jest.Mock).mock.calls[0][0]);
    expect(calledUrl).toContain('/api/llm/models');
  });

  it('lève ModelCatalogClientError sur HTTP 500', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse({}, 500)) as unknown as typeof fetch;
    await expect(fetchModelCatalog({ fetchImpl })).rejects.toBeInstanceOf(ModelCatalogClientError);
  });

  it("lève ModelCatalogClientError si le contrat de réponse n'est pas satisfait", async () => {
    const fetchImpl = jest.fn(async () => jsonResponse({ models: 'nope' })) as unknown as typeof fetch;
    await expect(fetchModelCatalog({ fetchImpl })).rejects.toBeInstanceOf(ModelCatalogClientError);
  });
});
