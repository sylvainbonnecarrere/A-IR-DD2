import { z } from 'zod';

/**
 * Contrat des endpoints credentials du proxy LLM (J8-SEC / US-SEC-00).
 *
 * Write-only côté client : la clé reçue sur TLS est chiffrée AES-256-GCM
 * avant stockage (US-SEC-02) et N'EST JAMAIS renvoyée par aucune route.
 * `maskedHint` = préfixe du provider + 4 derniers caractères max, constant.
 *
 * Contrat (types uniquement) du CredentialVaultService — implémentation en
 * US-SEC-02 : seul service habilité à déchiffrer `LLMConfig`, cache mémoire
 * scopé `userId:provider` TTL 60 s, audit des accès SANS la valeur.
 */

export const CredentialProviderSchema = z.string().min(1);
export type CredentialProvider = z.infer<typeof CredentialProviderSchema>;

/** Valeur de clé telle que reçue sur TLS (jamais loggée, jamais renvoyée). */
export const ApiKeyValueSchema = z
  .string()
  .min(8)
  .max(512)
  // QA 2026-12-03 : une valeur masquée ('…' maskedHint ou '•' repli legacy) renvoyée telle
  // quelle par un client ne doit JAMAIS être stockée comme une vraie clé (elle écraserait la
  // credential réelle dans le vault). Refus 400 explicite, comme sur /api/llm-configs.
  .refine((value) => !value.includes('…') && !value.includes('•'), {
    message: 'Valeur masquée interdite : saisissez la clé réelle (jamais la valeur masquée renvoyée par le serveur)',
  });

/** `maskedHint` : jamais plus de 4 caractères de la clé, préfixe du provider. */
export const MaskedHintSchema = z.string().min(1).max(24);
export type MaskedHint = z.infer<typeof MaskedHintSchema>;

const MASKED_HINT_MAX_TAIL = 4;

/** Construit le maskedHint : `<prefix>…<4 derniers cars>`, jamais plus. */
export function buildMaskedHint(providerPrefix: string, apiKey: string): MaskedHint {
  const tail = apiKey.slice(-MASKED_HINT_MAX_TAIL);
  return `${providerPrefix}…${tail}`;
}

// POST /api/llm/credentials (body) → 201 CreateCredentialResponse
export const CreateCredentialSchema = z.object({
  provider: CredentialProviderSchema,
  apiKey: ApiKeyValueSchema,
  label: z.string().max(120).optional(),
});
export type CreateCredentialRequest = z.infer<typeof CreateCredentialSchema>;

export const CreateCredentialResponseSchema = z.object({
  provider: CredentialProviderSchema,
  hasKey: z.literal(true),
  maskedHint: MaskedHintSchema,
  updatedAt: z.iso.datetime(),
});
export type CreateCredentialResponse = z.infer<typeof CreateCredentialResponseSchema>;

// DELETE /api/llm/credentials/:provider → 204 (purge aussi le cache vault)
export const DeleteCredentialParamsSchema = z.object({
  provider: CredentialProviderSchema,
});

// POST /api/llm/credentials/test (body) → 200 TestCredentialResponse
export const TestCredentialSchema = z.object({
  provider: CredentialProviderSchema,
  apiKey: ApiKeyValueSchema.optional(),
});
export type TestCredentialRequest = z.infer<typeof TestCredentialSchema>;

export const TestCredentialResponseSchema = z.object({
  valid: z.boolean(),
  provider: CredentialProviderSchema,
  maskedHint: MaskedHintSchema.optional(),
  capabilities: z.array(z.string().min(1)).optional(),
});
export type TestCredentialResponse = z.infer<typeof TestCredentialResponseSchema>;

// GET /api/llm/credentials/status → 200 array
export const CredentialStatusSchema = z.object({
  provider: CredentialProviderSchema,
  hasKey: z.boolean(),
  // QA 2026-12-03 : `enabled` (état du toggle provider sur le doc LLMConfig) doit être
  // exposé ici — le boot front fusionne ce statut dans les configs runtime et un
  // `enabled` absent faisait apparaître tous les providers comme désactivés.
  enabled: z.boolean().optional(),
  maskedHint: MaskedHintSchema.optional(),
  isValid: z.boolean().optional(),
  capabilities: z.array(z.string().min(1)).optional(),
  updatedAt: z.iso.datetime().optional(),
});
export type CredentialStatus = z.infer<typeof CredentialStatusSchema>;

export const CredentialsStatusResponseSchema = z.array(CredentialStatusSchema);
export type CredentialsStatusResponse = z.infer<typeof CredentialsStatusResponseSchema>;

// --- Contrat du CredentialVaultService (implémentation US-SEC-02) ---

export const VAULT_CACHE_TTL_MS = 60_000;

/** Clé de cache scopée par user (obligatoire) : `${userId}:${provider}`. */
export function vaultCacheKey(userId: string, provider: string): string {
  return `${userId}:${provider}`;
}

/** Entrée d'audit d'accès : métadonnées uniquement, JAMAIS la valeur de la clé. */
export const CredentialAccessAuditEntrySchema = z.object({
  userId: z.string().min(1),
  provider: CredentialProviderSchema,
  at: z.iso.datetime(),
  tokens: z.number().int().nonnegative().optional(),
});
export type CredentialAccessAuditEntry = z.infer<typeof CredentialAccessAuditEntrySchema>;

export interface CredentialVaultService {
  /** Déchiffre la clé pour (userId, provider) ; null si aucune clé stockée. */
  getApiKey(userId: string, provider: string): Promise<string | null>;
  /** Chiffre (AES-256-GCM) puis stocke ; purge le cache ; ne renvoie jamais la clé. */
  setCredential(userId: string, input: CreateCredentialRequest): Promise<CreateCredentialResponse>;
  /** Supprime la credential + purge le cache vault. */
  deleteCredential(userId: string, provider: string): Promise<void>;
  /** Teste une clé (fournie ou déjà stockée) côté serveur via l'adapter. */
  testCredential(userId: string, input: TestCredentialRequest): Promise<TestCredentialResponse>;
  /** Liste le statut masqué de tous les providers de l'utilisateur. */
  listStatus(userId: string): Promise<CredentialsStatusResponse>;
}
