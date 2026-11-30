/**
 * Tests de l'adapter Qwen / DashScope (J8-SEC / US-SEC-04) : lift & shift fidèle
 * de `services/qwenService.ts` — golden fixtures (mêmes lignes SSE DashScope amont
 * → chunks `UnifiedStreamChunk` attendus, même payload enveloppe input/parameters),
 * quirks (data: sans espace, pas de [DONE], header X-DashScope-SSE), erreurs,
 * abort, validateKey. Aucun secret réel : clés factices.
 */
import { createQwenProviderAdapter, QWEN_PROVIDER_ID } from '../adapters/qwen.adapter';
import { LlmProxyError } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-${'e'.repeat(24)}`;

// DashScope : lignes `data:{...}` (sans espace), pas de data: [DONE]
const GOLDEN_SSE_LINES = [
  'data:{"request_id":"r1","output":{"choices":[{"message":{"role":"assistant","content":"Bonjour"},"finish_reason":"null"}]}}',
  'data:{"request_id":"r1","output":{"choices":[{"message":{"content":" le monde"},"finish_reason":"null"}]}}',
  'data:{"request_id":"r1","output":{"choices":[{"message":{"role":"assistant","tool_calls":[{"id":"call_1","type":"function","function":{"name":"calc","arguments":"{\\"a\\":2}"}}]},"finish_reason":"tool_calls"}]},"usage":{"input_tokens":14,"output_tokens":5}}',
  '',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' le monde' },
  { type: 'tool_call_start', id: 'call_1', name: 'calc' },
  { type: 'tool_call_delta', id: 'call_1', argumentsDelta: '{"a":2}' },
  { type: 'tool_call_end', id: 'call_1', arguments: { a: 2 } },
  { type: 'usage', provider: QWEN_PROVIDER_ID, model: 'qwen-x', tokensIn: 14, tokensOut: 5 },
  { type: 'done', finishReason: 'tool_calls' },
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
  provider: QWEN_PROVIDER_ID,
  model: 'qwen-x',
  stream: true,
  messages: [{ role: 'user', content: 'Salut' }],
};

describe('QwenProviderAdapter (US-SEC-04)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('déclare le provider et ses capabilities, et est enregistré dans le registre', () => {
    const adapter = createQwenProviderAdapter();
    expect(adapter.provider).toBe('qwen');
    expect(adapter.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools', 'vision']));
    expect(llmProviderRegistry.get('qwen')?.provider).toBe('qwen');
    expect(llmProviderRegistry.get('Qwen')?.provider).toBe('qwen');
    expect(new LLMProviderRegistryImpl().list()).toEqual(expect.arrayContaining(['grok', 'qwen']));
  });

  it('golden : mêmes lignes SSE DashScope amont → chunks UnifiedStreamChunk attendus (fin sans [DONE])', async () => {
    fetchMock.mockResolvedValue(sseStreamResponse(GOLDEN_SSE_LINES));
    const adapter = createQwenProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);
  });

  it('golden payload : endpoint natif DashScope + header X-DashScope-SSE + body enveloppe input/parameters ; wrap system pour tout format (json compris)', async () => {
    fetchMock.mockResolvedValue(
      sseStreamResponse(['data:{"output":{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}}', '']),
    );
    const adapter = createQwenProviderAdapter();

    await collect(
      adapter.streamChat(
        {
          ...baseRequest,
          systemPrompt: 'Sys',
          messages: [
            { role: 'user', content: 'Salut' },
            { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'calc', arguments: { a: 1 } }] },
            { role: 'tool', content: '2', toolCallId: 'c1' },
          ],
          tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }],
          outputConfig: { format: 'json' },
        },
        FIXTURE_KEY,
        new AbortController().signal,
      ),
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${FIXTURE_KEY}`);
    expect(headers['X-DashScope-SSE']).toBe('enable');

    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      model: 'qwen-x',
      input: {
        messages: [
          {
            role: 'system',
            content:
              'Sys\n\nIMPORTANT: You MUST format your entire response as valid json. Ensure the output is a single, valid code block without any extraneous text, explanations, or code fences.',
          },
          { role: 'user', content: 'Salut' },
          {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calc', arguments: '{"a":1}' } }],
          },
          { role: 'tool', tool_call_id: 'c1', content: '2' },
        ],
      },
      parameters: {
        stream: true,
        result_format: 'message',
        tools: [{ type: 'function', function: { name: 'calc', description: 'calcule', parameters: { type: 'object' } } }],
        tool_choice: 'auto',
      },
    });
  });

  it('erreur amont 401 → UpstreamHttpError(401) (corps message ou code)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: 'InvalidApiKey', message: 'Invalid API key' }), { status: 401 }));
    const adapter = createQwenProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, FIXTURE_KEY, new AbortController().signal))).rejects.toMatchObject({
      name: 'UpstreamHttpError',
      status: 401,
      message: expect.stringContaining('Qwen API error: 401'),
    });
  });

  it('clé vide → LlmProxyError PROVIDER_KEY_INVALID sans appel réseau', async () => {
    const adapter = createQwenProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest, '', new AbortController().signal))).rejects.toBeInstanceOf(LlmProxyError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('validateKey : GET /api/v1/models Bearer ; 200 → valid + capabilities, 401 → invalid', async () => {
    const adapter = createQwenProviderAdapter();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: true, capabilities: adapter.capabilities });
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://dashscope.aliyuncs.com/api/v1/models');
    fetchMock.mockResolvedValue(new Response('nope', { status: 401 }));
    await expect(adapter.validateKey(FIXTURE_KEY)).resolves.toEqual({ valid: false });
    await expect(adapter.validateKey('')).resolves.toEqual({ valid: false });
  });
});
