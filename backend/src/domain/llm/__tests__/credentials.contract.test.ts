import { describe, expect, it } from '@jest/globals';

import {
  ApiKeyValueSchema,
  CreateCredentialResponseSchema,
  CreateCredentialSchema,
  CredentialAccessAuditEntrySchema,
  CredentialsStatusResponseSchema,
  TestCredentialSchema,
  VAULT_CACHE_TTL_MS,
  buildMaskedHint,
  vaultCacheKey,
} from '../credentials.contract';

const FAKE_KEY = 'sk-fake-1234';

describe('CreateCredentialSchema (POST /api/llm/credentials)', () => {
  it('accepte un body valide (provider + apiKey + label optionnel)', () => {
    const result = CreateCredentialSchema.safeParse({ provider: 'anthropic', apiKey: FAKE_KEY, label: 'compte pro' });
    expect(result.success).toBe(true);
  });

  it('rejette une clé trop courte (<8) ou trop longue (>512) et un label >120', () => {
    expect(CreateCredentialSchema.safeParse({ provider: 'anthropic', apiKey: 'short' }).success).toBe(false);
    expect(CreateCredentialSchema.safeParse({ provider: 'anthropic', apiKey: `x`.repeat(513) }).success).toBe(false);
    expect(CreateCredentialSchema.safeParse({ provider: 'anthropic', apiKey: FAKE_KEY, label: 'y'.repeat(121) }).success).toBe(false);
    expect(ApiKeyValueSchema.safeParse(`x`.repeat(512)).success).toBe(true);
  });

  it('rejette un provider vide', () => {
    expect(CreateCredentialSchema.safeParse({ provider: '', apiKey: FAKE_KEY }).success).toBe(false);
  });
});

describe('Réponses credentials (write-only : jamais de apiKey renvoyé)', () => {
  it('CreateCredentialResponse : hasKey littéral true + maskedHint + updatedAt ISO', () => {
    const result = CreateCredentialResponseSchema.safeParse({
      provider: 'anthropic',
      hasKey: true,
      maskedHint: 'sk-…1234',
      updatedAt: new Date().toISOString(),
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect('apiKey' in result.data).toBe(false);
    }
    expect(
      CreateCredentialResponseSchema.safeParse({
        provider: 'anthropic',
        hasKey: false,
        maskedHint: 'sk-…1234',
        updatedAt: new Date().toISOString(),
      }).success,
    ).toBe(false);
  });

  it('TestCredentialSchema accepte apiKey fourni ou absent (teste la clé stockée)', () => {
    expect(TestCredentialSchema.safeParse({ provider: 'openai', apiKey: FAKE_KEY }).success).toBe(true);
    expect(TestCredentialSchema.safeParse({ provider: 'openai' }).success).toBe(true);
    expect(TestCredentialSchema.safeParse({ provider: 'openai', apiKey: 'short' }).success).toBe(false);
  });

  it('status : tableau de statuts, hasKey=false sans maskedHint autorisé', () => {
    const result = CredentialsStatusResponseSchema.safeParse([
      {
        provider: 'anthropic',
        hasKey: true,
        maskedHint: 'sk-…1234',
        isValid: true,
        capabilities: ['chat', 'stream', 'tools', 'web_search'],
        updatedAt: new Date().toISOString(),
      },
      { provider: 'openai', hasKey: false },
    ]);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toHaveLength(2);
      expect(result.data[1].maskedHint).toBeUndefined();
    }
  });
});

describe('Règles de masquage (maskedHint)', () => {
  it('buildMaskedHint ne divulgue que les 4 derniers caractères, préfixe du provider', () => {
    const hint = buildMaskedHint('sk-', FAKE_KEY);
    expect(hint).toBe('sk-…1234');
    expect(hint.length).toBeLessThanOrEqual('sk-'.length + 1 + 4);
    expect(hint).not.toContain(FAKE_KEY.slice(0, -4));
  });
});

describe('Contrat du CredentialVaultService (US-SEC-02)', () => {
  it('clé de cache scopée `${userId}:${provider}` et TTL 60 000 ms', () => {
    expect(vaultCacheKey('user-1', 'anthropic')).toBe('user-1:anthropic');
    expect(VAULT_CACHE_TTL_MS).toBe(60_000);
  });

  it("entrée d'audit : métadonnées seules, jamais la valeur de la clé", () => {
    const withKey = CredentialAccessAuditEntrySchema.safeParse({
      userId: 'user-1',
      provider: 'anthropic',
      at: new Date().toISOString(),
      tokens: 42,
      apiKey: FAKE_KEY,
    });
    expect(withKey.success).toBe(true);
    if (withKey.success) {
      expect('apiKey' in withKey.data).toBe(false);
      expect(JSON.stringify(withKey.data)).not.toContain(FAKE_KEY);
    }
    expect(CredentialAccessAuditEntrySchema.safeParse({ userId: '', provider: 'anthropic', at: new Date().toISOString() }).success).toBe(
      false,
    );
    expect(CredentialAccessAuditEntrySchema.safeParse({ userId: 'u', provider: 'p', at: 'not-a-date' }).success).toBe(false);
  });
});
