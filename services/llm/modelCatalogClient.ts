/**
 * Client front du catalogue de modèles (J9-LLM / US-J9-02 + US-J9-08) :
 * `GET /api/llm/models` (requireAuth, scoping userId) — consomme le catalogue hybride
 * servi par le backend (registre curaté + découverte dynamique via le vault).
 *
 * RÈGLE ZERO-SECRET (J8-SEC) : seul le JWT de session est envoyé (Bearer), aucune clé
 * API côté client ; la réponse ne contient que des descripteurs de capacités + alias.
 */

import { buildBackendUrl } from '../../config/api.config';
import { readStoredAuthDataForSession, refreshStoredSessionAccessToken } from '../../utils/authSessionService';
import { isBackendDown } from '../../utils/backendReachability';
import type { ModelCatalogResponse } from '../../types/llm/modelCatalog.types';

export class ModelCatalogClientError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ModelCatalogClientError';
    this.status = status;
  }
}

interface FetchCatalogOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

function authHeader(): Record<string, string> {
  const authData = readStoredAuthDataForSession();
  return authData?.accessToken ? { Authorization: `Bearer ${authData.accessToken}` } : {};
}

/** Un seul refresh de token de session, puis reprise unique (jamais de retry infini). */
async function refreshSessionOnce(): Promise<boolean> {
  try {
    await refreshStoredSessionAccessToken();
  } catch {
    return false;
  }
  return !!readStoredAuthDataForSession()?.accessToken;
}

function isCatalogResponse(value: unknown): value is ModelCatalogResponse {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.models) && Array.isArray(record.aliases) && typeof record.generatedAt === 'string';
}

/**
 * Récupère le catalogue de modèles de l'utilisateur courant.
 * Lève `ModelCatalogClientError` (avec `status`) si la réponse est invalide.
 */
export async function fetchModelCatalog(options: FetchCatalogOptions = {}): Promise<ModelCatalogResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;

  // QA 2026-12-08 (wave 6) : en mode invité (pas de session) ou backend down, AUCUNE requête
  // vers /api/llm/models (requireAuth -> 401 logué en console navigateur). On retourne un
  // catalogue vide : le front retombe sur ses replis (profils locaux détectés, profil inferred).
  if (!readStoredAuthDataForSession()?.accessToken || isBackendDown()) {
    return { models: [], aliases: [], generatedAt: new Date(0).toISOString() };
  }

  const doFetch = () =>
    fetchImpl(buildBackendUrl('/api/llm/models'), {
      method: 'GET',
      headers: { Accept: 'application/json', ...authHeader() },
      signal: options.signal,
    });

  let response = await doFetch();
  if (response.status === 401) {
    const refreshed = await refreshSessionOnce();
    if (refreshed) {
      response = await doFetch();
    }
  }
  if (!response.ok) {
    throw new ModelCatalogClientError(`Catalogue indisponible (HTTP ${response.status})`, response.status);
  }

  const body: unknown = await response.json();
  if (!isCatalogResponse(body)) {
    throw new ModelCatalogClientError('Réponse catalogue invalide (contrat ModelCatalogResponse non satisfait)', response.status);
  }
  return body;
}
