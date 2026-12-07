/**
 * @file modelCatalog.providerEndpoints.ts
 * @description Endpoints `GET /models` des providers cloud, appelés UNIQUEMENT
 * côté serveur par `ModelCatalogService` avec la clé déchiffrée par le vault
 * (J9-LLM / US-J9-02, zero-secret J8-SEC : aucun appel provider depuis le front).
 *
 * La clé n'est jamais loggée ni persistée ici : elle n'existe que dans la
 * portée de `buildRequest(apiKey, cursor)` -> requête `fetch`.
 *
 * US-J9-20 : exception Bedrock — la credential vault est un JSON AWS
 * (accessKeyId/secretAccessKey/region), signée SigV4 dans `buildRequest`
 * (jamais un bearer).
 */
import { bedrockListModelsUrl, parseBedrockCredential, signRequest } from './adapters/sigv4';

export interface ProviderModelsRequest {
  url: string;
  headers: Record<string, string>;
}

export interface ProviderModelsEndpoint {
  /** Construit la requête de listing (page suivante via `cursor`, ex. `after` Anthropic). */
  buildRequest: (apiKey: string, cursor?: string) => ProviderModelsRequest;
  /** Extrait les ids de modèles du body JSON. */
  extractModelIds: (body: unknown) => string[];
  /** Curseur de la page suivante, ou null (pagination Anthropic `has_more`/`last_id`). */
  nextCursor?: (body: unknown) => string | null;
}

const bearer = (baseUrl: string): ProviderModelsEndpoint => ({
  buildRequest: (apiKey) => ({
    url: baseUrl,
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  }),
  extractModelIds,
});

/**
 * Extraction générique des ids : couvre `{ data: [{ id }] }` (OpenAI-compatible),
 * `{ models: [{ name: 'models/...' | id }] }` (Gemini) et un tableau nu `[{ id }]}`.
 */
export function extractModelIds(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const ids: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim().length > 0) ids.push(value.trim());
  };
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.data)) {
    for (const item of record.data) {
      if (item && typeof item === 'object') push((item as Record<string, unknown>).id);
    }
  } else if (Array.isArray(record.models)) {
    for (const item of record.models) {
      if (item && typeof item === 'object') {
        const entry = item as Record<string, unknown>;
        const name = typeof entry.name === 'string' ? entry.name.replace(/^models\//, '') : entry.id;
        push(name);
      }
    }
  } else if (Array.isArray(body)) {
    for (const item of body) {
      if (item && typeof item === 'object') push((item as Record<string, unknown>).id);
    }
  }
  return [...new Set(ids)];
}

/** Pages Anthropic : `has_more` + `last_id` -> paramètre `after`. */
function anthropicNextCursor(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (record.has_more === true && typeof record.last_id === 'string' && record.last_id) {
    return record.last_id;
  }
  return null;
}

/**
 * Clés = ids logiques du registre d'adapters (`llmProviderRegistry`).
 * Ajouter un provider = une entrée ici (OCP), zéro modification du service.
 */
export const PROVIDER_MODELS_ENDPOINTS: Record<string, ProviderModelsEndpoint> = {
  anthropic: {
    buildRequest: (apiKey, cursor) => ({
      url: `https://api.anthropic.com/v1/models?limit=1000${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`,
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        Accept: 'application/json',
      },
    }),
    extractModelIds,
    nextCursor: anthropicNextCursor,
  },
  openai: bearer('https://api.openai.com/v1/models'),
  gemini: {
    buildRequest: (apiKey) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      headers: { Accept: 'application/json' },
    }),
    extractModelIds,
  },
  mistral: bearer('https://api.mistral.ai/v1/models'),
  grok: bearer('https://api.x.ai/v1/models'),
  qwen: bearer('https://dashscope.aliyuncs.com/api/v1/models'),
  perplexity: bearer('https://api.perplexity.ai/models'),
  kimi: bearer('https://kimi-k2.ai/api/v1/models'),
  deepseek: bearer('https://api.deepseek.com/models'),
  // US-J9-07 : GLM (Zhipu) = 10e provider — endpoint natif Zhipu.
  glm: bearer('https://api.zhipu.ai/api/paas/v4/models'),
  // US-J9-20 : Amazon Bedrock = 11e provider — plan de contrôle
  // `bedrock.<region>.amazonaws.com` (ListFoundationModels), signé SigV4 côté
  // serveur (la credential vault Bedrock est un JSON, jamais un bearer).
  bedrock: {
    buildRequest: (credentialJson) => {
      const credential = parseBedrockCredential(credentialJson);
      return signRequest({
        method: 'GET',
        url: bedrockListModelsUrl(credential.region),
        headers: { Accept: 'application/json' },
        body: '',
        service: 'bedrock',
        region: credential.region,
        credentials: credential,
      });
    },
    extractModelIds: (body) => {
      if (!body || typeof body !== 'object') return [];
      const summaries = (body as Record<string, unknown>).modelSummaries;
      if (!Array.isArray(summaries)) return [];
      const ids: string[] = [];
      for (const item of summaries) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).modelId === 'string') {
          ids.push((item as Record<string, unknown>).modelId as string);
        }
      }
      return [...new Set(ids)];
    },
  },
};
