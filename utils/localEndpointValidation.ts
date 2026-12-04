/**
 * utils/localEndpointValidation.ts
 *
 * J8-SEC / US-SEC-06 — règle « modèles locaux » (LMStudio / Ollama), assouplie
 * par US-J9-19 (option A validée 2026-12-04) : seuls des endpoints LOCAUX sont
 * autorisés en appel direct depuis le navigateur, et SANS aucune clé :
 *   - schéma `http:` ou `https:` uniquement (`file:`, `ws:`, `ftp:`… refusés) ;
 *   - hôte = `localhost` OU **IP littérale privée/loopback** (`127/8`, `10/8`,
 *     `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`, `fe80::/10`)
 *     OU hostname de l'allowlist publique `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS`
 *     (ex. `ollama.lan`) — parsing STRICT : pas de sous-domaine
 *     (`localhost.evil.com` KO), pas d'IP déguisée (`2130706433`, `0x7f000001`,
 *     `0177.0.0.1` KO), pas de forme IPv6 longue (`[0:0:0:0:0:0:0:1]` KO),
 *     aucune résolution DNS externe côté client (DNS rebinding) ;
 *   - port explicite requis (1–65535, y compris `:80`/`:443` explicites) ;
 *   - aucun credential dans l'URL (`user:pass@host` KO).
 *
 * Amendement US-SEC-06 documenté (Guides/Features/SECURITE/README.md §5) : le
 * navigateur peut joindre le **LAN de l'utilisateur** (but recherché :
 * NAS/serveur Ollama) ; les IP **publiques** restent refusées (SSRF externe
 * bloquée). Aucun secret n'est transmis (appels locaux sans clé).
 *
 * Pattern SSRF repris de `backend/src/services/urlValidator.ts` (allowlist
 * stricte), appliqué côté client AVANT tout appel local. Le garde-fou CI
 * `scripts/ci/guard-no-provider-fetch.mjs` bloque toute dérive : un provider
 * cloud sans clé ne passe JAMAIS en direct (fuite de prompts).
 */

/**
 * Allowlist PUBLIQUE (jamais un secret) de hostnames locaux, injectée au build
 * par `define` dans `vite.config.ts` depuis `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS`
 * (documentée dans `.env.example`). Sous Jest (CJS, pas de `define`), repli
 * sur `process.env.VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` (tests uniquement).
 */
declare const __LOCAL_ENDPOINT_ALLOWED_HOSTS__: string | undefined;

export const LOCAL_LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'] as const;

export type LocalLoopbackHost = (typeof LOCAL_LOOPBACK_HOSTS)[number];

const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/** Bornes de l'allowlist : taille et nombre d'entrées bornés (anti abus). */
const MAX_ALLOWED_HOSTS = 32;
const MAX_HOSTNAME_LENGTH = 253;
const HOSTNAME_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export interface LocalEndpointValidation {
  valid: boolean;
  reason?: string;
  url?: URL;
}

/**
 * Parse l'allowlist brute (`"ollama.lan, lmstudio.lan"`) : trim, minuscules,
 * dédoublonnage, validation de chaque hostname (labels RFC 1123), bornes
 * (≤ 32 entrées, ≤ 253 cars/entrée). Entrées invalides ignorées.
 */
export function parseAllowedLocalHosts(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const host = part.trim().toLowerCase().replace(/\.$/, '');
    if (!host || seen.has(host) || seen.size >= MAX_ALLOWED_HOSTS) continue;
    if (host.length > MAX_HOSTNAME_LENGTH) continue;
    const labels = host.split('.');
    if (!labels.every((label) => HOSTNAME_LABEL_RE.test(label))) continue;
    seen.add(host);
  }
  return [...seen];
}

/** Repli Jest (CJS, pas de `define`) — ligne guardée `typeof process` (gate anti-secret-bundle). */
function readJestAllowlistEnv(): string | undefined {
  return typeof process !== 'undefined' ? process.env.VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS : undefined;
}

/** Allowlist effective : `define` Vite en prod, `process.env` sous Jest. */
export function getAllowedLocalHosts(): string[] {
  const raw = typeof __LOCAL_ENDPOINT_ALLOWED_HOSTS__ !== 'undefined' ? __LOCAL_ENDPOINT_ALLOWED_HOSTS__ : readJestAllowlistEnv();
  return parseAllowedLocalHosts(raw);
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
 * (`[0:0:0:0:0:0:0:1]` → `[::1]`) — on refuse ces formes en ne travaillant que
 * sur la chaîne brute saisie.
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
 * IPv4 STRICT : exactement 4 octets décimaux 0–255, sans zéro initial
 * (`0177.0.0.1` refusé — forme octale déguisée). Les formes décimal/hex
 * (`2130706433`, `0x7f000001`) ne sont pas des dotted-quads → refusées.
 */
function isStrictDottedQuadIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
    return Number(part) <= 255;
  });
}

/** Plages IPv4 autorisées : 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16. */
export function isPrivateOrLoopbackIPv4(host: string): boolean {
  if (!isStrictDottedQuadIPv4(host)) return false;
  const [a, b] = host.split('.').map(Number);
  if (a === 127 || a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

/**
 * IPv6 STRICT : forme compressée canonique exigée (exactement un `::`) — les
 * formes longues (`0:0:0:0:0:0:0:1`, `fe80:0:0:0:0:0:0:1`) sont refusées ;
 * pas d'identifiant de zone (`%eth0`). Retourne les 8 groupes 16 bits ou null.
 */
function parseStrictCompressedIPv6(inner: string): number[] | null {
  if (inner.includes('%')) return null;
  const halves = inner.split('::');
  if (halves.length !== 2) return null;
  const head = halves[0] === '' ? [] : halves[0].split(':');
  const tail = halves[1] === '' ? [] : halves[1].split(':');
  const groups = [...head, ...tail];
  if (groups.length > 7) return null;
  if (!groups.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group))) return null;
  const zeros = new Array(8 - groups.length).fill(0);
  return [...head, ...zeros, ...tail].map((group) => parseInt(group, 16));
}

/** Plages IPv6 autorisées : `::1`, `fc00::/7` (ULA), `fe80::/10` (link-local). */
export function isPrivateOrLoopbackIPv6(bracketedHost: string): boolean {
  if (!bracketedHost.startsWith('[') || !bracketedHost.endsWith(']')) return false;
  const groups = parseStrictCompressedIPv6(bracketedHost.slice(1, -1));
  if (!groups) return false;
  const first = groups[0]; // premier groupe 16 bits = 2 premiers octets
  if (groups.every((group, index) => (index === 7 ? group === 1 : group === 0))) return true; // ::1
  const firstByte = first >> 8;
  const secondByte = first & 0xff;
  if (firstByte === 0xfc || firstByte === 0xfd) return true; // fc00::/7 (ULA)
  if (firstByte === 0xfe && secondByte >= 0x80 && secondByte <= 0xbf) return true; // fe80::/10 (link-local)
  return false;
}

/** Hôte local autorisé : localhost, IP littérale privée/loopback, ou allowlist. */
export function isAllowedLocalHost(rawHost: string, allowedHosts: readonly string[] = getAllowedLocalHosts()): boolean {
  const host = rawHost.toLowerCase();
  if (host === 'localhost') return true;
  if (isPrivateOrLoopbackIPv4(host)) return true;
  if (host.startsWith('[') && isPrivateOrLoopbackIPv6(host)) return true;
  return allowedHosts.includes(host);
}

/**
 * Valide strictement une URL d'endpoint local (loopback ou LAN privé) côté
 * client. Ne fait JAMAIS de résolution DNS : comparaison de chaîne sur l'hôte.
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
  // les sous-domaines, les IP déguisées (2130706433, 0x7f000001, 0177.0.0.1),
  // les formes IPv6 longues et tout hostname hors allowlist (pas de DNS
  // client → pas de DNS rebinding).
  const rawHost = (extractRawHost(raw) ?? '').toLowerCase();
  if (!isAllowedLocalHost(rawHost)) {
    return {
      valid: false,
      reason: `Hôte "${rawHost}" non autorisé — loopback, IP privée littérale (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10) ou hostname de l'allowlist uniquement ; sous-domaines, IP déguisées, IP publiques et DNS externe refusés`,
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
 * une URL locale valide (loopback/LAN privé) peuvent passer en direct navigateur.
 * Tout le reste (provider cloud sans clé, endpoint public, profil non marqué)
 * est refusé — jamais d'appel direct hors local (fuite de prompts).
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
