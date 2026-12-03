/**
 * Tests de l'adapter OpenAI (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/openAIService.ts` via le SDK officiel `openai` (client injecté en
 * test) — golden fixtures (mêmes chunks amont → chunks `UnifiedStreamChunk`
 * attendus, même payload envoyé), erreurs amont mappées, abort, validateKey.
 * Aucun secret réel : clés factices uniquement.
 */
import { APIError } from 'openai';

import {
  OpenAIProviderAdapter,
  OPENAI_PROVIDER_ID,
  type OpenAISdkClientLike,
  type OpenAIStreamChunkLike,
} from '../adapters/openai.adapter';
import { AnthropicProviderAdapter } from '../adapters/anthropic.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-${'b'.repeat(24)}`;

const GOLDEN_SDK_CHUNKS: OpenAIStreamChunkLike[] = [
  { choices: [{ delta: { content: 'Bonjour' }, finish_reason: null }] },
  { choices: [{ delta: { content: ' le monde' }, finish_reason: null }] },
  {
    choices: [
      {
        delta: {
          tool_calls: [{ index: 0, id: 'call_01', function: { name: 'get_weather', arguments: '' } }],
        },
        finish_reason: null,
      },
    ],
  },
  {
    choices: [
      {
        delta: {
          tool_calls: [{ index: 0, function: { arguments: '{"city":"Pa' } }],
        },
        finish_reason: null,
      },
    ],
  },
  {
    choices: [
      {
        delta: { tool_calls: [{ index: 0, function: { arguments: 'ris"}' } }] },
        finish_reason: 'tool_calls',
      },
    ],
  },
  { choices: [], usage: { prompt_tokens: 12, completion_tokens: 34 } },
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' le monde' },
  { type: 'tool_call_start', id: 'call_01', name: 'get_weather' },
  { type: 'tool_call_delta', id: 'call_01', argumentsDelta: '{"city":"Pa' },
  { type: 'tool_call_delta', id: 'call_01', argumentsDelta: 'ris"}' },
  { type: 'tool_call_end', id: 'call_01', arguments: { city: 'Paris' } },
  { type: 'usage', provider: OPENAI_PROVIDER_ID, model: 'gpt-x', tokensIn: 12, tokensOut: 34 },
  { type: 'done', finishReason: 'tool_calls' },
];

function fakeClient(chunks: OpenAIStreamChunkLike[], capture?: { body?: Record<string, unknown> }): OpenAISdkClientLike {
  return {
    chat: {
      completions: {
        create: async (body) => {
          if (capture) capture.body = body as Record<string, unknown>;
          return (async function* () {
            for (const chunk of chunks) yield chunk;
          })();
        },
      },
    },
    models: { list: async () => ({ data: [] }) },
  };
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const baseRequest: UnifiedChatRequest = {
  provider: OPENAI_PROVIDER_ID,
  model: 'gpt-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('OpenAIProviderAdapter (US-SEC-04)', () => {
  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = new OpenAIProviderAdapter({ createClient: () => fakeClient([]) });
    expect(adapter.provider).toBe('openai');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'vision']));
    expect(llmProviderRegistry.get('openai')?.provider).toBe('openai');
    expect(llmProviderRegistry.get('OpenAI')?.provider).toBe('openai');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['anthropic', 'openai']));
  });

  it('golden : mêmes chunks SDK amont → chunks UnifiedStreamChunk attendus', async () => {
    const adapter = new OpenAIProviderAdapter({ createClient: () => fakeClient(GOLDEN_SDK_CHUNKS) });
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : body identique au lift & shift du front (+ stream_options usage)', async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const adapter = new OpenAIProviderAdapter({
      createClient: () => fakeClient([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }], capture),
    });

    const req: UnifiedChatRequest = {
      provider: 'openai',
      model: 'gpt-x',
      stream: true,
      systemPrompt: 'Tu es un robot.',
      messages: [
        { role: 'user', content: 'Salut' },
        { role: 'assistant', content: '', toolCalls: [{ id: 'call_00', name: 'get_weather', arguments: { city: 'Paris' } }] },
        { role: 'tool', content: '{"temp":21}', toolCallId: 'call_00', name: 'get_weather' },
      ],
      tools: [{ name: 'get_weather', description: 'météo', inputSchema: { type: 'object' } }],
      outputConfig: { format: 'json' },
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(capture.body).toEqual({
      model: 'gpt-x',
      messages: [
        { role: 'system', content: 'Tu es un robot.' },
        { role: 'user', content: 'Salut' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call_00', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }],
        },
        { role: 'tool', tool_call_id: 'call_00', content: '{"temp":21}' },
      ],
      stream: true,
      tools: [{ type: 'function', function: { name: 'get_weather', description: 'météo', parameters: { type: 'object' } } }],
      tool_choice: 'auto',
      response_format: { type: 'json_object' },
      stream_options: { include_usage: true },
    });
  });

  it('outputConfig.format non-json → instruction de wrap dans le system (idem front), pas de response_format', async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const adapter = new OpenAIProviderAdapter({
      createClient: () => fakeClient([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }], capture),
    });
    await collect(
      adapter.streamChat(
        { ...baseRequest, systemPrompt: 'Sys', outputConfig: { format: 'xml' } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    const messages = capture.body?.messages as Array<Record<string, unknown>>;
    expect(messages[0]).toEqual({
      role: 'system',
      content:
        'Sys\n\nIMPORTANT: You MUST format your entire response as valid xml. Ensure the output is a single, valid code block without any extraneous text, explanations, or code fences.',
    });
    expect(capture.body?.response_format).toBeUndefined();
  });

  it('erreur SDK amont 401 → UpstreamHttpError(401) (mappé PROVIDER_KEY_INVALID par le proxy)', async () => {
    const failing: OpenAISdkClientLike = {
      chat: {
        completions: {
          create: async () => {
            throw new APIError(401, { error: { message: 'Incorrect API key' } }, 'Unauthorized', new Headers());
          },
        },
      },
      models: { list: async () => ({}) },
    };
    const adapter = new OpenAIProviderAdapter({ createClient: () => failing });
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('OpenAI API error: 401'),
    });
  });

  it('erreur SDK mid-stream (429) → UpstreamHttpError(429)', async () => {
    const adapter = new OpenAIProviderAdapter({
      createClient: () => ({
        chat: {
          completions: {
            create: async () =>
              (async function* () {
                yield { choices: [{ delta: { content: 'par' }, finish_reason: null }] } as OpenAIStreamChunkLike;
                throw new APIError(429, { error: { message: 'rate limited' } }, 'Too Many Requests', new Headers());
              })(),
          },
        },
        models: { list: async () => ({}) },
      }),
    });
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 429,
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans création de client', async () => {
    let created = false;
    const adapter = new OpenAIProviderAdapter({
      createClient: () => {
        created = true;
        return fakeClient([]);
      },
    });
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(created).toBe(false);
  });

  it('abort du signal mid-stream → le générateur se termine sans erreur', async () => {
    const adapter = new OpenAIProviderAdapter({
      createClient: () => ({
        chat: {
          completions: {
            create: async (_body, options) =>
              (async function* () {
                yield { choices: [{ delta: { content: 'a' }, finish_reason: null }] } as OpenAIStreamChunkLike;
                await new Promise((resolve) => {
                  if (options?.signal?.aborted) return resolve(undefined);
                  options?.signal?.addEventListener('abort', resolve, { once: true });
                });
                throw new DOMException('Aborted', 'AbortError');
              })(),
          },
        },
        models: { list: async () => ({}) },
      }),
    });
    const controller = new AbortController();
    const iterator = adapter.streamChat(baseRequest, FIXTURE_KEY, controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value).toEqual({ type: 'delta', text: 'a' });
    controller.abort();
    const rest = await collect({ [Symbol.asyncIterator]: () => iterator } as AsyncIterable<UnifiedStreamChunk>);
    expect(rest).toEqual([]);
  });

  it('validateKey : models.list OK → valid + capabilities ; erreur → invalid ; clé vide → invalid sans appel', async () => {
    const okAdapter = new OpenAIProviderAdapter({ createClient: () => fakeClient([]) });
    await expect(okAdapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: okAdapter.capabilities });

    const koAdapter = new OpenAIProviderAdapter({
      createClient: () => ({
        chat: { completions: { create: async () => (async function* () {})() } },
        models: {
          list: async () => {
            throw new APIError(401, { error: { message: 'bad key' } }, 'Unauthorized', new Headers());
          },
        },
      }),
    });
    await expect(koAdapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(koAdapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});

describe('OpenAIProviderAdapter — US-J9-03 (round-trip + multimodal)', () => {
  it('golden round-trip : un message assistant avec toolCalls conserve son texte (content string, pas null)', async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const adapter = new OpenAIProviderAdapter({
      createClient: () => fakeClient([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }], capture),
    });

    const req: UnifiedChatRequest = {
      ...baseRequest,
      messages: [
        { role: 'user', content: 'Météo à Paris ?' },
        {
          role: 'assistant',
          content: 'Je consulte la météo.',
          toolCalls: [{ id: 'call_00', name: 'get_weather', arguments: { city: 'Paris' } }],
        },
        { role: 'tool', content: '{"temp":21}', toolCallId: 'call_00', name: 'get_weather' },
      ],
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(capture.body?.messages).toEqual([
      { role: 'user', content: 'Météo à Paris ?' },
      {
        role: 'assistant',
        content: 'Je consulte la météo.',
        tool_calls: [{ id: 'call_00', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Paris"}' } }],
      },
      { role: 'tool', tool_call_id: 'call_00', content: '{"temp":21}' },
    ]);
  });

  it('golden multimodal : contentParts image/pdf mappés en parts OpenAI (texte en tête)', async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const adapter = new OpenAIProviderAdapter({
      createClient: () => fakeClient([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }], capture),
    });

    const req: UnifiedChatRequest = {
      ...baseRequest,
      messages: [
        {
          role: 'user',
          content: 'Analyse',
          contentParts: [
            { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aW1hZ2U=' } },
            {
              type: 'pdf',
              source: { type: 'url', mediaType: 'application/pdf', url: 'https://example.test/doc.pdf' },
              metadata: { filename: 'rapport.pdf' },
            },
          ],
        },
      ],
    };

    await collect(adapter.streamChat(req, FIXTURE_KEY, new AbortController().signal));

    expect(capture.body?.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Analyse' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,aW1hZ2U=' } },
          { type: 'file', file: { filename: 'rapport.pdf', file_data: 'https://example.test/doc.pdf' } },
        ],
      },
    ]);
  });
});

describe('OpenAIProviderAdapter — US-J9-05 (vague 1 : reasoning natif gpt-5.x + mode natif vs repli émulé distinct)', () => {
  const baseReq: UnifiedChatRequest = {
    provider: OPENAI_PROVIDER_ID,
    model: 'gpt-5',
    stream: true,
    messages: [{ role: 'user', content: 'Salut' }],
  };

  function capturingAdapter(capture: { body?: Record<string, unknown> }) {
    return new OpenAIProviderAdapter({ createClient: () => fakeClient(GOLDEN_SDK_CHUNKS, capture) });
  }

  async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
    const chunks: UnifiedStreamChunk[] = [];
    for await (const chunk of gen) chunks.push(chunk);
    return chunks;
  }

  it('reasoning natif : outputConfig.reasoningEffort (hors "none") → body.reasoning_effort', async () => {
    const capture: { body?: Record<string, unknown> } = {};
    const adapter = capturingAdapter(capture);
    await collect(
      adapter.streamChat({ ...baseReq, outputConfig: { reasoningEffort: 'high' } }, FIXTURE_KEY, new AbortController().signal),
    );
    expect(capture.body?.reasoning_effort).toBe('high');
  });

  it('reasoningEffort "none" ou absent → aucun champ reasoning_effort (défaut inchangé)', async () => {
    const captureNone: { body?: Record<string, unknown> } = {};
    await collect(
      capturingAdapter(captureNone).streamChat(
        { ...baseReq, outputConfig: { reasoningEffort: 'none', temperature: 0.5 } },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );
    expect(captureNone.body?.reasoning_effort).toBeUndefined();
    // 'none' = pas de raisonnement : temperature conservée (cohérent avec checkCompatibility).
    expect(captureNone.body?.temperature).toBe(0.5);

    const captureAbsent: { body?: Record<string, unknown> } = {};
    await collect(capturingAdapter(captureAbsent).streamChat(baseReq, FIXTURE_KEY, new AbortController().signal));
    expect(captureAbsent.body?.reasoning_effort).toBeUndefined();
  });

  it('capabilities : OpenAI déclare le tool calling natif mais PAS web_search/web_fetch (repli émulé distinct, jamais présenté comme équivalent)', async () => {
    const openaiAdapter = new OpenAIProviderAdapter();
    expect(openaiAdapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'vision']));
    expect(openaiAdapter.capabilities).not.toContain('web_search');
    expect(openaiAdapter.capabilities).not.toContain('web_fetch');

    const anthropicAdapter = new AnthropicProviderAdapter();
    expect(anthropicAdapter.capabilities).toEqual(
      expect.arrayContaining(['chat', 'stream', 'tools', 'vision', 'web_search', 'web_fetch', 'json_schema']),
    );
  });
});
