/**
 * utils/localEndpointValidation.ts
 *
 * J8-SEC / US-SEC-06 — règle « modèles locaux » (LMStudio / Ollama) :
 * seuls des endpoints loopback STRICTS sont autorisés en appel direct depuis
 * le navigateur, et SANS aucune clé :
 *   - schéma `http:` ou `https:` uniquement (`file:`, `ws:`, `ftp:`… refusés) ;
 *   - hôte ∈ {`localhost`, `127.0.0.1`, `[::1]`} exactement — pas de sous-domaine
 *     (`localhost.evil.com` KO), pas d'IP équivalente en décimal/hex
 *     (`2130706433`, `0x7f000001` KO), aucune résolution DNS externe ;
 *   - port explicite requis (1–65535, y compris `:80`/`:443` explicites) ;
 *   - aucun credential dans l'URL (`user:pass@host` KO).
 *
 * Pattern SSRF repris de `backend/src/services/urlValidator.ts` (allowlist
 * stricte), appliqué côté client AVANT tout appel local. Le garde-fou CI
 * `scripts/ci/guard-no-provider-fetch.mjs` bloque toute dérive : un provider
 * cloud sans clé ne passe JAMAIS en direct (fuite de prompts).
 */

export const LOCAL_LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'] as const;

export type LocalLoopbackHost = (typeof LOCAL_LOOPBACK_HOSTS)[number];

const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

export interface LocalEndpointValidation {
  valid: boolean;
  reason?: string;
  url?: URL;
}

/**
 * Extrait l'autorité brute (après `schéma://`, avant le premier `/`, `?` ou `#`),
 * débarrassée d'un éventuel userinfo. Retourne null si le schéma est absent.
 */
function extractAuthority(rawInput: string): string | null {
  const authorityMatch = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]*)/.exec(rawInput);
  if (!authorityMatch) return null;
  const authority = authorityMatch[1];
  return authority.slice(authority.lastIndexOf('@') + 1);
}

/**
 * Extrait le port EXPLICIT de l'URL brute (l'API URL normalise `:80`/`:443`
 * en port vide, on veut ici exiger que l'utilisateur l'ait écrit).
 * Retourne null si aucun port explicite ou port hors plage.
 */
function extractExplicitPort(rawInput: string): number | null {
  const hostPort = extractAuthority(rawInput);
  if (hostPort === null) return null;
  const portMatch = hostPort.startsWith('[') ? /^\[[^\]]*\]:(\d+)$/.exec(hostPort) : /^[^:]*:(\d+)$/.exec(hostPort);
  if (!portMatch) return null;
  const port = Number(portMatch[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/**
 * Extrait l'HÔTE BRUT (non normalisé) : l'API URL normalise les IPv4 déguisées
 * (`2130706433`, `0x7f000001` → `127.0.0.1`) et les formes IPv6 longues
 * (`[0:0:0:0:0:0:0:1]` → `[::1]`) — on refuse ces formes pour n'accepter que
 * les trois littéraux loopback exacts.
 */
function extractRawHost(rawInput: string): string | null {
  const hostPort = extractAuthority(rawInput);
  if (hostPort === null) return null;
  if (hostPort.startsWith('[')) {
    const match = /^(\[[^\]]*\])(?::\d+)?$/.exec(hostPort);
    return match ? match[1] : null;
  }
  const match = /^([^:]*)(?::\d+)?$/.exec(hostPort);
  return match ? match[1] : null;
}

/**
 * Valide strictement une URL d'endpoint local (loopback) côté client.
 * Ne fait JAMAIS de résolution DNS : comparaison de chaîne sur le hostname.
 */
export function validateLocalEndpoint(input: string): LocalEndpointValidation {
  if (typeof input !== 'string' || input.trim() === '') {
    return { valid: false, reason: 'Endpoint vide' };
  }

  const raw = input.trim();

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { valid: false, reason: `URL illisible : "${raw}"` };
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    return { valid: false, reason: `Schéma interdit "${url.protocol}" — http(s) uniquement` };
  }

  if (url.username !== '' || url.password !== '') {
    return { valid: false, reason: 'Aucun credential (user:pass@) autorisé sur un endpoint local' };
  }

  // Comparaison sur l'hôte BRUT (pas le hostname normalisé par URL) : refuse
  // les sous-domaines, les IP déguisées (2130706433, 0x7f000001) et les formes
  // IPv6 longues — seuls les trois littéraux loopback exacts sont acceptés.
  const rawHost = (extractRawHost(raw) ?? '').toLowerCase();
  if (!(LOCAL_LOOPBACK_HOSTS as readonly string[]).includes(rawHost)) {
    return {
      valid: false,
      reason: `Hôte "${rawHost}" non autorisé — loopback uniquement (localhost, 127.0.0.1, [::1]) ; sous-domaines, IP déguisées et DNS externe refusés`,
    };
  }

  if (extractExplicitPort(raw) === null) {
    return { valid: false, reason: 'Port explicite requis (ex: http://localhost:11434)' };
  }

  return { valid: true, url };
}

export function isLocalEndpointUrl(input: string): boolean {
  return validateLocalEndpoint(input).valid;
}

/** Lève une Error avec la raison si l'endpoint local est invalide. */
export function assertValidLocalEndpoint(input: string): URL {
  const result = validateLocalEndpoint(input);
  if (!result.valid || !result.url) {
    throw new Error(`Endpoint local invalide — ${result.reason ?? 'URL illisible'} ("${input}")`);
  }
  return result.url;
}

/**
 * URL normalisée prête pour un appel direct : credential retiré (déjà refusé
 * à la validation), search/hash retirés. Retourne null si invalide.
 */
export function normalizeLocalEndpoint(input: string): string | null {
  const result = validateLocalEndpoint(input);
  if (!result.valid || !result.url) return null;
  const url = result.url;
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  const path = url.pathname === '/' ? '' : url.pathname;
  return `${url.origin}${path}`;
}

export interface LocalEndpointLike {
  endpoint: string;
  isLocalEndpoint?: boolean;
}

/**
 * US-SEC-06 : seuls les profils marqués `isLocalEndpoint === true` ET portant
 * une URL loopback valide peuvent passer en direct navigateur. Tout le reste
 * (provider cloud sans clé, endpoint non loopback, profil non marqué) est
 * refusé — jamais d'appel direct hors loopback (fuite de prompts).
 */
export function canUseDirectLocalEndpoint(profile: LocalEndpointLike | null | undefined): boolean {
  if (!profile) return false;
  return profile.isLocalEndpoint === true && isLocalEndpointUrl(profile.endpoint);
}

/** Raison de rejet d'un endpoint local (null si valide) — pour messages UI. */
export function localEndpointRejectionReason(input: string): string | null {
  const result = validateLocalEndpoint(input);
  return result.valid ? null : (result.reason ?? 'URL illisible');
}
