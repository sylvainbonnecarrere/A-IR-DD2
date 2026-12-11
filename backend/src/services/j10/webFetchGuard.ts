import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isBlockedIpAddress, isIpAddress, isPrivateOrLoopbackIPv4, isPrivateOrLoopbackIPv6, validateUrl } from '../urlValidator';

/**
 * Garde-fous web_fetch AU NIVEAU RUN (US-J10-06, Phase 3 — ARC-1 #8/#11 + audit) :
 *
 * - allowlist d'hôtes par run, résolue depuis le snapshot de release
 *   (`networkPolicy.webFetchAllowlist`) pour un run de release, ou depuis la
 *   config du run (`allowedHosts` du payload de job, renseignée à la création
 *   du run interactif) — SANS allowlist, `web_fetch` est refusé
 *   (`WEB_FETCH_NOT_ALLOWED`, exposé en HTTP 422 côté route replay) ;
 * - `validateUrl` (https uniquement, aucune IP littérale) + allowlist (correspondance
 *   exacte sur le hostname) + blocage des IP privées/loopback (défense en profondeur
 *   réseau, formes littérales) ;
 * - résultat BORNÉ : taille max `MAX_WEB_FETCH_BYTES`, content-type allowlisté,
 *   timeout, redirections re-validées une par une (jamais de redirect vers un
 *   hôte hors allowlist) — le résultat est persisté comme artefact RunWorkspace,
 *   jamais de chemin absolu exposé.
 *
 * Échoue toujours fermé (fail closed) : toute entrée d'allowlist invalide fait
 * échouer la normalisation, toute URL hors allowlist est refusée avant tout
 * appel réseau.
 */

export const WEB_FETCH_NOT_ALLOWED = 'WEB_FETCH_NOT_ALLOWED' as const;
export const WEB_FETCH_URL_BLOCKED = 'WEB_FETCH_URL_BLOCKED' as const;
export const WEB_FETCH_HTTP_ERROR = 'WEB_FETCH_HTTP_ERROR' as const;

export const MAX_WEB_FETCH_ALLOWED_HOSTS = 32;
export const MAX_WEB_FETCH_BYTES = 512 * 1024;
export const WEB_FETCH_TIMEOUT_MS = 10_000;
export const WEB_FETCH_MAX_REDIRECTS = 5;

const MAX_HOSTNAME_LENGTH = 253;
const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

const WEB_FETCH_CONTENT_TYPE_PREFIXES = ['text/', 'application/json', 'application/xml', 'application/xhtml'];
const WEB_FETCH_CONTENT_TYPE_SUFFIXES = ['+json', '+xml'];

export class WebFetchGuardError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'WebFetchGuardError';
    this.code = code;
  }
}

export function isWebFetchGuardError(error: unknown): error is WebFetchGuardError {
  return error instanceof WebFetchGuardError;
}

export function isAllowedWebFetchContentType(contentType: string): boolean {
  const ct = contentType.split(';')[0].trim().toLowerCase();
  if (!ct) return false;
  return (
    WEB_FETCH_CONTENT_TYPE_PREFIXES.some((prefix) => ct.startsWith(prefix)) ||
    WEB_FETCH_CONTENT_TYPE_SUFFIXES.some((suffix) => ct.endsWith(suffix))
  );
}

/**
 * Normalise une entrée d'allowlist : hostname nu (`example.com`) ou origine
 * https (`https://example.com`, sans path/query/credential). Retourne le hostname
 * en minuscules. Toute entrée invalide (IP littérale, schéma non-https, path,
 * credential, label invalide) est rejetée — fail closed.
 */
export function normalizeAllowedHostEntry(entry: string): string {
  if (typeof entry !== 'string') throw new WebFetchGuardError(WEB_FETCH_NOT_ALLOWED, "Entrée d'allowlist non chaîne");
  let host = entry.trim().toLowerCase();
  if (/^https:\/\//i.test(host)) {
    let parsed: URL;
    try {
      parsed = new URL(host);
    } catch {
      throw new WebFetchGuardError(WEB_FETCH_NOT_ALLOWED, `Origine allowlist illisible: "${entry}"`);
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw new WebFetchGuardError(WEB_FETCH_NOT_ALLOWED, "Credential interdit dans une entrée d'allowlist");
    }
    if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
      throw new WebFetchGuardError(WEB_FETCH_NOT_ALLOWED, "Une entrée d'allowlist doit être un hostname ou une origine https sans chemin");
    }
    host = parsed.hostname.toLowerCase();
  }
  host = host.replace(/\.$/, '');
  if (host.startsWith('[') || isIpAddress(host) || isPrivateOrLoopbackIPv4(host) || isPrivateOrLoopbackIPv6(host)) {
    throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, `IP littérale interdite dans l'allowlist: "${entry}"`);
  }
  if (host.length > MAX_HOSTNAME_LENGTH || !HOSTNAME_RE.test(host)) {
    throw new WebFetchGuardError(WEB_FETCH_NOT_ALLOWED, `Hostname d'allowlist invalide: "${entry}"`);
  }
  return host;
}

/** Normalise + déduplique + borne (≤ MAX_WEB_FETCH_ALLOWED_HOSTS) une allowlist. */
export function normalizeWebFetchAllowedHosts(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    const host = normalizeAllowedHostEntry(entry);
    if (seen.has(host) || seen.size >= MAX_WEB_FETCH_ALLOWED_HOSTS) continue;
    seen.add(host);
  }
  return [...seen];
}

/**
 * Résolution de l'allowlist d'un run : le snapshot de release est autoritaire
 * pour un run de release (`releaseId`), sinon la config du run (payload de job)
 * s'applique. Toute erreur de normalisation fail closed (allowlist vide).
 */
export function resolveRunAllowedHosts(
  releaseAllowlist: readonly string[] | null,
  runConfigAllowlist: readonly string[],
  hasRelease: boolean,
): string[] {
  const source = hasRelease ? (releaseAllowlist ?? []) : runConfigAllowlist;
  try {
    return normalizeWebFetchAllowedHosts(source);
  } catch {
    return [];
  }
}

export type WebFetchUrlCheck =
  { ok: true } | { ok: false; code: typeof WEB_FETCH_NOT_ALLOWED | typeof WEB_FETCH_URL_BLOCKED; reason: string };

/**
 * Vérifie qu'une URL est autorisée par l'allowlist du run AVANT tout appel
 * réseau : allowlist vide → `WEB_FETCH_NOT_ALLOWED` ; schéma/IP/loopback
 * bloqués par `validateUrl` + contrôle IP privée/loopback → `WEB_FETCH_URL_BLOCKED` ;
 * hostname hors allowlist → `WEB_FETCH_NOT_ALLOWED`. Correspondance exacte sur
 * le hostname (pas de sous-domaine implicite).
 */
export function checkWebFetchUrl(url: string, allowedHosts: readonly string[]): WebFetchUrlCheck {
  if (allowedHosts.length === 0) {
    return {
      ok: false,
      code: WEB_FETCH_NOT_ALLOWED,
      reason: 'Aucune allowlist web_fetch configurée pour ce run (422 WEB_FETCH_NOT_ALLOWED)',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, code: WEB_FETCH_URL_BLOCKED, reason: `URL illisible: "${url}"` };
  }
  try {
    validateUrl(url);
  } catch (error) {
    return { ok: false, code: WEB_FETCH_URL_BLOCKED, reason: error instanceof Error ? error.message : String(error) };
  }
  const host = parsed.hostname.toLowerCase();
  if (isIpAddress(host) || isPrivateOrLoopbackIPv4(host) || isPrivateOrLoopbackIPv6(host)) {
    return { ok: false, code: WEB_FETCH_URL_BLOCKED, reason: `IP privée/loopback bloquée (réseau): ${host}` };
  }
  if (!allowedHosts.includes(host)) {
    return { ok: false, code: WEB_FETCH_NOT_ALLOWED, reason: `Hôte "${host}" hors de l'allowlist du run` };
  }
  return { ok: true };
}

export interface BoundedWebFetchResult {
  status: number;
  finalUrl: string;
  contentType: string;
  data: Buffer;
  truncated: boolean;
}

/**
 * US-J10-21 (C5) : résolution DNS du hostname (toutes les IP) + validation de
 * chaque IP (jamais privée/loopback/link-local — `isBlockedIpAddress`, fail
 * closed) → IP épinglée. Anti DNS-rebinding : la connexion réseau part vers
 * l'IP épinglée validée, jamais vers une re-résolution au moment du connect.
 */
export async function resolvePinnedAddress(hostname: string): Promise<{ address: string; family: number }> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLiteralIp = isIpAddress(host) || host.includes(':');
  if (isLiteralIp && (isPrivateOrLoopbackIPv4(host) || isPrivateOrLoopbackIPv6(`[${host}]`) || isBlockedIpAddress(host))) {
    throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, `IP littérale bloquée: ${host}`);
  }
  let records: { address: string; family: number }[];
  try {
    records = await dnsLookup(host, { all: true, verbatim: true });
  } catch (error) {
    throw new WebFetchGuardError(
      WEB_FETCH_URL_BLOCKED,
      `résolution DNS échouée pour "${host}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const allowed = records.filter((record) => !isBlockedIpAddress(record.address));
  if (allowed.length === 0) {
    throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, `toutes les IP résolues pour "${host}" sont bloquées (privée/loopback/link-local)`);
  }
  return allowed[0];
}

/** Lookup custom node:https : connecte vers l'IP épinglée (SNI/Host d'origine conservés). */
function pinnedLookup(pinned: { address: string; family: number }) {
  return (
    _hostname: string,
    _options: unknown,
    callback: (err: Error | null, address: string | { address: string; family: number }[], family?: number) => void,
  ) => {
    callback(null, [{ address: pinned.address, family: pinned.family }]);
  };
}

/** Port fetch borné, injectable en test (compteur d'appels réseau). */
export type WebFetchPort = (url: string, signal: AbortSignal) => Promise<BoundedWebFetchResult>;

/** Port de résolution DNS + épinglage IP (défaut : `resolvePinnedAddress`). */
export type ResolveAddressPort = (hostname: string) => Promise<{ address: string; family: number }>;

/** Port HTTP brut (un saut) — default : `httpsGetPinned` (IP épinglée, SNI/Host d'origine). */
export type HttpGetPort = (
  url: string,
  pinned: { address: string; family: number },
  signal: AbortSignal,
  timeoutMs: number,
) => Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: import('node:stream').Readable }>;

/**
 * US-J10-21 (C5) : un saut HTTP via node:https avec DNS RÉSOLU + IP ÉPINGLÉE —
 * `resolvePinnedAddress` (dns.lookup all + validation `isBlockedIpAddress`) puis
 * connexion vers l'IP épinglée via un `lookup` custom (SNI `servername` et
 * en-tête `Host` d'origine conservés, anti DNS-rebinding).
 */
function httpsGetPinned(
  url: string,
  pinned: { address: string; family: number },
  signal: AbortSignal,
  timeoutMs: number,
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: import('node:stream').Readable }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    const req = httpsRequest(
      {
        protocol: parsed.protocol,
        hostname: pinned.address,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        servername: host,
        headers: { Host: parsed.host, Accept: 'text/*, application/json, application/xml, application/xhtml+xml' },
        lookup: pinnedLookup(pinned),
        timeout: timeoutMs,
      },
      (res) => {
        const headers: Record<string, string | string[] | undefined> = {};
        for (const [key, value] of Object.entries(res.headers)) headers[key] = value;
        resolve({ status: res.statusCode ?? 0, headers, body: res });
      },
    );
    req.on('timeout', () => req.destroy(new Error(`timeout après ${timeoutMs} ms`)));
    req.on('error', reject);
    const onAbort = () => req.destroy(new Error('abort'));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    req.end();
  });
}

async function readBoundedStream(body: import('node:stream').Readable, maxBytes: number): Promise<{ data: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let received = 0;
  let truncated = false;
  for await (const chunk of body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    received += buf.length;
    if (received > maxBytes) {
      truncated = true;
      chunks.push(buf.subarray(0, Math.max(0, maxBytes - (received - buf.length))));
      break;
    }
    chunks.push(buf);
  }
  return { data: Buffer.concat(chunks), truncated };
}

/**
 * Fetch réel borné par défaut : redirections suivies MANUELLEMENT, chaque saut
 * re-validé contre l'allowlist ET re-résolu/re-épinglé (jamais de redirect vers
 * un hôte hors allowlist ou une IP privée/loopback), content-type allowlisté,
 * octets plafonnés à `maxBytes` (truncated=true au-delà), timeout `timeoutMs`.
 */
export function createDefaultWebFetcher(
  allowedHosts: readonly string[],
  options?: {
    maxBytes?: number;
    timeoutMs?: number;
    maxRedirects?: number;
    /** Ports injectables en test (défaut : DNS réel épinglé + node:https). */
    resolveAddress?: ResolveAddressPort;
    httpGet?: HttpGetPort;
  },
): WebFetchPort {
  const maxBytes = options?.maxBytes ?? MAX_WEB_FETCH_BYTES;
  const timeoutMs = options?.timeoutMs ?? WEB_FETCH_TIMEOUT_MS;
  const maxRedirects = options?.maxRedirects ?? WEB_FETCH_MAX_REDIRECTS;
  const resolveAddress = options?.resolveAddress ?? resolvePinnedAddress;
  const httpGet = options?.httpGet ?? httpsGetPinned;
  return async (initialUrl: string, signal: AbortSignal): Promise<BoundedWebFetchResult> => {
    let current = initialUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const check = checkWebFetchUrl(current, allowedHosts);
      if (!check.ok) throw new WebFetchGuardError(check.code, check.reason);
      // US-J10-21 (C5) : DNS résolu + IP épinglée AVANT la connexion (anti rebinding).
      const pinned = await resolveAddress(new URL(current).hostname);
      const res = await httpGet(current, pinned, signal, timeoutMs);
      const header = (name: string): string | undefined => {
        const value = res.headers[name.toLowerCase()];
        return Array.isArray(value) ? value[0] : value;
      };
      if (res.status >= 300 && res.status < 400) {
        const location = header('location');
        if (!location) throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, 'Redirection sans en-tête Location');
        current = new URL(location, current).toString();
        continue;
      }
      const contentType = (header('content-type') ?? 'application/octet-stream').split(';')[0].trim().toLowerCase();
      if (!isAllowedWebFetchContentType(contentType)) {
        throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, `Content-type non autorisé: "${contentType}"`);
      }
      const { data, truncated } = await readBoundedStream(res.body, maxBytes);
      return { status: res.status, finalUrl: current, contentType, data, truncated };
    }
    throw new WebFetchGuardError(WEB_FETCH_URL_BLOCKED, `Trop de redirections (> ${maxRedirects})`);
  };
}
