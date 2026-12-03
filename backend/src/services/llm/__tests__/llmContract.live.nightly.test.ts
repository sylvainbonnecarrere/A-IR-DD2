/**
 * Test de contrat LIVE optionnel nocturne (US-J9-03) — JAMAIS exécuté en CI
 * standard : il ne tourne que dans le job `schedule` de security.yml, avec une
 * clé de test dédiée passée UNIQUEMENT via la variable d'environnement
 * `LLM_CONTRACT_TEST_API_KEY` (secret GitHub Actions, jamais committée).
 * Sans la variable, la suite est skippée (exit 0) : les golden tests à
 * fixtures restent la source de vérité en PR.
 *
 * ZERO-SECRET : la clé n'est jamais loggée, jamais sérialisée dans une
 * assertion ; on vérifie seulement que le corps envoyé au provider ne la
 * contient pas en clair hors header d'auth.
 */
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';

import { AnthropicProviderAdapter } from '../adapters/anthropic.adapter';
import { UnifiedChatRequestSchema } from '../../../domain/llm/unifiedChat.types';
import { UnifiedStreamChunkSchema } from '../../../domain/llm/unifiedStream.types';

const LIVE_API_KEY = process.env.LLM_CONTRACT_TEST_API_KEY;
const LIVE_MODEL = process.env.LLM_CONTRACT_TEST_MODEL ?? 'claude-haiku-5-5';

const describeLive = LIVE_API_KEY ? describe : describe.skip;

describeLive('Contrat live nocturne (US-J9-03) — provider réel, clé via env uniquement', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('validateKey accepte la clé de test (sinon le secret CI est absent/invalide)', async () => {
    const adapter = new AnthropicProviderAdapter();
    const result = await adapter.validateKey(LIVE_API_KEY as string);
    expect(result.valid).toBe(true);
  });

  it('streamChat live : chaque chunk émis est conforme au contrat UnifiedStreamChunkSchema', async () => {
    const adapter = new AnthropicProviderAdapter();
    const req = UnifiedChatRequestSchema.parse({
      provider: 'anthropic',
      model: LIVE_MODEL,
      messages: [{ role: 'user', content: 'Réponds exactement par: OK' }],
    });

    const chunks = [];
    for await (const chunk of adapter.streamChat(req, LIVE_API_KEY as string, new AbortController().signal)) {
      const parsed = UnifiedStreamChunkSchema.safeParse(chunk);
      expect(parsed.success).toBe(true);
      chunks.push(chunk);
    }

    expect(chunks.some((c) => c.type === 'done')).toBe(true);
    const texts = chunks
      .filter((c) => c.type === 'delta')
      .map((c) => (c as { text: string }).text)
      .join('');
    expect(texts.length).toBeGreaterThan(0);
  });

  it('ZERO-SECRET live : la clé n’apparaît jamais dans le corps JSON envoyé (header x-api-key uniquement)', async () => {
    const adapter = new AnthropicProviderAdapter();
    const req = UnifiedChatRequestSchema.parse({
      provider: 'anthropic',
      model: LIVE_MODEL,
      messages: [{ role: 'user', content: 'OK ?' }],
    });

    for await (const _chunk of adapter.streamChat(req, LIVE_API_KEY as string, new AbortController().signal)) {
      void _chunk;
    }

    const bodies = fetchMock.mock.calls.map((call: unknown[]) => String((call[1] as RequestInit | undefined)?.body ?? ''));
    for (const body of bodies) {
      expect(body).not.toContain(LIVE_API_KEY as string);
    }
  });
});
