import { asErrorShape } from '../utils/errorGuards';

const INTERNAL_HOSTS = ['127.0.0.1', 'localhost'];

export function isIpAddress(host: string): boolean {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host);
}

/**
 * US-J9-19 (option A, 2026-12-04) — politique « endpoints locaux » côté serveur,
 * miroir de `utils/localEndpointValidation.ts` (front) : loopback + IP
 * littérales privées + allowlist de hostnames. Les IP PUBLIQUES restent
 * refusées ici (SSRF externe bloquée) — et `validateUrl` ci-dessous, garde-fou
 * SSRF du web_fetch, continue de bloquer TOUTES les IP littérales.
 *
 * Plages : 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7,
 * fe80::/10. Parsing strict : formes déguisées refusées (IPv4 décimal/hex/octal
 * `2130706433`/`0x7f000001`/`0177.0.0.1`, formes IPv6 longues, zone `%eth0`).
 */

/** IPv4 STRICT : 4 octets décimaux 0–255, sans zéro initial (forme octale KO). */
export function isStrictDottedQuadIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
    return Number(part) <= 255;
  });
}

/** Plages IPv4 privées/loopback littérales : 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16. */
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
 * IPv6 STRICT : forme compressée canonique exigée (exactement un `::`) — formes
 * longues refusées ; pas de zone (`%`). Retourne les 8 groupes 16 bits ou null.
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

/** Plages IPv6 privées/loopback : `::1`, `fc00::/7` (ULA), `fe80::/10` (link-local). */
export function isPrivateOrLoopbackIPv6(bracketedHost: string): boolean {
  if (!bracketedHost.startsWith('[') || !bracketedHost.endsWith(']')) return false;
  const groups = parseStrictCompressedIPv6(bracketedHost.slice(1, -1));
  if (!groups) return false;
  const first = groups[0];
  if (groups.every((group, index) => (index === 7 ? group === 1 : group === 0))) return true; // ::1
  const firstByte = first >> 8;
  const secondByte = first & 0xff;
  if (firstByte === 0xfc || firstByte === 0xfd) return true; // fc00::/7
  if (firstByte === 0xfe && secondByte >= 0x80 && secondByte <= 0xbf) return true; // fe80::/10
  return false;
}

const MAX_ALLOWED_HOSTS = 32;
const MAX_HOSTNAME_LENGTH = 253;
const HOSTNAME_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Allowlist serveur de hostnames locaux (`LOCAL_ENDPOINT_ALLOWED_HOSTS`, ex.
 * `ollama.lan,lmstudio.lan`) — NON secrète, documentée dans backend/.env.example.
 * Bornes : ≤ 32 entrées, ≤ 253 cars, labels RFC 1123, entrées invalides ignorées.
 */
export function parseAllowedLocalHosts(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const host = part.trim().toLowerCase().replace(/\.$/, '');
    if (!host || seen.has(host) || seen.size >= MAX_ALLOWED_HOSTS) continue;
    if (host.length > MAX_HOSTNAME_LENGTH) continue;
    if (!host.split('.').every((label) => HOSTNAME_LABEL_RE.test(label))) continue;
    seen.add(host);
  }
  return [...seen];
}

export function getServerAllowedLocalHosts(): string[] {
  return parseAllowedLocalHosts(process.env.LOCAL_ENDPOINT_ALLOWED_HOSTS);
}

/**
 * Hôte local autorisé côté serveur : `localhost`, `host.docker.internal`
 * (backend uniquement), IP littérale privée/loopback, ou hostname allowlisté.
 */
export function isAllowedLocalHostname(hostname: string, allowedHosts: readonly string[] = getServerAllowedLocalHosts()): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === 'host.docker.internal') return true;
  if (isPrivateOrLoopbackIPv4(host)) return true;
  if (isPrivateOrLoopbackIPv6(host)) return true;
  return allowedHosts.includes(host);
}

export interface LocalEndpointValidation {
  valid: boolean;
  reason?: string;
}

/**
 * US-J9-19 — validation stricte d'un endpoint LOCAL côté serveur (miroir front
 * `validateLocalEndpoint`) : schéma http(s), aucun credential, port explicite
 * requis, hôte local (loopback/IP privée littérale/allowlist) uniquement.
 */
export function validateLocalEndpointUrl(input: string): LocalEndpointValidation {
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
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, reason: `Schéma interdit "${url.protocol}" — http(s) uniquement` };
  }
  if (url.username !== '' || url.password !== '') {
    return { valid: false, reason: 'Aucun credential (user:pass@) autorisé sur un endpoint local' };
  }
  // Hôte BRUT (l'API URL normalise les formes déguisées) : on refuse les
  // sous-domaines, IP déguisées et formes IPv6 longues.
  const authorityMatch = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]*)/.exec(raw);
  const authority = authorityMatch ? authorityMatch[1].slice(authorityMatch[1].lastIndexOf('@') + 1) : '';
  const hostPortMatch = authority.startsWith('[') ? /^(\[[^\]]*\])(?::(\d+))?$/.exec(authority) : /^([^:]*)(?::(\d+))?$/.exec(authority);
  const rawHost = (hostPortMatch?.[1] ?? '').toLowerCase();
  if (!isAllowedLocalHostname(rawHost)) {
    return {
      valid: false,
      reason: `Hôte "${rawHost}" non autorisé — loopback, IP privée littérale ou hostname de l'allowlist uniquement`,
    };
  }
  const port = hostPortMatch?.[2] === undefined ? null : Number(hostPortMatch[2]);
  if (port === null || !Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, reason: 'Port explicite requis (1–65535, ex: http://localhost:11434)' };
  }
  return { valid: true };
}

/**
 * US-J10-21 (C5) : toute IP littérale bloquée pour un fetch réseau — loopback,
 * privée, link-local, CGNAT, non spécifiée, multicast, broadcast, et les IPv6
 * équivalents (::1, ::, fc00::/7, fe80::/10, ff00::/8) + IPv4-mappées (::ffff:x).
 * Fail closed : forme illisible = bloquée.
 */
export function isBlockedIpAddress(ip: string): boolean {
  const value = ip.startsWith('[') && ip.endsWith(']') ? ip.slice(1, -1) : ip;
  if (value.includes(':')) {
    const lower = value.toLowerCase();
    // IPv4-mappée ::ffff:a.b.c.d ou ::ffff:hex
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isBlockedIpAddress(mapped[1]);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}:[0-9a-f]{1,4})$/.exec(lower);
    if (mappedHex) {
      const groups = mappedHex[1].split(':').map((g) => parseInt(g, 16));
      return isBlockedIpAddress(`${(groups[0] >> 8) & 0xff}.${groups[0] & 0xff}.${(groups[1] >> 8) & 0xff}.${groups[1] & 0xff}`);
    }
    const groups = parseStrictCompressedIPv6(lower);
    if (!groups) return true;
    if (groups.every((g) => g === 0)) return true; // ::
    if (groups.every((g, i) => (i === 7 ? g === 1 : g === 0))) return true; // ::1
    const firstByte = groups[0] >> 8;
    const secondByte = groups[0] & 0xff;
    if (firstByte === 0xfc || firstByte === 0xfd) return true; // fc00::/7 ULA
    if (firstByte === 0xfe && secondByte >= 0x80 && secondByte <= 0xbf) return true; // fe80::/10
    if (firstByte === 0xff) return true; // ff00::/8 multicast
    return false;
  }
  if (!isStrictDottedQuadIPv4(value)) return true;
  const [a, b] = value.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast 224/4 + broadcast 255.255.255.255
  return false;
}

export function validateUrl(inputUrl: string) {
  try {
    const u = new URL(inputUrl);
    if (u.protocol !== 'https:') throw new Error('URL must use https');
    const host = u.hostname.toLowerCase();
    if (INTERNAL_HOSTS.includes(host) || isIpAddress(host)) throw new Error('Internal hosts are not allowed');
    // basic allowed - further checks can be added
    return true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid target URL: ${msg}`);
  }
}

export async function validateFinalRedirects(initialUrl: string, maxRedirects = 5) {
  // Use global fetch (Node 18+/24). Use AbortController for timeout.
  let current = initialUrl;
  for (let i = 0; i < maxRedirects; i++) {
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 5000);
    try {
      // follow redirects manually
      const res = await globalThis.fetch(current, { method: 'HEAD', redirect: 'manual', signal: ac.signal });
      clearTimeout(timeout);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const next = new URL(loc, current).toString();
        current = next;
        const host = new URL(current).hostname.toLowerCase();
        if (INTERNAL_HOSTS.includes(host) || isIpAddress(host)) throw new Error('Redirects to internal hosts are blocked');
        continue;
      }
      break;
    } catch (e) {
      clearTimeout(timeout);
      // treat fetch errors as validation failure
      throw new Error(`Failed to validate redirects: ${String(asErrorShape(e).message || e)}`);
    }
  }
  return true;
}

export default validateUrl;
