import { describe, expect, it } from '@jest/globals';

import type { ILLMProviderAdapter, LLMProviderRegistry } from '../llmProviderRegistry.types';
import { ValidateKeyResultSchema } from '../llmProviderRegistry.types';
import type { UnifiedChatRequest } from '../unifiedChat.types';
import type { UnifiedStreamChunk } from '../unifiedStream.types';

describe('Contrat ILLMProviderAdapter / LLMProviderRegistry (DIP/OCP)', () => {
  it('un adapter factice satisfait le contrat (vérification à la compilation)', async () => {
    const fakeAdapter: ILLMProviderAdapter = {
      provider: 'fake',
      capabilities: ['chat', 'stream'],
      async *streamChat(_req: UnifiedChatRequest, _apiKey: string, _signal: AbortSignal): AsyncIterable<UnifiedStreamChunk> {
        yield { type: 'delta', text: 'ok' };
        yield { type: 'done', finishReason: 'stop' };
      },
      validateKey: async () => ({ valid: true, capabilities: ['chat'] }),
    };

    const registry: LLMProviderRegistry = {
      get: (provider: string) => (provider === 'fake' ? fakeAdapter : undefined),
    };

    expect(registry.get('fake')?.provider).toBe('fake');
    expect(registry.get('inconnu')).toBeUndefined();

    const chunks: UnifiedStreamChunk[] = [];
    for await (const chunk of fakeAdapter.streamChat(
      { provider: 'fake', model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }] },
      'sk-fake-1234',
      new AbortController().signal,
    )) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([
      { type: 'delta', text: 'ok' },
      { type: 'done', finishReason: 'stop' },
    ]);
    await expect(fakeAdapter.validateKey('sk-fake-1234')).resolves.toEqual({ valid: true, capabilities: ['chat'] });
  });

  it('ValidateKeyResultSchema valide le contrat de validateKey', () => {
    expect(ValidateKeyResultSchema.safeParse({ valid: true, capabilities: ['chat', 'vision'] }).success).toBe(true);
    expect(ValidateKeyResultSchema.safeParse({ valid: false }).success).toBe(true);
    expect(ValidateKeyResultSchema.safeParse({ valid: 'oui' }).success).toBe(false);
  });
});
