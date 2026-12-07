/**
 * US-J9-21 — tests de route `POST /api/llm/completions` : run lancé sur une
 * instance d'agent dont le provider est désactivé (`llm_configs.enabled=false`)
 * ou sans clé vault → 422 `LLM_NOT_CONFIGURED` (message FR), jamais 500, aucun
 * appel amont. Hors instance, le comportement historique (403
 * `PROVIDER_NOT_CONFIGURED`) est inchangé. Réactivation du provider → run OK.
 * Clés factices uniquement.
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import mongoose from 'mongoose';

import '../middleware/auth.middleware';
import { createLlmCompletionsRouter } from '../routes/llm-completions.routes';
import { createLlmProxyRateLimiter } from '../middleware/rateLimiter';
import { llmOrchestrationProxy } from '../services/llm/llmOrchestrationProxy';
import { credentialVaultService } from '../services/llm/credentialVault.service';
import { User } from '../models/User.model';
import { LLMConfig } from '../models/LLMConfig.model';
import { CredentialAccessAudit } from '../models/CredentialAccessAudit.model';
import { AgentInstance } from '../models/AgentInstance.model';
import { generateAccessToken } from '../utils/jwt';
import { LLMProxyErrorCode } from '../domain/llm/llmProxyErrors';

const FIXTURE_KEY = `sk-ant-${'d'.repeat(24)}`;

const GOLDEN_SSE_EVENTS = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_01","usage":{"input_tokens":10,"output_tokens":1}}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"OK"}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
];

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/llm', createLlmCompletionsRouter({ proxy: llmOrchestrationProxy, rateLimiter: createLlmProxyRateLimiter(100) }));

async function createUserFixture(label: string) {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await User.create({
    email: `llm-j9-21-${label}-${suffix}@test.com`,
    password: 'Password123',
    username: `j921${label}${suffix}`.slice(0, 30),
    role: 'user',
    isActive: true,
  });
  const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });
  return { user, accessToken };
}

async function createInstanceFixture(userId: string, llmProvider = 'Anthropic') {
  return AgentInstance.create({
    workflowId: new mongoose.Types.ObjectId(),
    userId,
    executionId: `exec-j9-21-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    name: 'agent-test',
    role: 'assistant',
    systemPrompt: 'sys',
    llmProvider,
    llmModel: 'claude-x',
    robotId: 'AR_001',
    position: { x: 0, y: 0 },
  });
}

async function cleanupFixtures() {
  const users = await User.find({ email: /^llm-j9-21-.*@test\.com$/i })
    .select('_id')
    .lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length > 0) {
    await CredentialAccessAudit.deleteMany({ userId: { $in: userIds } });
    await AgentInstance.deleteMany({ userId: { $in: userIds } });
    await LLMConfig.deleteMany({ userId: { $in: userIds } });
  }
  await User.deleteMany({ email: /^llm-j9-21-.*@test\.com$/i });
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

describe('POST /api/llm/completions — US-J9-21 (provider de l’instance désactivé / sans clé)', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const event of GOLDEN_SSE_EVENTS) controller.enqueue(encoder.encode(event));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
  });

  afterEach(async () => {
    fetchMock.mockRestore();
    await cleanupFixtures();
  });

  it('422 LLM_NOT_CONFIGURED (message FR) quand le provider de l’instance est désactivé — aucun appel amont', async () => {
    const { user, accessToken } = await createUserFixture('disabled');
    await LLMConfig.create({ userId: user.id, provider: 'Anthropic', enabled: false, capabilities: {} });
    const instance = await createInstanceFixture(user.id, 'Anthropic');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ agentInstanceId: instance.id, stream: false }))
      .expect(422);

    expect(response.body.code).toBe(LLMProxyErrorCode.LLM_NOT_CONFIGURED);
    expect(response.body.retryable).toBe(false);
    expect(response.body.message).toContain("n'est plus renseignée");
    expect(response.body.message).toContain('Anthropic');
    expect(response.body.details).toEqual({ provider: 'Anthropic' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('422 LLM_NOT_CONFIGURED quand le provider de l’instance est activé mais sans clé vault', async () => {
    const { user, accessToken } = await createUserFixture('nokey');
    await LLMConfig.create({ userId: user.id, provider: 'Anthropic', enabled: true, capabilities: {} });
    const instance = await createInstanceFixture(user.id, 'Anthropic');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ agentInstanceId: instance.id, stream: false }))
      .expect(422);

    expect(response.body.code).toBe(LLMProxyErrorCode.LLM_NOT_CONFIGURED);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hors instance (pas d’agentInstanceId) : 403 PROVIDER_NOT_CONFIGURED historique inchangé', async () => {
    const { accessToken } = await createUserFixture('noinstance');

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ stream: false }))
      .expect(403);

    expect(response.body.code).toBe(LLMProxyErrorCode.PROVIDER_NOT_CONFIGURED);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('réactivation du provider (enabled + clé vault) → run autorisé, appel amont effectué', async () => {
    const { user, accessToken } = await createUserFixture('reactivated');
    const instance = await createInstanceFixture(user.id, 'Anthropic');
    await credentialVaultService.setCredential(user.id, { provider: 'anthropic', apiKey: FIXTURE_KEY });
    await LLMConfig.updateOne({ userId: user.id, provider: 'Anthropic' }, { $set: { enabled: true } });

    const response = await request(app)
      .post('/api/llm/completions')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(validBody({ agentInstanceId: instance.id, stream: false }))
      .expect(200);

    expect(response.body.text).toBe('OK');
    expect(fetchMock).toHaveBeenCalled();
  });
});
