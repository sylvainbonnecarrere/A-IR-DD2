/**
 * Tests de l'adapter Grok / xAI (J8-SEC / US-SEC-04) : lift & shift fidèle de
 * `services/grokService.ts` via `OpenAICompatibleAdapter` — golden fixtures
 * (mêmes lignes SSE amont → chunks `UnifiedStreamChunk` attendus, même payload),
 * erreurs amont, abort, validateKey. Aucun secret réel : clés factices.
 */
import { createGrokProviderAdapter, GROK_PROVIDER_ID } from '../adapters/grok.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `xai-${'d'.repeat(24)}`;

const GOLDEN_SSE_LINES = [
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"role":"assistant","content":"Salut"},"finish_reason":null}]}',
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{"content":" !"},"finish_reason":null}]}',
  'data: {"id":"chatcmpl-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
  'data: {"id":"chatcmpl-1","choices":[],"usage":{"prompt_tokens":9,"completion_tokens":3}}',
  'data: [DONE]',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Salut' },
  { type: 'delta', text: ' !' },
  { type: 'usage', provider: GROK_PROVIDER_ID, model: 'grok-x', tokensIn: 9, tokensOut: 3 },
  { type: 'done', finishReason: 'stop' },
];

function sseStreamResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(`${line}\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

const baseRequest: UnifiedChatRequest = {
  provider: GROK_PROVIDER_ID,
  model: 'grok-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('GrokProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = createGrokProviderAdapter();
    expect(adapter.provider).toBe('grok');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'vision']));
    expect(llmProviderRegistry.get('grok')?.provider).toBe('grok');
    expect(llmProviderRegistry.get('xAI')?.provider).toBe('grok');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['anthropic', 'openai', 'gemini', 'mistral', 'grok']));
  });

  it('golden : mêmes lignes SSE amont → chunks UnifiedStreamChunk attendus', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createGrokProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint x.ai + Bearer + body standard (tools, response_format json, wrap format)', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}', 'data: [DONE]', '']),
    );
    const adapter = createGrokProviderAdapter();

    await collect(
      adapter.streamChat(
        {
          ...baseRequest,
          systemPrompt: 'Sys',
          messages: [
            { role: 'user', content: 'Salut' },
            { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'calc', arguments: { a: 1 } }] },
            { role: 'tool', content: '2', toolCallId: 'c1', name: 'calc' },
          ],
          tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }],
          outputConfig: { format: 'xml' },
        },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.x.ai/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FIXTURE_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'grok-x',
      stream: true,
      tool_choice: 'auto',
      tools: [{ type: 'function', function: { name: 'calc', description: 'calcule', parameters: { type: 'object' } } }],
    });
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0].content).toContain('IMPORTANT: You MUST format your entire response as valid xml.');
    expect(body.messages[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '2' });
  });

  it('erreur amont 401 → UpstreamHttpError(401) (corps error.message ou message)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }));
    const adapter = createGrokProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('xAI Grok API error: 401 - bad key'),
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans appel réseau', async () => {
    const adapter = createGrokProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validateKey : GET /v1/models Bearer ; 200 → valid + capabilities, 401 → invalid', async () => {
    const adapter = createGrokProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.x.ai/v1/models');
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});
