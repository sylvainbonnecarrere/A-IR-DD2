import { describe, expect, it } from '@jest/globals';

import { parseSseFrame } from '../../services/llmProxyClient';

describe('US-J9-08 — parseSseFrame accepte les nouveaux chunks (thinking_signed / content_part)', () => {
  it('parse un chunk thinking_signed (texte + signature conservée)', () => {
    const chunk = parseSseFrame('event: thinking_signed\ndata: {"type":"thinking_signed","text":"raisonnement","signature":"sig-123"}\n');
    expect(chunk).toEqual({ type: 'thinking_signed', text: 'raisonnement', signature: 'sig-123' });
  });

  it('parse un chunk content_part (part textuelle)', () => {
    const chunk = parseSseFrame('data: {"type":"content_part","part":{"type":"text","text":"hello"}}\n');
    expect(chunk).toEqual({ type: 'content_part', part: { type: 'text', text: 'hello' } });
  });

  it('parse un chunk content_part (part image, source url)', () => {
    const chunk = parseSseFrame(
      'data: {"type":"content_part","part":{"type":"image","source":{"kind":"url","url":"https://example.invalid/x.png","mimeType":"image/png"}}}\n',
    );
    expect(chunk?.type).toBe('content_part');
  });

  it('les chunks historiques restent valides et [DONE] retourne null', () => {
    expect(parseSseFrame('data: {"type":"delta","text":"a"}\n')).toEqual({ type: 'delta', text: 'a' });
    expect(parseSseFrame('data: [DONE]\n')).toBeNull();
    expect(parseSseFrame('data: {"type":"inconnu"}\n')).toBeNull();
  });
});
