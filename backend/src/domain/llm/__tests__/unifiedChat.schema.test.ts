import { describe, expect, it } from '@jest/globals';

import {
  UnifiedChatRequestSchema,
  UnifiedChatMessageSchema,
  UnifiedContentPartSchema,
  UnifiedOutputConfigSchema,
  UnifiedRoleSchema,
  UnifiedToolSchema,
  UnifiedTranscriptBlockSchema,
  hasForbiddenSecretKey,
} from '../unifiedChat.types';

const FAKE_KEY = 'sk-fake-1234';

const validRequest = {
  provider: 'anthropic',
  model: 'claude-test',
  messages: [{ role: 'user', content: 'Bonjour' }],
};

describe('UnifiedChatRequestSchema (contrat requête unifiée)', () => {
  it('accepte une requête minimale et applique les défauts (stream=true, content="")', () => {
    const result = UnifiedChatRequestSchema.safeParse(validRequest);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.stream).toBe(true);
      expect(result.data.provider).toBe('anthropic');
      expect(result.data.messages[0].content).toBe('Bonjour');
    }
  });

  it('accepte une requête complète (tools, systemPrompt, outputConfig, métadonnées de routage)', () => {
    const result = UnifiedChatRequestSchema.safeParse({
      ...validRequest,
      stream: false,
      systemPrompt: 'Tu es un robot',
      tools: [
        {
          name: 'web_search',
          description: 'Recherche web',
          inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
        },
      ],
      outputConfig: { format: 'json', temperature: 0.2, maxTokens: 1024, stopSequences: ['</json>'] },
      requestId: '123e4567-e89b-42d3-a456-426614174000',
      runId: 'run_123',
      workspaceId: 'ws_123',
      agentInstanceId: 'agent_456',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.stream).toBe(false);
      expect(result.data.tools?.[0].name).toBe('web_search');
      expect(result.data.outputConfig?.temperature).toBe(0.2);
    }
  });

  it('rejette une requête sans messages, sans provider ni sans model', () => {
    expect(UnifiedChatRequestSchema.safeParse({ ...validRequest, messages: [] }).success).toBe(false);
    expect(UnifiedChatRequestSchema.safeParse({ ...validRequest, provider: '' }).success).toBe(false);
    expect(UnifiedChatRequestSchema.safeParse({ ...validRequest, model: '' }).success).toBe(false);
  });

  it('rejette un requestId non-UUID et un rôle inconnu', () => {
    expect(UnifiedChatRequestSchema.safeParse({ ...validRequest, requestId: 'not-a-uuid' }).success).toBe(false);
    expect(UnifiedRoleSchema.safeParse('function').success).toBe(false);
    expect(UnifiedRoleSchema.safeParse('tool').success).toBe(true);
  });

  it('accepte les messages assistant avec toolCalls et les messages tool avec toolCallId', () => {
    expect(
      UnifiedChatMessageSchema.safeParse({
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_1', name: 'web_search', arguments: { q: 'actus' } }],
      }).success,
    ).toBe(true);
    expect(
      UnifiedChatMessageSchema.safeParse({ role: 'tool', content: 'résultat', toolCallId: 'call_1', name: 'web_search' }).success,
    ).toBe(true);
    expect(UnifiedChatMessageSchema.safeParse({ role: 'user', toolCalls: [{ id: '', name: 'x', arguments: {} }] }).success).toBe(false);
  });

  it('valide outputConfig (température 0..2, maxTokens entier positif) et son caractère partiel', () => {
    expect(UnifiedOutputConfigSchema.safeParse({ format: 'markdown' }).success).toBe(true);
    expect(UnifiedOutputConfigSchema.safeParse({}).success).toBe(true);
    expect(UnifiedOutputConfigSchema.safeParse({ temperature: 2 }).success).toBe(true);
    expect(UnifiedOutputConfigSchema.safeParse({ temperature: 2.1 }).success).toBe(false);
    expect(UnifiedOutputConfigSchema.safeParse({ temperature: -0.1 }).success).toBe(false);
    expect(UnifiedOutputConfigSchema.safeParse({ maxTokens: 0 }).success).toBe(false);
    expect(UnifiedOutputConfigSchema.safeParse({ maxTokens: 1.5 }).success).toBe(false);
    expect(UnifiedOutputConfigSchema.safeParse({ format: 'csv' }).success).toBe(false);
  });

  it('valide un tool (inputSchema = JSON Schema libre)', () => {
    expect(UnifiedToolSchema.safeParse({ name: 'web_fetch', inputSchema: { type: 'object' } }).success).toBe(true);
    expect(UnifiedToolSchema.safeParse({ name: '', inputSchema: {} }).success).toBe(false);
  });

  it("ZERO-SECRET : apiKey n'est jamais transporté par le contrat (stripped au parse)", () => {
    const result = UnifiedChatRequestSchema.safeParse({ ...validRequest, apiKey: FAKE_KEY });
    expect(result.success).toBe(true);
    if (result.success) {
      expect('apiKey' in result.data).toBe(false);
      expect(JSON.stringify(result.data)).not.toContain(FAKE_KEY);
    }
  });

  it('ZERO-SECRET : hasForbiddenSecretKey détecte apiKey et variantes dans le corps brut', () => {
    expect(hasForbiddenSecretKey({ ...validRequest, apiKey: FAKE_KEY })).toBe(true);
    expect(hasForbiddenSecretKey({ ...validRequest, api_key: FAKE_KEY })).toBe(true);
    expect(hasForbiddenSecretKey({ ...validRequest, Authorization: 'Bearer x' })).toBe(true);
    expect(hasForbiddenSecretKey(validRequest)).toBe(false);
    expect(hasForbiddenSecretKey('string')).toBe(false);
    expect(hasForbiddenSecretKey(null)).toBe(false);
  });
});

describe('US-J9-03 — extensions rétrocompatibles du contrat message', () => {
  it('RÉTROCOMPAT : un ancien payload (content string seule, sans contentParts ni blocks) reste valide tel quel', () => {
    const legacy = UnifiedChatMessageSchema.safeParse({ role: 'user', content: 'Bonjour' });
    expect(legacy.success).toBe(true);
    if (legacy.success) {
      expect(legacy.data.content).toBe('Bonjour');
      expect(legacy.data.contentParts).toBeUndefined();
      expect(legacy.data.blocks).toBeUndefined();
    }
    const legacyAssistant = UnifiedChatMessageSchema.safeParse({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'call_1', name: 'web_search', arguments: { q: 'x' } }],
    });
    expect(legacyAssistant.success).toBe(true);
    expect(UnifiedChatRequestSchema.safeParse(validRequest).success).toBe(true);
  });

  it('accepte contentParts multimodal (texte/image/pdf/audio, base64 ou URL, métadonnées optionnelles)', () => {
    const result = UnifiedChatMessageSchema.safeParse({
      role: 'user',
      content: 'Analyse ce document',
      contentParts: [
        { type: 'text', text: 'page 1' },
        { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'aW1hZ2U=' }, metadata: { filename: 'schema.png' } },
        { type: 'image', source: { type: 'url', mediaType: 'image/jpeg', url: 'https://example.test/pic.jpg' } },
        { type: 'pdf', source: { type: 'base64', mediaType: 'application/pdf', data: 'JVBERi0=' } },
        { type: 'audio', source: { type: 'url', mediaType: 'audio/mpeg', url: 'https://example.test/voix.mp3' } },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.contentParts).toHaveLength(5);
      expect(result.data.contentParts?.[1].type).toBe('image');
    }
  });

  it('rejette un contentPart invalide (type inconnu, source sans data/url, mediaType vide)', () => {
    expect(UnifiedContentPartSchema.safeParse({ type: 'video', source: { type: 'url', mediaType: 'video/mp4', url: 'x' } }).success).toBe(
      false,
    );
    expect(
      UnifiedContentPartSchema.safeParse({ type: 'image', source: { type: 'base64', mediaType: 'image/png', data: '' } }).success,
    ).toBe(false);
    expect(UnifiedContentPartSchema.safeParse({ type: 'pdf', source: { type: 'url', mediaType: '', url: 'x' } }).success).toBe(false);
    expect(UnifiedContentPartSchema.safeParse({ type: 'text' }).success).toBe(false);
  });

  it('accepte les blocs du transcript : thinking signé, tool_result explicite, server_tool_use, web_search_tool_result', () => {
    const result = UnifiedChatMessageSchema.safeParse({
      role: 'assistant',
      content: 'Je cherche…',
      blocks: [
        { type: 'thinking', thinking: 'raisonnement', signature: 'sig-abc' },
        { type: 'server_tool_use', id: 'srvtoolu_01', name: 'web_search', input: { query: 'ia' } },
        { type: 'tool_result', toolUseId: 'toolu_01', content: 'résultat', isError: false },
        {
          type: 'web_search_tool_result',
          toolUseId: 'srvtoolu_01',
          encryptedContent: 'ENC-opaque-blob',
          content: [{ type: 'text', text: '…' }],
        },
      ],
      toolCalls: [{ id: 'toolu_01', name: 'calc', arguments: {} }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const thinking = result.data.blocks?.find((b) => b.type === 'thinking');
      expect(thinking && thinking.type === 'thinking' && thinking.signature).toBe('sig-abc');
      const ws = result.data.blocks?.find((b) => b.type === 'web_search_tool_result');
      expect(ws && ws.type === 'web_search_tool_result' && ws.encryptedContent).toBe('ENC-opaque-blob');
    }
  });

  it('rejette un bloc thinking sans signature, un tool_result sans toolUseId, un web_search_tool_result sans encryptedContent', () => {
    expect(UnifiedTranscriptBlockSchema.safeParse({ type: 'thinking', thinking: 'x' }).success).toBe(false);
    expect(UnifiedTranscriptBlockSchema.safeParse({ type: 'thinking', thinking: 'x', signature: '' }).success).toBe(false);
    expect(UnifiedTranscriptBlockSchema.safeParse({ type: 'tool_result', content: 'x' }).success).toBe(false);
    expect(UnifiedTranscriptBlockSchema.safeParse({ type: 'web_search_tool_result', toolUseId: 't', encryptedContent: '' }).success).toBe(
      false,
    );
    expect(UnifiedTranscriptBlockSchema.safeParse({ type: 'server_tool_use', id: '', name: 'web_search' }).success).toBe(false);
  });

  it('ZERO-SECRET : hasForbiddenSecretKey rejette toujours toute clé, y compris avec les nouveaux champs', () => {
    expect(hasForbiddenSecretKey({ ...validRequest, secret: 'x' })).toBe(true);
    expect(hasForbiddenSecretKey({ ...validRequest, messages: [{ role: 'user', content: 'x', contentParts: [] }], token: 'x' })).toBe(true);
    const parsed = UnifiedChatRequestSchema.safeParse({ ...validRequest, apiKey: FAKE_KEY });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(JSON.stringify(parsed.data)).not.toContain(FAKE_KEY);
  });
});
