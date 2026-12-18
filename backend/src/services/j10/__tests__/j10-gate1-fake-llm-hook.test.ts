import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import { resolveDefaultLlmCaller } from '../effectHandlersWiring';

/**
 * US-EZIM-G1-05 (Gate 1) — hook CI-only « protocole » : `J10_E2E_FAKE_LLM_BASE_URL`
 * route le `llmCaller` par défaut du runtime câblé vers un faux serveur HTTP
 * local (job `j10-e2e-gate1-parcours`). Hors CI la variable est absente et le
 * proxy BFF (vault) est utilisé, sans changement de comportement.
 */

const ENV_KEY = 'J10_E2E_FAKE_LLM_BASE_URL';

describe('US-EZIM-G1-05 — hook fake LLM CI (protocole)', () => {
  const original = process.env[ENV_KEY];

  afterEach(() => {
    if (original === undefined) {
      delete process.env[ENV_KEY];
    } else {
      process.env[ENV_KEY] = original;
    }
  });

  it('sans variable d’env : le caller par défaut existe (proxy BFF/vault, comportement inchangé)', () => {
    delete process.env[ENV_KEY];
    const caller = resolveDefaultLlmCaller();
    expect(typeof caller.complete).toBe('function');
  });

  it('avec J10_E2E_FAKE_LLM_BASE_URL : complete() route vers le faux serveur HTTP local', async () => {
    let calls = 0;
    let lastBody: Record<string, unknown> = {};
    const server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/complete') {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          calls += 1;
          lastBody = JSON.parse(body || '{}') as Record<string, unknown>;
          res.setHeader('content-type', 'application/json');
          res.end(
            JSON.stringify({
              provider: 'fake-protocol',
              model: 'fake-protocol-model',
              finishReason: 'stop',
              text: 'Réponse faux provider PROTOCOLE',
              toolCalls: [],
            }),
          );
        });
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      process.env[ENV_KEY] = `http://127.0.0.1:${port}`;
      const caller = resolveDefaultLlmCaller();
      const req: UnifiedChatRequest = {
        provider: 'openai',
        model: 'gpt-5',
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
      };
      const response = await caller.complete('user-e2e', req, new AbortController().signal);

      expect(calls).toBe(1);
      expect(lastBody.provider).toBe('openai');
      expect(response.finishReason).toBe('stop');
      expect(response.text).toBe('Réponse faux provider PROTOCOLE');
      expect(response.toolCalls).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('le faux serveur en erreur HTTP propage une erreur (run failed propre, pas de hang)', async () => {
    const server = http.createServer((_req, res) => {
      res.statusCode = 503;
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      process.env[ENV_KEY] = `http://127.0.0.1:${port}`;
      const caller = resolveDefaultLlmCaller();
      const req: UnifiedChatRequest = {
        provider: 'openai',
        model: 'gpt-5',
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
      };
      await expect(caller.complete('user-e2e', req, new AbortController().signal)).rejects.toThrow('fake llm HTTP 503');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
