/**
 * US-J9-05 — test E2E du parcours complet de bout en bout sur le modèle
 * prioritaire `claude-sonnet-5-5` (provider `anthropic`) :
 *   GET /api/llm/models (catalogue) → POST /api/llm/completions (proxy BFF,
 *   SSE) → adapter Anthropic (fetch amont mocké, golden SSE) → tool call natif
 *   serveur (server_tool_use) → réponse ; + round-trip multi-tour avec echo
 *   d'`encrypted_content` tel quel ; + résolution d'alias legacy côté proxy.
 *
 * Niveau API réel (supertest + Mongo loopback de test) avec upstream mocké :
 * déterministe en CI. Le contrat live contre le provider réel reste couvert
 * par le test nocturne `llmContract.live.nightly.test.ts` (clé via env uniquement).
 * Clés factices uniquement — zero-secret.
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';

import '../middleware/auth.middleware';
import { createLlmCompletionsRouter } from '../routes/llm-completions.routes';
import { createLlmModelsRouter } from '../routes/llm-models.routes';
import { createLlmProxyRateLimiter } from '../middleware/rateLimiter';
import { llmOrchestrationProxy } from '../services/llm/llmOrchestrationProxy';
import { credentialVaultService } from '../services/llm/credentialVault.service';
import { ModelCatalogService } from '../services/llm/modelCatalog.service';
import { User } from '../models/User.model';
import { LegacyModelAlias } from '../models/LegacyModelAlias.model';
import { generateAccessToken } from '../utils/jwt';
import type { UnifiedStreamChunk } from '../domain/llm/unifiedStream.types';

const FIXTURE_KEY = `sk-ant-${'e'.repeat(24)}`;
const PRIORITY_MODEL = 'claude-sonnet-5-5';

const E2E_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_e2e","usage":{"input_tokens":51,"output_tokens":1}}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"server_tool_use","id":"srvtoolu_e2e","name":"web_search","input":{}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"m\\u00e9t\\u00e9o Paris\\"}"}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"web_search_tool_result","tool_use_id":"srvtoolu_e2e","content":[{"type":"text","text":"21\u00b0C"}]}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"text","text":""}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"Il fait 21\u00b0C \u00e0 Paris."}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":2}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":64}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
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

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm', createLlmModelsRouter({ catalog: new ModelCatalogService(), rateLimiter: createLlmProxyRateLimiter(100) }));
app.use('/api/llm', createLlmCompletionsRouter({ proxy: llmOrchestrationProxy, rateLimiter: createLlmProxyRateLimiter(100) }));

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `j9-05-e2e-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `j905${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: FIXTURE_KEY });
  return { user, accessToken };
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^j9-05-e2e-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await LegacyModelAlias.deleteMany({ alias: 'claude-3-5-sonnet-e2e' });
  }
  await User.deleteMany({ email: /^j9-05-e2e-.*@test\.com$/i });
}

describe('US-J9-05 — parcours E2E complet sur le modèle prioritaire claude-sonnet-5-5 (anthropic)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
    fetchMock.mockImplementation(async (url: unknown) => {
      if (String(url).includes('/messages')) return sseStreamResponse(E2E_SSE_EVENTS);
      return sseStreamResponse(E2E_SSE_EVENTS);
    });
  });

  afterEach(async () => {
    fetchMock.mockRestore();
    await cleanupFixtures();
  });

  it('étape 1 : le catalogue GET /api/llm/models expose les modèles curatés 5.x / gpt-5.x (sélectionnables)', async () => {
    const { accessToken } = await createUserFixture('catalog');

    const response = await request(app).get('/api/llm/models').set('Authorization', `Bearer ${accessToken}`).expect(200);

    const ids = response.body.models.map(
      (model: { id: string; providerId: string; provenance: string }) => `${model.providerId}/${model.id}`,
    );
    expect(ids).toEqual(
      expect.arrayContaining([
        'anthropic/claude-sonnet-5-5',
        'anthropic/claude-opus-5-5',
        'anthropic/claude-haiku-5-5',
        'openai/gpt-5',
        'openai/gpt-5-mini',
      ]),
    );
    const sonnet = response.body.models.find((m: { id: string }) => m.id === PRIORITY_MODEL);
    expect(sonnet).toEqual(
      expect.objectContaining({
        providerId: 'anthropic',
        provenance: 'curated',
        capabilities: expect.objectContaining({ reasoning: true, promptCaching: true, strictStructuredOutputs: true }),
      }),
    );
    expect(JSON.stringify(response.body)).not.toContain(FIXTURE_KEY);
  });

  it('étapes 2-4 : chat stream SSE via le proxy → tool call serveur natif (web_search_20250305 + allowed_callers direct) → réponse', async () => {
    const { accessToken } = await createUserFixture('stream');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        provider: 'anthropic',
        model: PRIORITY_MODEL,
        stream: true,
        systemPrompt: 'Tu es un assistant météo.',
        messages: [{ role: 'user', content: 'Quel temps fait-il à Paris ?' }],
        tools: [{ name: 'web_search', description: '', inputSchema: { type: 'object', properties: {} } }],
        outputConfig: { maxTokens: 2_048, thinkingBudgetTokens: 5_000 },
      })
      .expect(200);

    expect(response.headers['content-type']).toContain('text/event-stream');
    const frames = parseSseFrames(response.text);
    expect(frames.map((frame) => frame.event)).toEqual(['tool_call_start', 'tool_call_delta', 'delta', 'tool_call_end', 'usage', 'done']);
    expect(frames[0].data).toEqual({ type: 'tool_call_start', id: 'srvtoolu_e2e', name: 'web_search' });
    expect(frames[3].data).toEqual({ type: 'tool_call_end', id: 'srvtoolu_e2e', arguments: { query: 'météo Paris' } });
    expect(frames[5].data).toEqual({ type: 'done', finishReason: 'stop' });
    expect(response.text).not.toContain(FIXTURE_KEY);

    // Payload amont réel : correctifs archis appliqués de bout en bout.
    const calls = fetchMock.mock.calls.filter((call) => String(call[0]).includes('/messages'));
    expect(calls).toHaveLength(1);
    const [, init] = calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(PRIORITY_MODEL);
    expect(body.max_tokens).toBe(2_048);
    expect(body.thinking).toEqual({ type: 'enabled', budget_tokens: 5_000 });
    expect(body.tools).toEqual([
      {
        type: 'web_search_20250305',
        name: 'web_search',
        description: 'Searches the web and returns relevant results',
        allowed_callers: ['direct'],
      },
    ]);
    expect(body.response_format).toBeUndefined();
    expect(String(init.body)).not.toContain(FIXTURE_KEY);
  });

  it('étape 5 : round-trip multi-tour — server_tool_use + web_search_tool_result avec encrypted_content renvoyé tel quel', async () => {
    const { accessToken } = await createUserFixture('multiturn');

    await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        provider: 'anthropic',
        model: PRIORITY_MODEL,
        stream: true,
        messages: [
          { role: 'user', content: 'Météo à Paris ?' },
          {
            role: 'assistant',
            content: 'Je cherche.',
            blocks: [{ type: 'server_tool_use', id: 'srvtoolu_e2e', name: 'web_search', input: { query: 'météo Paris' } }],
          },
          {
            role: 'user',
            content: '',
            blocks: [
              {
                type: 'web_search_tool_result',
                toolUseId: 'srvtoolu_e2e',
                encryptedContent: 'ENC-opaque-e2e-blob',
                content: [{ type: 'text', text: '21°C' }],
              },
            ],
          },
          { role: 'user', content: 'Merci !' },
        ],
        tools: [{ name: 'web_search', description: '', inputSchema: {} }],
      })
      .expect(200);

    const calls = fetchMock.mock.calls.filter((call) => String(call[0]).includes('/messages'));
    const [, init] = calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.messages[1].content).toEqual(
      expect.arrayContaining([{ type: 'server_tool_use', id: 'srvtoolu_e2e', name: 'web_search', input: { query: 'météo Paris' } }]),
    );
    expect(body.messages[2].content).toEqual([
      {
        type: 'web_search_tool_result',
        tool_use_id: 'srvtoolu_e2e',
        encrypted_content: 'ENC-opaque-e2e-blob',
        content: [{ type: 'text', text: '21°C' }],
      },
    ]);
  });

  it('bonus : alias legacy claude-3-5-sonnet résolu côté proxy → appel sur claude-sonnet-5-5 + ajustement remonté (jamais silencieux)', async () => {
    await LegacyModelAlias.deleteMany({ alias: 'claude-3-5-sonnet-e2e' });
    await LegacyModelAlias.create({
      alias: 'claude-3-5-sonnet-e2e',
      targetModelId: PRIORITY_MODEL,
      providerId: 'anthropic',
      source: 'seed',
      reason: 'test e2e US-J9-05',
    });
    const { accessToken } = await createUserFixture('alias');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        provider: 'anthropic',
        model: 'claude-3-5-sonnet-e2e',
        stream: true,
        messages: [{ role: 'user', content: 'Salut' }],
      })
      .expect(200);

    const frames = parseSseFrames(response.text);
    expect(frames[0].data).toEqual(
      expect.objectContaining({
        type: 'normalization_adjustments',
        adjustments: [
          expect.objectContaining({
            field: 'model',
            rule: 'legacy-alias-resolved',
            previousValue: 'claude-3-5-sonnet-e2e',
            newValue: PRIORITY_MODEL,
          }),
        ],
      }),
    );

    const calls = fetchMock.mock.calls.filter((call) => String(call[0]).includes('/messages'));
    const [, init] = calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(PRIORITY_MODEL);

    await LegacyModelAlias.deleteMany({ alias: 'claude-3-5-sonnet-e2e' });
  });
});
