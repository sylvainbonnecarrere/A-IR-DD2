import { describe, expect, it } from '@jest/globals';

import {
  SSE_RESPONSE_HEADERS,
  STREAM_ERROR_CODE_BUDGET_EXCEEDED,
  UnifiedFinishReasonSchema,
  UnifiedStreamChunkSchema,
  UnifiedStreamChunkTypeSchema,
  formatSseFrame,
} from '../unifiedStream.types';
import { hasForbiddenSecretKey } from '../unifiedChat.types';

const FAKE_KEY = 'sk-fake-1234';

describe('UnifiedStreamChunkSchema (union discriminée)', () => {
  it('accepte chaque variante du flux', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'delta', text: 'Hello' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking', text: 'raisonnement interne' }).success).toBe(true);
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

  it('rejette un thinking sans text (ou non-string), un type inconnu, des tokens négatifs et un finishReason inconnu', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking' }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking', text: 42 }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'image', data: '…' }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'usage', provider: 'p', model: 'm', tokensIn: -1, tokensOut: 0 }).success).toBe(
      false,
    );
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'usage', provider: 'p', model: 'm', tokensIn: 1.5, tokensOut: 0 }).success).toBe(
      false,
    );
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: 'unknown' }).success).toBe(false);
  });

  it('ZERO-SECRET : aucun champ de secret dans la variante thinking (stripped au parse, détecté en amont)', () => {
    const result = UnifiedStreamChunkSchema.safeParse({ type: 'thinking', text: 'raisonnement', apiKey: FAKE_KEY });
    expect(result.success).toBe(true);
    if (result.success) {
      expect('apiKey' in result.data).toBe(false);
      expect(JSON.stringify(result.data)).not.toContain(FAKE_KEY);
    }
    expect(hasForbiddenSecretKey({ type: 'thinking', text: 'x', apiKey: FAKE_KEY })).toBe(true);
    expect(hasForbiddenSecretKey({ type: 'thinking', text: 'x', api_key: FAKE_KEY })).toBe(true);
    expect(hasForbiddenSecretKey({ type: 'thinking', text: 'x' })).toBe(false);
  });

  it('expose thinking dans l\u2019enum des types de chunk', () => {
    expect(UnifiedStreamChunkTypeSchema.options).toContain('thinking');
  });

  it('US-J9-03 : accepte les nouveaux chunks thinking_signed et content_part (ajouts uniquement)', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking_signed', text: 'raisonnement', signature: 'sig-abc' }).success).toBe(true);
    expect(
      UnifiedStreamChunkSchema.safeParse({
        type: 'content_part',
        part: { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aW1hZ2U=' } },
      }).success,
    ).toBe(true);
    expect(UnifiedStreamChunkTypeSchema.options).toContain('thinking_signed');
    expect(UnifiedStreamChunkTypeSchema.options).toContain('content_part');
  });

  it('US-J9-03 : rejette thinking_signed sans signature et content_part invalide ; chunks delta/thinking historiques inchangés', () => {
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking_signed', text: 'x' }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking_signed', text: 'x', signature: '' }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'content_part', part: { type: 'video' } }).success).toBe(false);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'delta', text: 'Hello' }).success).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'thinking', text: 'raisonnement' }).success).toBe(true);
  });

  it('US-J9-16 : accepte le chunk error dédié budget_exceeded + le statut de run done/budget_exceeded (ajouts uniquement)', () => {
    expect(STREAM_ERROR_CODE_BUDGET_EXCEEDED).toBe('budget_exceeded');
    expect(
      UnifiedStreamChunkSchema.safeParse({
        type: 'error',
        code: 'budget_exceeded',
        message: 'Run stoppé : plafond dépassé',
        retryable: false,
      }).success,
    ).toBe(true);
    expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: 'budget_exceeded' }).success).toBe(true);
    expect(UnifiedFinishReasonSchema.safeParse('budget_exceeded').success).toBe(true);
    // round-trip SSE du chunk dédié
    const frame = formatSseFrame({ type: 'error', code: 'budget_exceeded', message: 'plafond', retryable: false });
    const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
    const parsed = UnifiedStreamChunkSchema.parse(JSON.parse((dataLine as string).slice(6)));
    expect(parsed).toEqual({ type: 'error', code: 'budget_exceeded', message: 'plafond', retryable: false });
    // les anciens finishReason restent valides (rétrocompatible)
    for (const legacy of ['stop', 'tool_calls', 'length', 'error', 'aborted'] as const) {
      expect(UnifiedStreamChunkSchema.safeParse({ type: 'done', finishReason: legacy }).success).toBe(true);
    }
  });

  it('US-J9-03 : sérialise les nouveaux chunks en frames SSE avec round-trip re-parse', () => {
    const signed = formatSseFrame({ type: 'thinking_signed', text: 'Je réfléchis', signature: 'sig-xyz' });
    expect(signed).toBe('event: thinking_signed\ndata: {"type":"thinking_signed","text":"Je réfléchis","signature":"sig-xyz"}\n\n');
    const part = formatSseFrame({ type: 'content_part', part: { type: 'text', text: 'légende' } });
    const dataLine = part.split('\n').find((line) => line.startsWith('data: '));
    const parsed = UnifiedStreamChunkSchema.safeParse(JSON.parse((dataLine as string).slice('data: '.length)));
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'content_part') {
      expect(parsed.data.part).toEqual({ type: 'text', text: 'légende' });
    }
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

    const thinking = formatSseFrame({ type: 'thinking', text: 'Je réfléchis' });
    expect(thinking).toBe('event: thinking\ndata: {"type":"thinking","text":"Je réfléchis"}\n\n');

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
