/**
 * Tests unitaires US-SEC-05 (J8-SEC) — services/llmProxyClient.ts
 * Contrat testé : SSE (fetch + ReadableStream, frames event:/data:), abort via
 * AbortController (reader.cancel()), gestion 401 (refresh puis erreur claire),
 * mapping erreurs {code, retryable}, fallback stream:false, credentials write-only,
 * mapping front → contrat unifié, ProxyLLMAdapter (ILLMAdapter).
 */
import { TextDecoder, TextEncoder } from 'util';
import { ReadableStream } from 'stream/web';

import {
  buildProxyRequest,
  chatMessageToUnified,
  completeChat,
  createProxyAdapter,
  deleteCredential,
  getCredentialStatuses,
  getUsageSummary,
  outputConfigToUnified,
  parseSseFrame,
  saveCredential,
  streamChat,
  testCredential,
  toProxyProviderId,
} from '../../services/llmProxyClient';
import { LLMProvider } from '../../types';

jest.mock('../../utils/authSessionService', () => ({
  readStoredAuthDataForSession: jest.fn(() => ({ accessToken: 'test-access-token', refreshToken: 'test-refresh-token' })),
  refreshStoredSessionAccessToken: jest.fn(async () => {
    (
      jest.requireMock('../../utils/authSessionService') as { readStoredAuthDataForSession: jest.Mock }
    ).readStoredAuthDataForSession.mockReturnValue({
      accessToken: 'refreshed-access-token',
      refreshToken: 'test-refresh-token',
    });
    return 'refreshed-access-token';
  }),
}));

const authSessionMock = jest.requireMock('../../utils/authSessionService') as {
  readStoredAuthDataForSession: jest.Mock;
  refreshStoredSessionAccessToken: jest.Mock;
};

const encoder = new TextEncoder();

function sseBody(frames: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => body,
  } as unknown as Response;
}

function sseResponse(frames: string[]): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'Content-Type': 'text/event-stream; charset=utf-8' }),
    body: sseBody(frames),
  } as unknown as Response;
}

const baseRequest = {
  provider: 'Anthropic',
  model: 'claude-sonnet-4-5',
  messages: [{ role: 'user' as const, content: 'Bonjour' }],
};

beforeEach(() => {
  jest.restoreAllMocks();
  authSessionMock.readStoredAuthDataForSession.mockReturnValue({ accessToken: 'test-access-token', refreshToken: 'test-refresh-token' });
  authSessionMock.refreshStoredSessionAccessToken.mockClear();
});

describe('llmProxyClient — contrat requête (zero-secret)', () => {
  it("normalise le provider en id logique et n'envoie jamais de clé dans le body", async () => {
    const fetchMock = jest.fn(async () => sseResponse(['event: done\ndata: {"type":"done","finishReason":"stop"}\n\n']));
    global.fetch = fetchMock as unknown as typeof fetch;

    const handle = await streamChat({ ...baseRequest, stream: true }, { fetchImpl: fetchMock as unknown as typeof fetch });
    for await (const _chunk of handle.stream) {
      // exhaust
    }

    expect(toProxyProviderId('Kimi K2')).toBe('kimi k2');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:3001/api/llm/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-access-token');
    const body = JSON.parse(String(init.body));
    expect(body.provider).toBe('anthropic');
    expect(body.stream).toBe(true);
    expect(body).not.toHaveProperty('apiKey');
    expect(JSON.stringify(body)).not.toMatch(/api[_-]?key/i);
  });

  it('parse le flux SSE frame par frame (delta, tool_call, usage, done)', async () => {
    const frames = [
      'event: delta\ndata: {"type":"delta","text":"Bon"}\n\n',
      'event: delta\ndata: {"type":"delta","text":"jour"}\n\n',
      'event: thinking\ndata: {"type":"thinking","text":"réflexion"}\n\n',
      'event: tool_call_start\ndata: {"type":"tool_call_start","id":"tc1","name":"search"}\n\n',
      'event: tool_call_end\ndata: {"type":"tool_call_end","id":"tc1","arguments":{"q":"a"}}\n\n',
      'event: usage\ndata: {"type":"usage","provider":"anthropic","model":"claude","tokensIn":10,"tokensOut":5}\n\n',
      'event: done\ndata: {"type":"done","finishReason":"tool_calls"}\n\n',
    ];
    const fetchMock = jest.fn(async () => sseResponse(frames));

    const handle = await streamChat(baseRequest, { fetchImpl: fetchMock as unknown as typeof fetch });
    const chunks = [];
    for await (const chunk of handle.stream) chunks.push(chunk);

    expect(chunks.map((c) => c.type)).toEqual(['delta', 'delta', 'thinking', 'tool_call_start', 'tool_call_end', 'usage', 'done']);
    expect(chunks[0]).toEqual({ type: 'delta', text: 'Bon' });
    expect(chunks[4]).toEqual({ type: 'tool_call_end', id: 'tc1', arguments: { q: 'a' } });
  });

  it('termine proprement sur fin de stream sans chunk done (Qwen : pas de [DONE])', async () => {
    const frames = ['event: delta\ndata: {"type":"delta","text":"ok"}\n\ndata: [DONE]\n\n'];
    const fetchMock = jest.fn(async () => sseResponse(frames));

    const handle = await streamChat(baseRequest, { fetchImpl: fetchMock as unknown as typeof fetch });
    const chunks = [];
    for await (const chunk of handle.stream) chunks.push(chunk);

    expect(chunks).toEqual([{ type: 'delta', text: 'ok' }]);
  });

  it('mappe une erreur HTTP en LlmProxyClientError {code, retryable}', async () => {
    const fetchMock = jest.fn(async () => jsonResponse(429, { code: 'RATE_LIMITED', message: 'Trop de requêtes', retryable: true }));

    await expect(streamChat(baseRequest, { fetchImpl: fetchMock as unknown as typeof fetch })).rejects.toMatchObject({
      name: 'LlmProxyClientError',
      code: 'RATE_LIMITED',
      retryable: true,
      httpStatus: 429,
    });
  });

  it('401 → un refresh de token puis reprise ; 401 persistante → UNAUTHENTICATED clair (pas de retry infini)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { code: 'UNAUTHENTICATED', message: 'token expiré' }))
      .mockResolvedValueOnce(sseResponse(['event: done\ndata: {"type":"done","finishReason":"stop"}\n\n']));

    const handle = await streamChat(baseRequest, { fetchImpl: fetchMock as unknown as typeof fetch });
    for await (const _chunk of handle.stream) {
      // exhaust
    }
    expect(authSessionMock.refreshStoredSessionAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].headers).toMatchObject({
      Authorization: 'Bearer refreshed-access-token',
    });

    // 401 persistante (refresh impossible) → erreur claire, pas de boucle
    authSessionMock.readStoredAuthDataForSession.mockReturnValue(null);
    authSessionMock.refreshStoredSessionAccessToken.mockRejectedValueOnce(new Error('pas de refresh token'));
    const fetchMock2 = jest.fn(async () => jsonResponse(401, { code: 'UNAUTHENTICATED', message: 'token expiré' }));
    await expect(streamChat(baseRequest, { fetchImpl: fetchMock2 as unknown as typeof fetch })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      retryable: false,
    });
    expect(fetchMock2).toHaveBeenCalledTimes(1);
  });

  it('abort() mid-stream → reader.cancel() + arrêt propre du flux (STREAM_ABORTED géré)', async () => {
    let pullCount = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pullCount += 1;
        if (pullCount < 5) {
          controller.enqueue(encoder.encode(`event: delta\ndata: {"type":"delta","text":"chunk${pullCount}"}\n\n`));
        }
        // sinon on laisse ouvert : l'abort doit fermer via reader.cancel()
      },
    });
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200, headers: new Headers(), body }) as unknown as Response);

    const handle = await streamChat(baseRequest, { fetchImpl: fetchMock as unknown as typeof fetch });
    const seen: string[] = [];
    const iterator = handle.stream[Symbol.asyncIterator]();
    for (let i = 0; i < 2; i += 1) {
      const { value } = await iterator.next();
      seen.push((value as { text: string }).text);
    }
    handle.abort();
    const rest = await iterator.next();
    expect(rest.done).toBe(true);
    expect(seen).toEqual(['chunk1', 'chunk2']);
  });

  it('fallback stream:false → completeChat retourne la réponse agrégée JSON', async () => {
    const fetchMock = jest.fn(async () =>
      jsonResponse(200, {
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        finishReason: 'stop',
        text: 'Réponse complète',
        toolCalls: [],
        usage: { provider: 'anthropic', model: 'claude-sonnet-4-5', tokensIn: 12, tokensOut: 7 },
      }),
    );

    const response = await completeChat({ ...baseRequest, stream: false }, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(response.text).toBe('Réponse complète');
    expect(response.finishReason).toBe('stop');
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)).stream).toBe(false);
  });

  it('US-J9-04 : completeChat remonte la métadonnée normalizationAdjustments (jamais de secret)', async () => {
    const adjustments = [
      { field: 'outputConfig.temperature', rule: 'temperature-vs-reasoning', reason: 'temperature retirée (raison)', previousValue: 0.8 },
    ];
    const fetchMock = jest.fn(async () =>
      jsonResponse(200, {
        provider: 'openai',
        model: 'gpt-5',
        finishReason: 'stop',
        text: 'Ok',
        toolCalls: [],
        normalizationAdjustments: adjustments,
      }),
    );

    const response = await completeChat(
      { ...baseRequest, model: 'gpt-5', stream: false },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(response.normalizationAdjustments).toEqual(adjustments);
  });
});

describe('llmProxyClient — credentials write-only', () => {
  it('saveCredential POSTe la clé sur /api/llm/credentials et ne renvoie que le statut masqué', async () => {
    const fetchMock = jest.fn(async () =>
      jsonResponse(201, { provider: 'anthropic', hasKey: true, maskedHint: 'sk-…4f2a', updatedAt: '2026-12-01T00:00:00.000Z' }),
    );

    const result = await saveCredential('Anthropic', 'sk-ant-test-1234567890', undefined, fetchMock as unknown as typeof fetch);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:3001/api/llm/credentials');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ provider: 'anthropic', apiKey: 'sk-ant-test-1234567890' });
    expect(result.hasKey).toBe(true);
    expect(result.maskedHint).toBe('sk-…4f2a');
    expect(JSON.stringify(result)).not.toContain('sk-ant-test-1234567890');
  });

  it('testCredential / getCredentialStatuses / deleteCredential appellent les bons endpoints', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { valid: true, provider: 'openai', capabilities: ['chat', 'tools'] }))
      .mockResolvedValueOnce(jsonResponse(200, [{ provider: 'openai', hasKey: true, maskedHint: 'sk-…aa11', isValid: true }]))
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => undefined } as unknown as Response);

    const test = await testCredential('OpenAI', 'sk-test-abcdefgh', fetchMock as unknown as typeof fetch);
    expect(test.valid).toBe(true);
    expect(fetchMock.mock.calls[0][0] as string).toBe('http://localhost:3001/api/llm/credentials/test');

    const statuses = await getCredentialStatuses(fetchMock as unknown as typeof fetch);
    expect(statuses[0]).toMatchObject({ provider: 'openai', hasKey: true, maskedHint: 'sk-…aa11' });
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:3001/api/llm/credentials/status');

    await deleteCredential('OpenAI', fetchMock as unknown as typeof fetch);
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:3001/api/llm/credentials/openai');
    expect((fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
  });
});

describe('llmProxyClient — métriques usage read-only (US-SEC-09/10)', () => {
  it('getUsageSummary GET /api/llm/usage/summary?days=N (clamp 1..90) avec header auth, compteurs seuls', async () => {
    const payload = {
      userId: 'u1',
      days: 30,
      since: '2026-11-01T00:00:00.000Z',
      totals: { tokensIn: 100, tokensOut: 40, totalTokens: 140, calls: 2 },
      items: [{ date: '2026-12-01', provider: 'openai', model: 'gpt-4o', tokensIn: 100, tokensOut: 40, totalTokens: 140, calls: 2 }],
    };
    const fetchMock = jest.fn(async () => jsonResponse(200, payload));

    const summary = await getUsageSummary(30, fetchMock as unknown as typeof fetch);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:3001/api/llm/usage/summary?days=30');
    expect(init.method).toBe('GET');
    expect(String((init.headers as Record<string, string>).Authorization)).toBe('Bearer test-access-token');
    expect(summary.totals.totalTokens).toBe(140);
    expect(summary.items[0]).toMatchObject({ provider: 'openai', model: 'gpt-4o', calls: 2 });
    // Jamais de `cost` dans la réponse (insight-09 §4)
    expect(JSON.stringify(summary)).not.toMatch(/cost/i);
  });

  it('getUsageSummary borne days à [1, 90]', async () => {
    const fetchMock = jest.fn(async () =>
      jsonResponse(200, { userId: 'u1', days: 90, since: '', totals: { tokensIn: 0, tokensOut: 0, totalTokens: 0, calls: 0 }, items: [] }),
    );
    await getUsageSummary(9999, fetchMock as unknown as typeof fetch);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain('days=90');
    // days <= 0 ou non fini -> défaut 30 (même sémantique que resolveDays backend)
    await getUsageSummary(0, fetchMock as unknown as typeof fetch);
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toContain('days=30');
    await getUsageSummary(-5, fetchMock as unknown as typeof fetch);
    expect((fetchMock.mock.calls[2] as unknown as [string])[0]).toContain('days=30');
  });
});

describe('llmProxyClient — mapping front → contrat unifié', () => {
  it('chatMessageToUnified : rôles, toolCalls parsés, fileContent fusionné dans content (insight-03)', () => {
    const unified = chatMessageToUnified({
      id: 'm1',
      sender: 'tool_result',
      text: '{"ok":true}',
      toolCallId: 'tc1',
      toolName: 'search',
      timestamp: new Date(),
    });
    expect(unified).toEqual({ role: 'tool', content: '{"ok":true}', toolCallId: 'tc1', name: 'search' });

    const withFile = chatMessageToUnified({
      id: 'm2',
      sender: 'user',
      text: 'résume ce fichier',
      fileContent: 'CONTENU FICHIER',
      filename: 'notes.txt',
      timestamp: new Date(),
    });
    expect(withFile.role).toBe('user');
    expect(withFile.content).toContain('résume ce fichier');
    expect(withFile.content).toContain('[Fichier: notes.txt]');
    expect(withFile.content).toContain('CONTENU FICHIER');

    const withToolCalls = chatMessageToUnified({
      id: 'm3',
      sender: 'agent',
      text: '',
      toolCalls: [{ id: 'tc9', name: 'run', arguments: '{"a":1}' }],
      timestamp: new Date(),
    });
    expect(withToolCalls.role).toBe('assistant');
    expect(withToolCalls.toolCalls).toEqual([{ id: 'tc9', name: 'run', arguments: { a: 1 } }]);
  });

  it('buildProxyRequest : provider en minuscules, tools natifs Anthropic, outputConfig mappé', () => {
    const request = buildProxyRequest({
      provider: LLMProvider.Anthropic,
      model: 'claude-sonnet-4-5',
      systemPrompt: 'Tu es Archi.',
      messages: [{ id: 'u1', sender: 'user', text: 'salut', timestamp: new Date() }],
      tools: [{ name: 'fn', description: 'd', parameters: { type: 'object' } }],
      outputConfig: { enabled: true, format: 'json', schema: { type: 'object' } },
      nativeToolsConfig: { webSearch: true, webFetch: true },
      stream: true,
    });
    expect(request.provider).toBe('anthropic');
    expect(request.systemPrompt).toBe('Tu es Archi.');
    expect(request.tools?.map((t) => t.name)).toEqual(['fn', 'web_search', 'web_fetch']);
    expect(request.outputConfig).toEqual({ format: 'json', jsonSchema: { type: 'object' } });
    expect(JSON.stringify(request)).not.toMatch(/api[_-]?key/i);
  });

  it('outputConfigToUnified : format code-like → code, disabled → undefined', () => {
    expect(outputConfigToUnified(undefined)).toBeUndefined();
    expect(outputConfigToUnified({ enabled: false, format: 'json' })).toBeUndefined();
    expect(outputConfigToUnified({ enabled: true, format: 'python' })?.format).toBe('code');
    expect(outputConfigToUnified({ enabled: true, format: 'xml' })?.format).toBe('xml');
  });

  it('parseSseFrame : data JSON, [DONE] et commentaires ignorés', () => {
    expect(parseSseFrame('event: delta\ndata: {"type":"delta","text":"a"}\n\n')).toEqual({ type: 'delta', text: 'a' });
    expect(parseSseFrame('data: [DONE]\n\n')).toBeNull();
    expect(parseSseFrame(': keep-alive\n\n')).toBeNull();
    expect(parseSseFrame('data: {"type":"inconnu"}\n\n')).toBeNull();
  });

  it('US-J9-04 : parseSseFrame accepte le chunk normalization_adjustments (remontée des ajustements, jamais silencieux)', () => {
    const frame =
      'event: normalization_adjustments\ndata: {"type":"normalization_adjustments","model":"gpt-5","adjustments":[{"field":"outputConfig.temperature","rule":"temperature-vs-reasoning","reason":"temperature retirée","previousValue":0.8}]}\n\n';
    expect(parseSseFrame(frame)).toEqual({
      type: 'normalization_adjustments',
      model: 'gpt-5',
      adjustments: [
        { field: 'outputConfig.temperature', rule: 'temperature-vs-reasoning', reason: 'temperature retirée', previousValue: 0.8 },
      ],
    });
  });
});

describe('ProxyLLMAdapter (ILLMAdapter via proxy)', () => {
  it('complete() mappe la réponse agrégée en LLMResponse avec toolCalls', async () => {
    const fetchMock = jest.fn(async () =>
      jsonResponse(200, {
        provider: 'openai',
        model: 'gpt-4o',
        finishReason: 'tool_calls',
        text: '',
        toolCalls: [{ id: 'call_1', name: 'run_python', arguments: { code: '1+1' } }],
      }),
    );

    const adapter = createProxyAdapter(LLMProvider.OpenAI, { model: 'gpt-4o', fetchImpl: fetchMock as unknown as typeof fetch });
    expect(adapter.supportsNativeToolCalling).toBe(true);

    const response = await adapter.complete({
      messages: [{ id: 'u1', sender: 'user', text: 'calcule', timestamp: new Date() }],
      functions: [{ id: 'f1', name: 'run_python', description: 'exec', inputSchema: { type: 'object' }, isEnabled: true }],
      systemPrompt: 'sys',
    });

    expect(response.finishReason).toBe('tool_calls');
    expect(response.toolCalls).toEqual([
      { id: 'call_1', name: 'run_python', arguments: { code: '1+1' }, raw: '{"code":"1+1"}', confidence: 1 },
    ]);
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.stream).toBe(false);
    expect(body.tools[0]).toMatchObject({ name: 'run_python', inputSchema: { type: 'object' } });
  });

  it('complete() mappe une erreur proxy en terminalError {code, retryable}', async () => {
    const fetchMock = jest.fn(async () =>
      jsonResponse(403, { code: 'PROVIDER_NOT_CONFIGURED', message: 'Clé absente côté serveur', retryable: false }),
    );

    const adapter = createProxyAdapter(LLMProvider.Gemini, { model: 'gemini-2.5-flash', fetchImpl: fetchMock as unknown as typeof fetch });
    const response = await adapter.complete({ messages: [{ id: 'u1', sender: 'user', text: 'hi', timestamp: new Date() }], functions: [] });

    expect(response.finishReason).toBe('error');
    expect(response.terminalError).toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', retryable: false, provider: LLMProvider.Gemini });
  });
});

describe('régression zero-secret — aucun secret dans les requêtes du client', () => {
  it('le body de /completions ne contient aucune clé quel que soit le mapping', async () => {
    const fetchMock = jest.fn(async () => sseResponse(['event: done\ndata: {"type":"done","finishReason":"stop"}\n\n']));
    const request = buildProxyRequest({
      provider: LLMProvider.Mistral,
      model: 'mistral-large-latest',
      messages: [
        {
          id: 'u1',
          sender: 'user',
          text: 'analyse',
          fileContent: 'contenu sensible du fichier',
          filename: 'rapport.txt',
          timestamp: new Date(),
        },
      ],
      stream: true,
    });
    const handle = await streamChat(request, { fetchImpl: fetchMock as unknown as typeof fetch });
    for await (const _c of handle.stream) {
      // exhaust
    }
    const rawBody = String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(rawBody).not.toMatch(/api[_-]?key|secret|authorization["']?\s*:/i);
    // le contenu du fichier fusionné est transmis (texte), jamais de champ de clé
    expect(JSON.parse(rawBody).messages[0].content).toContain('contenu sensible du fichier');
  });
});

// Gardes-fou d'environnement : TextDecoder/TextEncoder Node pour les streams de test
Object.assign(global, { TextDecoder, TextEncoder });
