/**
 * Tests d'intégration de `POST /api/llm/completions` (J8-SEC / US-SEC-03) :
 * SSE de bout en bout (supertest, lecture frame par frame), abort client mid-stream
 * (serveur HTTP réel + fetch, flux amont interrompu côté mock), erreurs mappées
 * (401/429/5xx amont), rate-limit par user, `stream:false`, enregistrement usage
 * (audit + métriques), anti-leak (aucune clé dans les réponses ni dans les logs).
 * Clés factices uniquement.
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';
import http from 'http';
import type { AddressInfo } from 'net';

import '../middleware/auth.middleware';
import { createLlmCompletionsRouter } from '../routes/llm-completions.routes';
import { createLlmProxyRateLimiter } from '../middleware/rateLimiter';
import { llmOrchestrationProxy } from '../services/llm/llmOrchestrationProxy';
import { credentialVaultService } from '../services/llm/credentialVault.service';
import { User } from '../models/User.model';
import { CredentialAccessAudit } from '../models/CredentialAccessAudit.model';
import { AgentInstance } from '../models/AgentInstance.model';
import { generateAccessToken } from '../utils/jwt';
import { LLMProxyErrorCode } from '../domain/llm/llmProxyErrors';
import type { UnifiedStreamChunk } from '../domain/llm/unifiedStream.types';
import { logger } from '../services/logger';

const FIXTURE_KEY = `sk-ant-${'c'.repeat(24)}`;

const GOLDEN_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_01","usage":{"input_tokens":25,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Bonjour"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" le monde"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01","name":"web_search","input":{}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"ia\\"}"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":42}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

const GOLDEN_EXPECTED_CHUNKS: UnifiedStreamChunk[] = [
  { type: 'delta', text: 'Bonjour' },
  { type: 'delta', text: ' le monde' },
  { type: 'tool_call_start', id: 'toolu_01', name: 'web_search' },
  { type: 'tool_call_delta', id: 'toolu_01', argumentsDelta: '{"query":"ia"}' },
  { type: 'tool_call_end', id: 'toolu_01', arguments: { query: 'ia' } },
  { type: 'usage', provider: 'anthropic', model: 'claude-x', tokensIn: 25, tokensOut: 42 },
  { type: 'done', finishReason: 'tool_calls' },
];

function sseStreamResponse(events: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function httpErrorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), { status });
}

type UpstreamHandler = (url: string, init?: RequestInit) => Promise<Response>;

let upstreamHandler: UpstreamHandler = async () => sseStreamResponse(GOLDEN_SSE_EVENTS);
let lastUpstreamInit: RequestInit | undefined;

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm', createLlmCompletionsRouter({ proxy: llmOrchestrationProxy, rateLimiter: createLlmProxyRateLimiter(100) }));

const limitedApp = express();
limitedApp.use(express.json());
limitedApp.use(passport.initialize());
limitedApp.use('/api/llm', createLlmCompletionsRouter({ proxy: llmOrchestrationProxy, rateLimiter: createLlmProxyRateLimiter(2) }));

async function createUserFixture(label: string, withCredential = true) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `llm-completions-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `llmcomp${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  if (withCredential) {
    await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: FIXTURE_KEY });
  }
  return { user, accessToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^llm-completions-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await CredentialAccessAudit.deleteMany({ userId: { $in: userIds } });
    await AgentInstance.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^llm-completions-.*@test\.com$/i });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'anthropic',
    model: 'claude-x',
    stream: true,
    messages: [{ role: 'user', content: 'Salut' }],
    ...overrides,
  };
}

function parseSseFrames(text: string): { event: string; data: UnifiedStreamChunk }[] {
  return text
    .split('\n\n')
    .filter((block) => block.trim().length > 0)
    .map((block) => {
      const eventLine = block.split('\n').find((line) => line.startsWith('event: '));
      const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
      return {
        event: eventLine ? eventLine.slice('event: '.length) : '',
        data: dataLine ? (JSON.parse(dataLine.slice('data: '.length)) as UnifiedStreamChunk) : (null as unknown as UnifiedStreamChunk),
      };
    });
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return predicate();
}

describe('POST /api/llm/completions (US-SEC-03)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    upstreamHandler = async () => sseStreamResponse(GOLDEN_SSE_EVENTS);
    lastUpstreamInit = undefined;
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation((url: unknown, init?: RequestInit) => {
      lastUpstreamInit = init;
      return upstreamHandler(String(url), init);
    });
  });

  afterEach(async () => {
    fetchMock.mockRestore();
    await cleanupFixtures();
  });

  it('401 sans JWT', async () => {
    await request(app).post('/api/llm/completions').send(validBody()).expect(401);
  });

  it('400 INVALID_REQUEST si le body contient une clé de secret (garde-fou hasForbiddenSecretKey)', async () => {
    const { accessToken } = await createUserFixture('secret-guard');
    const leaked = `sk-ant-${'z'.repeat(24)}`;
    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ apiKey: leaked }))
      .expect(400);
    expect(response.body.code).toBe(LLMProxyErrorCode.INVALID_REQUEST);
    expect(response.text).not.toContain(leaked);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('400 INVALID_REQUEST si le body viole le schéma Zod', async () => {
    const { accessToken } = await createUserFixture('zod');
    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ messages: [] }))
      .expect(400);
    expect(response.body.code).toBe(LLMProxyErrorCode.INVALID_REQUEST);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('403 PROVIDER_NOT_CONFIGURED sans clé stockée ; 403 FORBIDDEN provider inconnu du registre', async () => {
    const { accessToken } = await createUserFixture('nokey', false);
    const auth = { Authorization: `Bearer ${accessToken}` };

    const notConfigured = await request(app).post('/api/llm/completions').set(auth).send(validBody()).expect(403);
    expect(notConfigured.body.code).toBe(LLMProxyErrorCode.PROVIDER_NOT_CONFIGURED);

    const unknown = await request(app)
      .post('/api/llm/completions')
      .set(auth)
      .send(validBody({ provider: 'nope' }))
      .expect(403);
    expect(unknown.body.code).toBe(LLMProxyErrorCode.FORBIDDEN);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('SSE de bout en bout : headers SSE, frames conformes au contrat (golden), clé injectée amont, usage audité', async () => {
    const { user, accessToken } = await createUserFixture('sse');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody())
      .expect(200);

    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['x-accel-buffering']).toBe('no');

    const frames = parseSseFrames(response.text);
    expect(frames.map((frame) => frame.event)).toEqual(GOLDEN_EXPECTED_CHUNKS.map((chunk) => chunk.type));
    expect(frames.map((frame) => frame.data)).toEqual(GOLDEN_EXPECTED_CHUNKS);

    // anti-leak : la clé n'apparaît nulle part dans la réponse SSE
    expect(response.text).not.toContain(FIXTURE_KEY);

    // la clé a bien été injectée dans l appel amont (header x-api-key)
    const upstreamHeaders = (lastUpstreamInit?.headers ?? {}) as Record<string, string>;
    expect(upstreamHeaders['x-api-key']).toBe(FIXTURE_KEY);
    expect(String(lastUpstreamInit?.body)).not.toContain(FIXTURE_KEY);

    // usage enregistré dans l'audit (tokens) sans valeur de clé
    const auditEntries = await CredentialAccessAudit.find({ userId: user.id }).lean();
    const withTokens = auditEntries.filter((entry) => typeof entry.tokens === 'number');
    expect(withTokens.length).toBeGreaterThan(0);
    expect(withTokens[0].tokens).toBe(67);
    expect(JSON.stringify(auditEntries)).not.toContain(FIXTURE_KEY);
    expect(auditEntries.every((entry) => !('apiKey' in entry))).toBe(true);
  });

  it('erreurs amont mappées : 401 → 403 PROVIDER_KEY_INVALID, 429 → 429 RATE_LIMITED (+Retry-After), 500 → 502 PROVIDER_UPSTREAM_ERROR', async () => {
    const { accessToken } = await createUserFixture('errors');
    const auth = { Authorization: `Bearer ${accessToken}` };

    upstreamHandler = async () => httpErrorResponse(401, 'invalid x-api-key');
    const unauthorized = await request(app).post('/api/llm/completions').set(auth).send(validBody()).expect(403);
    expect(unauthorized.body.code).toBe(LLMProxyErrorCode.PROVIDER_KEY_INVALID);
    expect(unauthorized.body.retryable).toBe(false);

    upstreamHandler = async () => httpErrorResponse(429, 'rate limit upstream');
    const limited = await request(app).post('/api/llm/completions').set(auth).send(validBody()).expect(429);
    expect(limited.body.code).toBe(LLMProxyErrorCode.RATE_LIMITED);
    expect(limited.body.retryable).toBe(true);
    expect(limited.headers['retry-after']).toBe('60');

    upstreamHandler = async () => httpErrorResponse(500, 'boom');
    const upstream = await request(app).post('/api/llm/completions').set(auth).send(validBody()).expect(502);
    expect(upstream.body.code).toBe(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR);
    expect(upstream.body.retryable).toBe(true);
    expect(upstream.text).not.toContain(FIXTURE_KEY);
  });

  it('stream:false → réponse JSON complète agrégée (texte, toolCalls, usage, finishReason)', async () => {
    const { accessToken } = await createUserFixture('nostream');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ stream: false }))
      .expect(200);

    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body).toEqual({
      provider: 'anthropic',
      model: 'claude-x',
      finishReason: 'tool_calls',
      text: 'Bonjour le monde',
      toolCalls: [{ id: 'toolu_01', name: 'web_search', arguments: { query: 'ia' } }],
      usage: { provider: 'anthropic', model: 'claude-x', tokensIn: 25, tokensOut: 42 },
    });
    expect(response.text).not.toContain(FIXTURE_KEY);
  });

  it('rate-limit par user : au-delà de la limite → 429 RATE_LIMITED + Retry-After', async () => {
    const { accessToken } = await createUserFixture('ratelimit', false);
    const auth = { Authorization: `Bearer ${accessToken}` };

    await request(limitedApp).post('/api/llm/completions').set(auth).send(validBody()).expect(403);
    await request(limitedApp).post('/api/llm/completions').set(auth).send(validBody()).expect(403);
    const third = await request(limitedApp).post('/api/llm/completions').set(auth).send(validBody()).expect(429);
    expect(third.body.code).toBe(LLMProxyErrorCode.RATE_LIMITED);
    expect(third.headers['retry-after']).toBe('60');
  });

  it('métriques : agentInstanceId fourni → metrics.totalTokens/callCount incrémentés (scopé userId)', async () => {
    const { user, accessToken } = await createUserFixture('metrics');
    const instance = await AgentInstance.create({
      workflowId: new mongoose.Types.ObjectId(),
      userId: user.id,
      executionId: `exec-metrics-${Date.now()}`,
      name: 'agent',
      role: 'assistant',
      systemPrompt: 'sys',
      llmProvider: 'Anthropic',
      llmModel: 'claude-x',
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
    });

    await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ agentInstanceId: instance.id, runId: 'run-1' }))
      .expect(200);

    const updated = await AgentInstance.findById(instance.id).lean();
    expect(updated?.metrics.totalTokens).toBe(67);
    expect(updated?.metrics.callCount).toBe(1);
  });

  it('abort client mid-stream → flux amont interrompu (signal du fetch mock aborted)', async () => {
    const { accessToken } = await createUserFixture('abort');

    let upstreamSignal: AbortSignal | undefined;
    const encoder = new TextEncoder();
    upstreamHandler = async (_url, init) => {
      upstreamSignal = init?.signal ?? undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":5,"output_tokens":1}}}\n\n',
            ),
          );
          controller.enqueue(
            encoder.encode(
              'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"chunk-1"}}\n\n',
            ),
          );
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };

    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;

      // client HTTP réel : lecture chunk par chunk, puis destruction de la socket
      // (équivalent du bouton Stop navigateur) au milieu du stream
      const { statusCode, headers, firstDelta, destroy } = await new Promise<{
        statusCode: number;
        headers: http.IncomingHttpHeaders;
        firstDelta: string;
        destroy: () => void;
      }>((resolve, reject) => {
        let buffer = '';
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path: '/api/llm/completions',
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          },
          (res) => {
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => {
              buffer += chunk;
              if (buffer.includes('event: delta') && !buffer.includes('__sent__')) {
                buffer += '__sent__';
                resolve({ statusCode: res.statusCode ?? 0, headers: res.headers, firstDelta: buffer, destroy: () => req.destroy() });
              }
            });
            res.on('error', () => undefined);
          },
        );
        req.on('error', (error) => {
          if (!buffer.includes('event: delta')) reject(error);
        });
        req.end(JSON.stringify(validBody()));
      });

      expect(statusCode).toBe(200);
      expect(String(headers['content-type'])).toContain('text/event-stream');
      expect(headers['x-accel-buffering']).toBe('no');
      expect(firstDelta).toContain('event: delta');
      expect(firstDelta).toContain('chunk-1');
      expect(firstDelta).not.toContain(FIXTURE_KEY);

      // abort client au milieu du stream : la socket est fermée côté client
      destroy();

      const aborted = await waitFor(() => upstreamSignal?.aborted === true);
      expect(aborted).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('anti-leak : aucune clé API dans les logs du serveur pendant les requêtes', async () => {
    const spies = (['error', 'warn', 'info', 'debug'] as const).map((method) =>
      jest.spyOn(logger, method).mockImplementation(() => undefined),
    );
    try {
      const { accessToken } = await createUserFixture('antileak');
      await request(app).post('/api/llm/completions').set('Authorization', `Bearer ${accessToken}`).send(validBody()).expect(200);

      upstreamHandler = async () => httpErrorResponse(500, 'boom');
      await request(app).post('/api/llm/completions').set('Authorization', `Bearer ${accessToken}`).send(validBody()).expect(502);

      for (const spy of spies) {
        for (const call of spy.mock.calls) {
          expect(JSON.stringify(call)).not.toContain(FIXTURE_KEY);
        }
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
