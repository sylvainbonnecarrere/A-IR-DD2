/**
 * @file upstreamHttpError.ts
 * @description Erreur HTTP remontée par un provider amont (J8-SEC / US-SEC-03).
 * Transporte UNIQUEMENT le statut + le message du fournisseur (jamais la clé :
 * le message provient du corps d'erreur du provider, qui ne contient pas la clé).
 * Le `LLMOrchestrationProxy` mappe ce statut vers les codes stables du contrat
 * (`llmProxyErrors.ts`) : 401 → PROVIDER_KEY_INVALID, 429 → RATE_LIMITED,
 * 5xx et divers → PROVIDER_UPSTREAM_ERROR.
 */
export class UpstreamHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'UpstreamHttpError';
    this.status = status;
  }
}
