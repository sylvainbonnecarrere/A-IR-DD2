import { z } from 'zod';

/**
 * Contrat des erreurs du proxy LLM (J8-SEC / US-SEC-00) : codes stables +
 * mapping HTTP. Forme JSON stable :
 * `{ "code": "…", "message": "…", "retryable": bool, "details?": … }`
 * — `details` ne doit JAMAIS contenir de secret (garde-fou de schéma ci-dessous).
 */

export const LLMProxyErrorCode = {
  INVALID_REQUEST: 'INVALID_REQUEST',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  PROVIDER_NOT_CONFIGURED: 'PROVIDER_NOT_CONFIGURED',
  PROVIDER_KEY_INVALID: 'PROVIDER_KEY_INVALID',
  // US-J9-21 : run lancé sur une instance d'agent dont le provider est désactivé
  // (`llm_configs.enabled=false`) ou sans clé vault → erreur métier dédiée 422,
  // jamais 500. Ajout rétrocompatible du contrat (les 9 codes historiques inchangés).
  LLM_NOT_CONFIGURED: 'LLM_NOT_CONFIGURED',
  RATE_LIMITED: 'RATE_LIMITED',
  PROVIDER_UPSTREAM_ERROR: 'PROVIDER_UPSTREAM_ERROR',
  STREAM_ABORTED: 'STREAM_ABORTED',
  CREDENTIALS_ENDPOINT_REMOVED: 'CREDENTIALS_ENDPOINT_REMOVED',
} as const;
export type LLMProxyErrorCode = (typeof LLMProxyErrorCode)[keyof typeof LLMProxyErrorCode];

export const LLM_PROXY_ERROR_CODES = Object.values(LLMProxyErrorCode) as LLMProxyErrorCode[];

/** Mapping HTTP ; `STREAM_ABORTED` n'a pas de statut (chunk `done/aborted` dans le flux). */
export const LLM_PROXY_ERROR_HTTP_STATUS: Readonly<Record<LLMProxyErrorCode, number | null>> = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  PROVIDER_NOT_CONFIGURED: 403,
  PROVIDER_KEY_INVALID: 403,
  LLM_NOT_CONFIGURED: 422,
  RATE_LIMITED: 429,
  PROVIDER_UPSTREAM_ERROR: 502,
  STREAM_ABORTED: null,
  CREDENTIALS_ENDPOINT_REMOVED: 410,
} as const;

export const LLM_PROXY_ERROR_RETRYABLE: Readonly<Record<LLMProxyErrorCode, boolean>> = {
  INVALID_REQUEST: false,
  UNAUTHENTICATED: false,
  FORBIDDEN: false,
  PROVIDER_NOT_CONFIGURED: false,
  PROVIDER_KEY_INVALID: false,
  LLM_NOT_CONFIGURED: false,
  RATE_LIMITED: true,
  PROVIDER_UPSTREAM_ERROR: true,
  STREAM_ABORTED: false,
  CREDENTIALS_ENDPOINT_REMOVED: false,
} as const;

export function httpStatusForErrorCode(code: LLMProxyErrorCode): number | null {
  return LLM_PROXY_ERROR_HTTP_STATUS[code];
}

export function isRetryableErrorCode(code: LLMProxyErrorCode): boolean {
  return LLM_PROXY_ERROR_RETRYABLE[code];
}

const SENSITIVE_DETAIL_KEY_PATTERN = /(api[_-]?key|secret|token|password|authorization|credential)/i;

export const LlmProxyErrorSchema = z
  .object({
    code: z.enum(LLM_PROXY_ERROR_CODES),
    message: z.string(),
    retryable: z.boolean().default(false),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((error, ctx) => {
    if (!error.details) {
      return;
    }
    for (const key of Object.keys(error.details)) {
      if (SENSITIVE_DETAIL_KEY_PATTERN.test(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['details', key],
          message: `Clé de détail interdite (jamais de secret dans une erreur proxy) : ${key}`,
        });
      }
    }
  });
export type LlmProxyErrorPayload = z.infer<typeof LlmProxyErrorSchema>;

export class LlmProxyError extends Error {
  readonly code: LLMProxyErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(code: LLMProxyErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'LlmProxyError';
    this.code = code;
    this.retryable = isRetryableErrorCode(code);
    this.details = details;
  }

  get httpStatus(): number | null {
    return httpStatusForErrorCode(this.code);
  }

  toJSON(): LlmProxyErrorPayload {
    return LlmProxyErrorSchema.parse({
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.details !== undefined ? { details: this.details } : {}),
    });
  }
}

/** Corps 410 renvoyé par les anciens endpoints `get-api-key*` supprimés (US-SEC-02). */
export const CREDENTIALS_ENDPOINT_REMOVED_MIGRATION = 'USE /api/llm/credentials/status + /api/llm/completions';

export function credentialsEndpointRemovedPayload(): LlmProxyErrorPayload {
  return LlmProxyErrorSchema.parse({
    code: LLMProxyErrorCode.CREDENTIALS_ENDPOINT_REMOVED,
    message: 'Les endpoints get-api-key sont supprimés (zero-secret browser)',
    retryable: false,
    details: { migration: CREDENTIALS_ENDPOINT_REMOVED_MIGRATION },
  });
}
