import { describe, expect, it } from '@jest/globals';

import {
  LLM_PROXY_ERROR_CODES,
  LLM_PROXY_ERROR_HTTP_STATUS,
  LLM_PROXY_ERROR_RETRYABLE,
  LLMProxyErrorCode,
  LlmProxyError,
  LlmProxyErrorSchema,
  credentialsEndpointRemovedPayload,
  httpStatusForErrorCode,
  isRetryableErrorCode,
} from '../llmProxyErrors';

describe("Codes d'erreur stables + mapping HTTP (spec §4)", () => {
  it('couvre exactement les 10 codes du contrat (US-J9-21 : + LLM_NOT_CONFIGURED)', () => {
    expect([...LLM_PROXY_ERROR_CODES].sort()).toEqual(
      [
        'INVALID_REQUEST',
        'UNAUTHENTICATED',
        'FORBIDDEN',
        'PROVIDER_NOT_CONFIGURED',
        'PROVIDER_KEY_INVALID',
        'LLM_NOT_CONFIGURED',
        'RATE_LIMITED',
        'PROVIDER_UPSTREAM_ERROR',
        'STREAM_ABORTED',
        'CREDENTIALS_ENDPOINT_REMOVED',
      ].sort(),
    );
  });

  it('mappe chaque code vers le statut HTTP attendu', () => {
    expect(httpStatusForErrorCode('INVALID_REQUEST')).toBe(400);
    expect(httpStatusForErrorCode('UNAUTHENTICATED')).toBe(401);
    expect(httpStatusForErrorCode('FORBIDDEN')).toBe(403);
    expect(httpStatusForErrorCode('PROVIDER_NOT_CONFIGURED')).toBe(403);
    expect(httpStatusForErrorCode('PROVIDER_KEY_INVALID')).toBe(403);
    expect(httpStatusForErrorCode('LLM_NOT_CONFIGURED')).toBe(422);
    expect(httpStatusForErrorCode('RATE_LIMITED')).toBe(429);
    expect(httpStatusForErrorCode('PROVIDER_UPSTREAM_ERROR')).toBe(502);
    expect(httpStatusForErrorCode('STREAM_ABORTED')).toBeNull();
    expect(httpStatusForErrorCode('CREDENTIALS_ENDPOINT_REMOVED')).toBe(410);
  });

  it('seuls RATE_LIMITED et PROVIDER_UPSTREAM_ERROR sont retryable (LLM_NOT_CONFIGURED non retryable)', () => {
    for (const code of LLM_PROXY_ERROR_CODES) {
      const expected = code === 'RATE_LIMITED' || code === 'PROVIDER_UPSTREAM_ERROR';
      expect(isRetryableErrorCode(code)).toBe(expected);
      expect(LLM_PROXY_ERROR_RETRYABLE[code]).toBe(expected);
      expect(LLM_PROXY_ERROR_HTTP_STATUS[code]).not.toBeUndefined();
    }
    expect(isRetryableErrorCode('LLM_NOT_CONFIGURED')).toBe(false);
  });
});

describe('LlmProxyErrorSchema (forme JSON stable)', () => {
  it('accepte la forme stable et applique retryable par défaut', () => {
    const result = LlmProxyErrorSchema.safeParse({ code: 'RATE_LIMITED', message: 'trop de requêtes' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.retryable).toBe(false);
    }
  });

  it('rejette un code inconnu', () => {
    expect(LlmProxyErrorSchema.safeParse({ code: 'UNKNOWN_CODE', message: 'm' }).success).toBe(false);
  });

  it('ZERO-SECRET : interdit toute clé de détail portant un secret', () => {
    expect(LlmProxyErrorSchema.safeParse({ code: 'INVALID_REQUEST', message: 'm', details: { apiKey: 'sk-fake-1234' } }).success).toBe(
      false,
    );
    expect(LlmProxyErrorSchema.safeParse({ code: 'INVALID_REQUEST', message: 'm', details: { token: 'x' } }).success).toBe(false);
    expect(LlmProxyErrorSchema.safeParse({ code: 'INVALID_REQUEST', message: 'm', details: { field: 'provider' } }).success).toBe(true);
  });
});

describe('LlmProxyError (classe)', () => {
  it('porte code, statut HTTP et retryable, et se sérialise selon le contrat', () => {
    const error = new LlmProxyError(LLMProxyErrorCode.PROVIDER_UPSTREAM_ERROR, 'upstream down');
    expect(error.httpStatus).toBe(502);
    expect(error.retryable).toBe(true);
    expect(LlmProxyErrorSchema.safeParse(error.toJSON()).success).toBe(true);
    expect(error.toJSON()).toEqual({
      code: 'PROVIDER_UPSTREAM_ERROR',
      message: 'upstream down',
      retryable: true,
    });
  });

  it("STREAM_ABORTED n'a pas de statut HTTP (chunk done/aborted dans le flux)", () => {
    const error = new LlmProxyError(LLMProxyErrorCode.STREAM_ABORTED, 'client a coupé');
    expect(error.httpStatus).toBeNull();
    expect(error.retryable).toBe(false);
  });

  it('le payload 410 CREDENTIALS_ENDPOINT_REMOVED embarque la migration', () => {
    const payload = credentialsEndpointRemovedPayload();
    expect(payload.code).toBe('CREDENTIALS_ENDPOINT_REMOVED');
    expect(payload.details).toEqual({ migration: 'USE /api/llm/credentials/status + /api/llm/completions' });
    expect(httpStatusForErrorCode(payload.code)).toBe(410);
  });
});
