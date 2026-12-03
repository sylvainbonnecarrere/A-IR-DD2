/**
 * @file credentialVault.service.ts
 * @description CredentialVaultService (J8-SEC / US-SEC-02) — SRP : SEUL service
 * habilité à déchiffrer `LLMConfig` (`getDecryptedApiKey`). Cache mémoire scopé
 * `userId:provider` TTL 60 s (contrat US-SEC-00), purge à chaque update/delete,
 * audit des accès dans `credential_access_audit` SANS jamais la valeur de la clé.
 * La valeur d'une clé n'est jamais loggée.
 */
import { LLMConfig } from '../../models/LLMConfig.model';
import { CredentialAccessAudit } from '../../models/CredentialAccessAudit.model';
import {
  VAULT_CACHE_TTL_MS,
  vaultCacheKey,
  buildMaskedHint,
  CredentialAccessAuditEntrySchema,
  type CreateCredentialRequest,
  type CreateCredentialResponse,
  type TestCredentialRequest,
  type TestCredentialResponse,
  type CredentialStatus,
  type CredentialsStatusResponse,
  type CredentialVaultService,
} from '../../domain/llm/credentials.contract';
import { LlmProxyError, LLMProxyErrorCode } from '../../domain/llm/llmProxyErrors';
import { credentialProviderKeyPrefix, isCloudProvider, normalizeCredentialProvider } from '../../utils/providerUtils';
import type { KeyValidatorPort } from './keyValidator.port';
import { createAdapterKeyValidator, createFormatKeyValidator } from './keyValidator.port';
import { llmProviderRegistry } from './llmProviderRegistry';
import { logger } from '../logger';
import { errorMessageOf } from '../../utils/errorGuards';

interface VaultCacheEntry {
  apiKey: string;
  expiresAt: number;
}

export class CredentialVaultServiceImpl implements CredentialVaultService {
  private readonly cache = new Map<string, VaultCacheEntry>();

  constructor(private readonly keyValidator: KeyValidatorPort) {}

  async getApiKey(userId: string, provider: string): Promise<string | null> {
    const normalized = normalizeCredentialProvider(provider);
    if (!normalized) return null;

    const cacheKey = vaultCacheKey(userId, normalized);
    const now = Date.now();
    const hit = this.cache.get(cacheKey);
    if (hit) {
      if (hit.expiresAt > now) {
        await this.recordAccess(userId, normalized);
        return hit.apiKey;
      }
      this.cache.delete(cacheKey);
    }

    const config = await LLMConfig.findOne({ userId, provider: normalized });
    if (!config || !config.hasApiKey()) {
      return null;
    }

    let apiKey: string;
    try {
      apiKey = config.getDecryptedApiKey();
    } catch (error) {
      logger.warn('[CredentialVault] decrypt failed', {
        userId,
        provider: normalized,
        reason: errorMessageOf(error),
      });
      return null;
    }
    if (!apiKey) return null;

    this.cache.set(cacheKey, { apiKey, expiresAt: now + VAULT_CACHE_TTL_MS });
    await this.recordAccess(userId, normalized);
    return apiKey;
  }

  invalidate(userId: string, provider: string): void {
    this.cache.delete(vaultCacheKey(userId, provider));
  }

  async recordAccess(userId: string, provider: string, meta?: { tokens?: number }): Promise<void> {
    try {
      const entry = CredentialAccessAuditEntrySchema.parse({
        userId,
        provider,
        at: new Date().toISOString(),
        ...(meta?.tokens !== undefined ? { tokens: meta.tokens } : {}),
      });
      await CredentialAccessAudit.create({
        userId: entry.userId,
        provider: entry.provider,
        at: new Date(entry.at),
        ...(entry.tokens !== undefined ? { tokens: entry.tokens } : {}),
      });
    } catch (error) {
      logger.warn('[CredentialVault] audit write failed', {
        userId,
        provider,
        reason: errorMessageOf(error),
      });
    }
  }

  async setCredential(userId: string, input: CreateCredentialRequest): Promise<CreateCredentialResponse> {
    const provider = normalizeCredentialProvider(input.provider);
    if (!provider) {
      throw new LlmProxyError(LLMProxyErrorCode.INVALID_REQUEST, `Provider inconnu: ${input.provider}`);
    }
    if (!isCloudProvider(provider)) {
      throw new LlmProxyError(
        LLMProxyErrorCode.INVALID_REQUEST,
        'Les providers locaux utilisent un endpoint local sans clé API (voir /api/local-llm-profiles)',
      );
    }

    const existing = await LLMConfig.findOne({ userId, provider });
    const config = existing ?? new LLMConfig({ userId, provider, enabled: true });
    config.setApiKey(input.apiKey);
    await config.save();

    this.invalidate(userId, provider);
    await this.recordAccess(userId, provider);

    return {
      provider,
      hasKey: true,
      maskedHint: buildMaskedHint(credentialProviderKeyPrefix(provider), input.apiKey),
      updatedAt: config.updatedAt.toISOString(),
    };
  }

  async deleteCredential(userId: string, provider: string): Promise<void> {
    const normalized = normalizeCredentialProvider(provider) ?? provider;
    await LLMConfig.deleteOne({ userId, provider: normalized });
    this.invalidate(userId, normalized);
    await this.recordAccess(userId, normalized);
  }

  async testCredential(userId: string, input: TestCredentialRequest): Promise<TestCredentialResponse> {
    const provider = normalizeCredentialProvider(input.provider);
    if (!provider) {
      throw new LlmProxyError(LLMProxyErrorCode.INVALID_REQUEST, `Provider inconnu: ${input.provider}`);
    }

    let apiKey = input.apiKey;
    if (!apiKey) {
      apiKey = (await this.getApiKey(userId, provider)) ?? undefined;
    }
    if (!apiKey) {
      return { valid: false, provider };
    }

    const result = await this.keyValidator.validate(provider, apiKey);
    return {
      valid: result.valid,
      provider,
      maskedHint: buildMaskedHint(credentialProviderKeyPrefix(provider), apiKey),
      ...(result.capabilities && result.capabilities.length > 0 ? { capabilities: result.capabilities } : {}),
    };
  }

  async listStatus(userId: string): Promise<CredentialsStatusResponse> {
    const configs = await LLMConfig.find({ userId }).sort({ provider: 1 });
    const statuses: CredentialStatus[] = [];

    for (const config of configs) {
      const hasKey = config.hasApiKey();
      let maskedHint: string | undefined;
      let isValid: boolean | undefined;
      if (hasKey) {
        const apiKey = await this.getApiKey(userId, config.provider);
        if (apiKey) {
          maskedHint = buildMaskedHint(credentialProviderKeyPrefix(config.provider), apiKey);
          isValid = (await this.keyValidator.validate(config.provider, apiKey)).valid;
        }
      }
      const capabilities = Object.entries(config.capabilities ?? {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([name]) => name);

      statuses.push({
        provider: config.provider,
        hasKey,
        // QA 2026-12-03 : le toggle `enabled` du provider (doc LLMConfig) est exposé au
        // boot front — sans lui, tous les providers apparaissaient OFF dans les paramètres.
        enabled: config.enabled,
        ...(maskedHint !== undefined ? { maskedHint } : {}),
        ...(isValid !== undefined ? { isValid } : {}),
        ...(capabilities.length > 0 ? { capabilities } : {}),
        updatedAt: config.updatedAt.toISOString(),
      });
    }

    return statuses;
  }
}

export function createCredentialVaultService(keyValidator: KeyValidatorPort = createFormatKeyValidator()): CredentialVaultServiceImpl {
  return new CredentialVaultServiceImpl(keyValidator);
}

// US-SEC-03 : le port KeyValidator est branché sur les vrais adapters du registre
// (`adapter.validateKey`, appel réseau léger côté serveur) ; repli format sinon.
export const credentialVaultService = createCredentialVaultService(createAdapterKeyValidator(llmProviderRegistry));
