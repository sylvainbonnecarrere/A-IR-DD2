/**
 * US-J9-07 — test rétrocompat contrat : après la vague 3 (GLM, thinking
 * DeepSeek/GLM), les payloads legacy du contrat figé `domain/llm/` restent
 * valides tels quels (ajouts rétrocompatibles uniquement — règle SEC-03b).
 * Aucun secret réel : clés factices.
 */
import { describe, expect, it } from '@jest/globals';

import { UnifiedChatRequestSchema, hasForbiddenSecretKey, type UnifiedChatRequest } from '../../../domain/llm/unifiedChat.types';
import {
  UnifiedStreamChunkSchema,
  UnifiedStreamChunkTypeSchema,
  formatSseFrame,
  type UnifiedStreamChunk,
} from '../../../domain/llm/unifiedStream.types';
import { UnifiedChatResponseSchema } from '../llmOrchestrationProxy';
import { LLMProviderRegistryImpl } from '../llmProviderRegistry';

describe('US-J9-07 — rétrocompatibilité du contrat figé domain/llm/', () => {
  it('un ancien payload de requête (pré-US-J9-03/04/05 : pas de contentParts/blocks/outputConfig étendu) reste valide tel quel', () => {
    const legacy = {
      provider: 'mistral',
      model: 'mistral-large-latest',
      messages: [
        { role: 'user', content: 'Bonjour' },
        { role: 'assistant', content: 'Salut', toolCalls: [{ id: 'call_1', name: 'calc', arguments: { a: 1 } }] },
        { role: 'tool', content: '42', toolCallId: 'call_1', name: 'calc' },
      ],
      tools: [{ name: 'calc', description: 'calcule', inputSchema: { type: 'object' } }],
    };
    const parsed = UnifiedChatRequestSchema.parse(legacy);
    expect(parsed.stream).toBe(true);
    expect(parsed.messages[1].toolCalls?.[0].arguments).toEqual({ a: 1 });
    expect(parsed.outputConfig).toBeUndefined();
    // le garde-fou zero-secret est inchangé
    expect(hasForbiddenSecretKey({ ...legacy, apiKey: 'sk-x' })).toBe(true);
    expect(hasForbiddenSecretKey(legacy)).toBe(false);
  });

  it('les chunks de flux historiques (delta/thinking/tool_call_*/usage/done) restent valides et sérialisables en SSE', () => {
    const legacyChunks: UnifiedStreamChunk[] = [
      { type: 'delta', text: 'Bonjour' },
      { type: 'thinking', text: 'je réfléchis' },
      { type: 'tool_call_start', id: 'call_1', name: 'calc' },
      { type: 'tool_call_delta', id: 'call_1', argumentsDelta: '{"a"' },
      { type: 'tool_call_end', id: 'call_1', arguments: { a: 1 } },
      { type: 'usage', provider: 'deepseek', model: 'deepseek-reasoner', tokensIn: 10, tokensOut: 4 },
      { type: 'done', finishReason: 'tool_calls' },
    ];
    for (const chunk of legacyChunks) {
      expect(UnifiedStreamChunkSchema.parse(chunk)).toEqual(chunk);
      expect(UnifiedStreamChunkTypeSchema.parse(chunk.type)).toBe(chunk.type);
      const frame = formatSseFrame(chunk);
      const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
      expect(UnifiedStreamChunkSchema.parse(JSON.parse(dataLine!.slice(6)))).toEqual(chunk);
    }
  });

  it('UnifiedChatResponseSchema (proxy, mode stream:false) accepte une réponse legacy sans normalizationAdjustments', () => {
    const legacyResponse = {
      provider: 'glm',
      model: 'glm-4-flash',
      finishReason: 'stop',
      text: 'ok',
      toolCalls: [],
      usage: { provider: 'glm', model: 'glm-4-flash', tokensIn: 3, tokensOut: 2 },
    };
    const parsed = UnifiedChatResponseSchema.parse(legacyResponse);
    expect(parsed.normalizationAdjustments).toBeUndefined();
    expect(parsed.text).toBe('ok');
  });

  it('les 11 adapters enregistrés (US-J9-20 : + bedrock) satisfont le contrat (normalizeRequest optionnel rétrocompatible)', () => {
    const registry = new LLMProviderRegistryImpl();
    expect(registry.list()).toHaveLength(11);
    for (const provider of registry.list()) {
      const adapter = registry.get(provider);
      expect(adapter).toBeDefined();
      expect(typeof adapter!.streamChat).toBe('function');
      expect(typeof adapter!.validateKey).toBe('function');
      // US-J9-04 : normalizeRequest reste un ajout optionnel du contrat
      expect(adapter!.normalizeRequest === undefined || typeof adapter!.normalizeRequest === 'function').toBe(true);
    }
    const req: UnifiedChatRequest = {
      provider: 'glm',
      model: 'glm-4-flash',
      stream: true,
      messages: [{ role: 'user', content: 'Salut' }],
    };
    expect(UnifiedChatRequestSchema.parse(req)).toEqual(req);
  });
});
