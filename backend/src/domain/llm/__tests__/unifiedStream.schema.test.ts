import { describe, expect, it } from '@jest/globals';

import { SSE_RESPONSE_HEADERS, UnifiedStreamChunkSchema, formatSseFrame } from '../unifiedStream.types';

describe('UnifiedStreamChunkSchema (union discriminée)', () => {
  it('accepte chaque variante du flux', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'delta', text: 'Hello' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'tool_call_start', id: 'call_1', name: 'web_search' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'tool_call_delta', id: 'call_1', argumentsDelta: '{"q":' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'tool_call_end', id: 'call_1', arguments: { q: 'actus' } }).success).toBe(true);
    expect(
      UnifiedStreamChunkSchema.safeParse({ type: 'usage', provider: 'anthropic', model: 'claude-test', tokensIn: 123, tokensOut: 45 })
        .success,
    ).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'error', code: 'PROVIDER_UPSTREAM_ERROR', message: 'upstream 500' }).success).toBe(
      true,
    );
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: 'stop' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: 'aborted' }).success).toBe(true);
  });

  it('applique retryable=false par défaut sur le chunk error', () => {
    const result = UnifiedStreamChunkSchema.safeParse({ type: 'error', code: 'X', message: 'm' });
    expect(result.success).toBe(true);
    if (result.success && result.data.type === 'error') {
      expect(result.data.retryable).toBe(false);
    }
  });

  it('rejette un type inconnu, des tokens négatifs et un finishReason inconnu', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'image', data: '…' }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'usage', provider: 'p', model: 'm', tokensIn: -1, tokensOut: 0 }).success).toBe(
      false,
    );
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'usage', provider: 'p', model: 'm', tokensIn: 1.5, tokensOut: 0 }).success).toBe(
      false,
    );
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: 'unknown' }).success).toBe(false);
  });
});

describe('Wire SSE (contrat réseau)', () => {
  it('expose les en-têtes SSE anti-buffering', () => {
    expect(SSE_RESPONSE_HEADERS['Content-Type']).toBe('text/event-stream; charset=utf-8');
    expect(SSE_RESPONSE_HEADERS['Cache-Control']).toBe('no-cache');
    expect(SSE_RESPONSE_HEADERS['X-Accel-Buffering']).toBe('no');
  });

  it('sérialise un chunk en frame `event:` + `data:` conforme à la spec (exemples)', () => {
    const delta = formatSseFrame({ type: 'delta', text: 'Hello' });
    expect(delta).toBe('event: delta\ndata: {"type":"delta","text":"Hello"}\n\n');

    const usage = formatSseFrame({ type: 'usage', provider: 'anthropic', model: 'claude-test', tokensIn: 123, tokensOut: 45 });
    expect(usage).toBe(
      'event: usage\ndata: {"type":"usage","provider":"anthropic","model":"claude-test","tokensIn":123,"tokensOut":45}\n\n',
    );

    const done = formatSseFrame({ type: 'done', finishReason: 'stop' });
    expect(done).toBe('event: done\ndata: {"type":"done","finishReason":"stop"}\n\n');
  });

  it('round-trip : le JSON de la frame data: est re-parsable par le schéma', () => {
    const frame = formatSseFrame({ type: 'tool_call_end', id: 'call_9', arguments: { q: 'x' } });
    const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
    expect(dataLine).toBeDefined();
    const parsed = UnifiedStreamChunkSchema.safeParse(JSON.parse((dataLine as string).slice('data: '.length)));
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'tool_call_end') {
      expect(parsed.data.arguments).toEqual({ q: 'x' });
    }
  });
});
