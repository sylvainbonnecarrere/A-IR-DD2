/**
 * Tests de l'adapter Amazon Bedrock (US-J9-20) : SigV4 natif (vecteur officiel
 * de la doc AWS), parsing de la credential vault (JSON), mapping Converse
 * (golden body + golden stream EventStream binaire), enregistrement 11e
 * provider, endpoint /models signé, validateKey. Aucun appel réseau réel :
 * `fetch` mocké. Aucun secret réel : credentials factices.
 */
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import { createHash } from 'node:crypto';

import {
  BEDROCK_PROVIDER_ID,
  bedrockBuildBody,
  bedrockParseEvent,
  createBedrockProviderAdapter,
  type BedrockStreamState,
} from '../adapters/bedrock.adapter';
import { crc32, parseBedrockCredential, signRequest } from '../adapters/sigv4';
import { LlmProxyError, LLMProxyErrorCode } from '../../../domain/llm/llmProxyErrors';
import { LLMProviderRegistryImpl, llmProviderRegistry } from '../llmProviderRegistry';
import { PROVIDER_MODELS_ENDPOINTS } from '../modelCatalog.providerEndpoints';
import { UnifiedChatRequestSchema, type UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import type { UnifiedStreamChunk } from '../../../domain/llm/unifiedStream.types';
import { resolveModelDescriptor } from '../../../domain/llm/modelRegistry.curated';

// Credential factice (format AWS access key id) — JAMAIS une vraie clé.
const FIXTURE_CREDENTIAL = JSON.stringify({
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  region: 'us-east-1',
});

const FIXTURE_CREDENTIAL_EU = JSON.stringify({
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  sessionToken: 'session-token-fixture',
  region: 'eu-west-1',
});

async function collect(gen: AsyncIterable<UnifiedStreamChunk>): Promise<UnifiedStreamChunk[]> {
  const chunks: UnifiedStreamChunk[] = [];
  for await (const chunk of gen) chunks.push(chunk);
  return chunks;
}

/** Encode un payload JSON en frame binaire Amazon EventStream (headers vides). */
function eventStreamFrame(payload: Record<string, unknown>): Buffer {
  const payloadBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const totalLen = 16 + payloadBuf.length;
  const frame = Buffer.alloc(totalLen);
  frame.writeUInt32BE(totalLen, 0);
  frame.writeUInt32BE(0, 4); // headersLen = 0
  frame.writeUInt32BE(crc32(frame.subarray(0, 8)), 8); // prelude CRC
  payloadBuf.copy(frame, 12);
  frame.writeUInt32BE(crc32(frame.subarray(0, totalLen - 4)), totalLen - 4); // message CRC
  return frame;
}

function eventStreamResponse(events: Record<string, unknown>[]): Response {
  const body = Buffer.concat(events.map(eventStreamFrame));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(body));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'application/vnd.amazon.eventstream' } });
}

const CONVERSE_EVENTS: Record<string, unknown>[] = [
  { messageStart: { role: 'assistant' } },
  { contentBlockDelta: { contentBlockIndex: 0, delta: { reasoningContent: { text: 'Réflexion…' } } } },
  { contentBlockDelta: { contentBlockIndex: 0, delta: { text: 'Bonjour' } } },
  { contentBlockDelta: { contentBlockIndex: 0, delta: { text: ' !' } } },
  { contentBlockStart: { contentBlockIndex: 1, start: { toolUse: { toolUseId: 'tooluse-1', name: 'get_weather' } } } },
  { contentBlockDelta: { contentBlockIndex: 1, delta: { toolUse: { input: '{"city":"Par' } } } },
  { contentBlockDelta: { contentBlockIndex: 1, delta: { toolUse: { input: 'is"}' } } } },
  { contentBlockStop: { contentBlockIndex: 1 } },
  { contentBlockStop: { contentBlockIndex: 0 } },
  { messageStop: { stopReason: 'tool_use' } },
  { metadata: { usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 }, metrics: { latencyMs: 42 } } },
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'thinking', text: 'Réflexion…' },
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' !' },
  { type: 'tool_call_start', id: 'tooluse-1', name: 'get_weather' },
  { type: 'tool_call_delta', id: 'tooluse-1', argumentsDelta: '{"city":"Par' },
  { type: 'tool_call_delta', id: 'tooluse-1', argumentsDelta: 'is"}' },
  { type: 'tool_call_end', id: 'tooluse-1', arguments: { city: 'Paris' } },
  { type: 'usage', provider: BEDROCK_PROVIDER_ID, model: 'global.amazon.ergo-1.0', tokensIn: 11, tokensOut: 7 },
  { type: 'done', finishReason: 'tool_calls' },
];

const baseRequest = (overrides: Partial<UnifiedChatRequest> = {}): UnifiedChatRequest =>
  UnifiedChatRequestSchema.parse({
    provider: 'Amazon Bedrock',
    model: 'global.amazon.ergo-1.0',
    stream: true,
    messages: [{ role: 'user', content: 'Salut' }],
    ...overrides,
  });

describe('SigV4 natif (sigv4.ts) — US-J9-20', () => {
  it('vecteur officiel AWS (doc "Signature Version 4" : IAM ListUsers 2015-08-30)', () => {
    const signed = signRequest({
      method: 'GET',
      url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: '',
      service: 'iam',
      region: 'us-east-1',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' },
      now: new Date('2015-08-30T12:36:00Z'),
      includeContentSha256Header: false, // le vecteur doc AWS IAM ne signe pas ce header
    });
    expect(signed.headers['x-amz-date']).toBe('20150830T123600Z');
    expect(signed.headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7',
    );
  });

  it('parseBedrockCredential : JSON valide -> champs + région par défaut, sessionToken optionnel', () => {
    const cred = parseBedrockCredential(FIXTURE_CREDENTIAL);
    expect(cred).toEqual({
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
    });
    const credEu = parseBedrockCredential(FIXTURE_CREDENTIAL_EU);
    expect(credEu.region).toBe('eu-west-1');
    expect(credEu.sessionToken).toBe('session-token-fixture');
    // région absente -> défaut us-east-1
    const noRegion = parseBedrockCredential(
      JSON.stringify({ accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }),
    );
    expect(noRegion.region).toBe('us-east-1');
  });

  it('parseBedrockCredential : valeurs mal formées -> PROVIDER_KEY_INVALID (jamais de secret dans le message)', () => {
    for (const bad of [
      '',
      'not-json',
      '{"accessKeyId":"AKIAIOSFODNN7EXAMPLE"}',
      '{"accessKeyId":"short","secretAccessKey":"wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"}',
      '{"accessKeyId":"AKIAIOSFODNN7EXAMPLE","secretAccessKey":"wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY","region":"nulle-part"}',
      '…abcd',
      '••••abcd',
    ]) {
      let thrown: unknown = null;
      try {
        parseBedrockCredential(bad);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(LlmProxyError);
      expect((thrown as LlmProxyError).code).toBe(LLMProxyErrorCode.PROVIDER_KEY_INVALID);
      expect((thrown as Error).message).not.toContain('wJalrXUtnFEMI');
    }
  });
});

describe('BedrockProviderAdapter (US-J9-20) — enregistrement 11e provider', () => {
  it('11 providers enregistrés, alias Amazon Bedrock/amazon/aws, endpoint /models signé SigV4', () => {
    const registry = new LLMProviderRegistryImpl();
    expect(registry.list()).toHaveLength(11);
    expect(registry.list()).toEqual(expect.arrayContaining(['bedrock']));
    expect(llmProviderRegistry.get('Amazon Bedrock')?.provider).toBe('bedrock');
    expect(llmProviderRegistry.get('amazon')?.provider).toBe('bedrock');
    expect(llmProviderRegistry.get('aws')?.provider).toBe('bedrock');
    expect(llmProviderRegistry.get('bedrock')?.capabilities).toEqual(
      expect.arrayContaining(['chat', 'stream', 'tools', 'vision', 'reasoning']),
    );

    const endpoint = PROVIDER_MODELS_ENDPOINTS['bedrock'];
    expect(endpoint).toBeDefined();
    const req = endpoint.buildRequest(FIXTURE_CREDENTIAL_EU);
    expect(req.url).toBe('https://bedrock.eu-west-1.amazonaws.com/foundation-models?byOutputModality=TEXT');
    expect(req.headers.authorization).toContain('Credential=AKIAIOSFODNN7EXAMPLE/');
    expect(req.headers.authorization).toContain('/eu-west-1/bedrock/aws4_request');
    expect(req.headers['x-amz-security-token']).toBe('session-token-fixture');
    expect(
      endpoint.extractModelIds({
        modelSummaries: [{ modelId: 'amazon.nova-pro-v1:0' }, { modelId: 'global.amazon.ergo-1.0' }, { modelId: 'amazon.nova-pro-v1:0' }],
      }),
    ).toEqual(['amazon.nova-pro-v1:0', 'global.amazon.ergo-1.0']);
  });

  it('bedrockBuildBody golden : system + messages + inferenceConfig + toolConfig + reasoningConfig', () => {
    const req = baseRequest({
      systemPrompt: 'Tu es Archi.',
      outputConfig: { temperature: 0.9, maxTokens: 2_048, stopSequences: ['STOP'], reasoningEffort: 'high', thinkingBudgetTokens: 4_096 },
      tools: [{ name: 'get_weather', description: 'Météo', inputSchema: { type: 'object', properties: { city: { type: 'string' } } } }],
      messages: [
        { role: 'user', content: 'Météo ?' },
        { role: 'assistant', content: 'Je consulte.', toolCalls: [{ id: 'tooluse-1', name: 'get_weather', arguments: { city: 'Paris' } }] },
        { role: 'tool', toolCallId: 'tooluse-1', content: '{"temp":18}' },
      ],
    });
    const body = bedrockBuildBody(req);
    expect(body.modelId).toBe('global.amazon.ergo-1.0');
    expect(body.system).toEqual([{ text: 'Tu es Archi.' }]);
    expect(body.inferenceConfig).toEqual({ maxTokens: 2_048, temperature: 0.9, stopSequences: ['STOP'] });
    expect(body.toolConfig).toEqual({
      tools: [
        {
          toolSpec: {
            name: 'get_weather',
            description: 'Météo',
            inputSchema: { json: { type: 'object', properties: { city: { type: 'string' } } } },
          },
        },
      ],
      toolChoice: { auto: {} },
    });
    expect(body.additionalModelRequestFields).toEqual({ reasoningConfig: { type: 'enabled', budgetTokens: 4_096 } });
    const messages = body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(messages[0]).toEqual({ role: 'user', content: [{ text: 'Météo ?' }] });
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].content).toEqual([
      { text: 'Je consulte.' },
      { toolUse: { toolUseId: 'tooluse-1', name: 'get_weather', input: { city: 'Paris' } } },
    ]);
    expect(messages[2]).toEqual({
      role: 'user',
      content: [{ toolResult: { toolUseId: 'tooluse-1', content: [{ text: '{"temp":18}' }] } }],
    });
  });

  it('bedrockBuildBody : reasoningEffort none -> aucun reasoningConfig ; format json -> wrap dans le system', () => {
    const noneReq = baseRequest({ outputConfig: { reasoningEffort: 'none' } });
    expect(bedrockBuildBody(noneReq).additionalModelRequestFields).toBeUndefined();
    const jsonReq = baseRequest({ systemPrompt: 'Sys.', outputConfig: { format: 'json' } });
    const body = bedrockBuildBody(jsonReq);
    expect((body.system as Array<{ text: string }>)[0].text).toContain('Sys.');
    expect((body.system as Array<{ text: string }>)[0].text).toContain('json');
  });

  it('bedrockParseEvent : stopReason max_tokens -> length ; exception amont -> UpstreamHttpError', () => {
    const state: BedrockStreamState = { toolUses: new Map() };
    const emitted: UnifiedStreamChunk[] = [];
    bedrockParseEvent({ messageStop: { stopReason: 'max_tokens' } }, state, (c) => emitted.push(c), 'm');
    expect(state.finishReason).toBe('length');
    expect(() => bedrockParseEvent({ throttlingException: { message: 'Rate exceeded' } }, state, () => undefined, 'm')).toThrow(
      /Rate exceeded/,
    );
  });

  it('normalizeRequest délégué au descripteur Ergo (curated) : temperature retirée si reasoningEffort réglé', () => {
    const adapter = createBedrockProviderAdapter();
    const descriptor = resolveModelDescriptor('bedrock', 'global.amazon.ergo-1.0');
    expect(descriptor.provenance).toBe('curated');
    expect(descriptor.capabilities.reasoning).toBe(true);
    expect(descriptor.capabilities.vision).toBe(false);
    const req = baseRequest({ outputConfig: { temperature: 0.8, reasoningEffort: 'high' } });
    const { request, adjustments } = adapter.normalizeRequest(req, descriptor);
    expect(adjustments.map((a) => a.field)).toContain('outputConfig.temperature');
    expect(request.outputConfig?.temperature).toBeUndefined();
    expect(request.outputConfig?.reasoningEffort).toBe('high');
  });
});

describe('BedrockProviderAdapter — streamChat (fetch mocké, aucun réseau réel)', () => {
  let fetchMock: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => eventStreamResponse(CONVERSE_EVENTS));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('golden : événements ConverseStream binaires -> chunks unifiés attendus, POST signé SigV4 sur bedrock-runtime', async () => {
    const adapter = createBedrockProviderAdapter();
    const chunks = await collect(adapter.streamChat(baseRequest(), FIXTURE_CREDENTIAL, new AbortController().signal));
    expect(chunks).toEqual(GOLDEN_EXPECTED_CHUNKS);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://bedrock-runtime.us-east-1.amazonaws.com/model/global.amazon.ergo-1.0/converse-stream');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toContain('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/');
    expect(headers.get('authorization')).toContain('/us-east-1/bedrock-runtime/aws4_request');
    expect(headers.get('x-amz-date')).toMatch(/^\d{8}T\d{6}Z$/);
    const bodySent = JSON.parse(String(init.body));
    expect(bodySent.modelId).toBe('global.amazon.ergo-1.0');
    expect(headers.get('x-amz-content-sha256')).toBe(createHash('sha256').update(String(init.body)).digest('hex'));
  });

  it('région de la credential pilote le host (eu-west-1) et le scope SigV4', async () => {
    const adapter = createBedrockProviderAdapter();
    await collect(adapter.streamChat(baseRequest(), FIXTURE_CREDENTIAL_EU, new AbortController().signal));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://bedrock-runtime.eu-west-1.amazonaws.com/model/global.amazon.ergo-1.0/converse-stream');
    expect(new Headers(init.headers).get('authorization')).toContain('/eu-west-1/bedrock-runtime/aws4_request');
    expect(new Headers(init.headers).get('x-amz-security-token')).toBe('session-token-fixture');
  });

  it('credential mal formée -> PROVIDER_KEY_INVALID avant tout appel réseau', async () => {
    const adapter = createBedrockProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest(), 'not-json', new AbortController().signal))).rejects.toMatchObject({
      code: LLMProxyErrorCode.PROVIDER_KEY_INVALID,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('erreur amont 403 -> UpstreamHttpError(403) (jamais de credential dans le message)', async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'Access denied' }), { status: 403 }));
    const adapter = createBedrockProviderAdapter();
    await expect(collect(adapter.streamChat(baseRequest(), FIXTURE_CREDENTIAL, new AbortController().signal))).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Access denied'),
    });
  });
});

describe('BedrockProviderAdapter — validateKey (fetch mocké)', () => {
  let fetchMock: ReturnType<typeof jest.spyOn>;

  afterEach(() => {
    fetchMock?.mockRestore();
  });

  it('ListFoundationModels signé 200 -> valid:true + capabilities ; URL plan de contrôle bedrock.<region>', async () => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ modelSummaries: [] }), { status: 200 }));
    const adapter = createBedrockProviderAdapter();
    const result = await adapter.validateKey(FIXTURE_CREDENTIAL_EU);
    expect(result.valid).toBe(true);
    expect(result.capabilities).toEqual(expect.arrayContaining(['chat', 'stream', 'tools']));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://bedrock.eu-west-1.amazonaws.com/foundation-models?byOutputModality=TEXT');
    expect(init.method ?? 'GET').toBe('GET');
    expect(new Headers(init.headers).get('authorization')).toContain('/eu-west-1/bedrock/aws4_request');
  });

  it('403 / erreur réseau / credential invalide -> valid:false (aucun appel réseau si credential invalide)', async () => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 403 }));
    const adapter = createBedrockProviderAdapter();
    expect(await adapter.validateKey(FIXTURE_CREDENTIAL)).toEqual({ valid: false });
    fetchMock.mockRejectedValue(new Error('network down'));
    expect(await adapter.validateKey(FIXTURE_CREDENTIAL)).toEqual({ valid: false });
    const callsBefore = fetchMock.mock.calls.length;
    expect(await adapter.validateKey('not-json')).toEqual({ valid: false });
    expect(await adapter.validateKey('')).toEqual({ valid: false });
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });
});
