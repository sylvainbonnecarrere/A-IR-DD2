import { describe, expect, it } from '@jest/globals';

import {
  UnifiedChatRequestSchema,
  UnifiedChatMessageSchema,
  UnifiedOutputConfigSchema,
  UnifiedRoleSchema,
  UnifiedToolSchema,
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

  it('ZERO-SECRET : apiKey n\'est jamais transporté par le contrat (stripped au parse)', () => {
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
