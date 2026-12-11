import { Readable } from 'node:stream';

import {
  checkWebFetchUrl,
  createDefaultWebFetcher,
  isAllowedWebFetchContentType,
  isWebFetchGuardError,
  MAX_WEB_FETCH_ALLOWED_HOSTS,
  normalizeWebFetchAllowedHosts,
  resolveRunAllowedHosts,
  WEB_FETCH_NOT_ALLOWED,
  WEB_FETCH_URL_BLOCKED,
} from '../webFetchGuard';

/**
 * US-J10-06 — Tests unitaires purs du garde-fou web_fetch au niveau run :
 * normalisation d'allowlist (fail closed), vérification d'URL (allowlist +
 * SSRF), résolution release vs config run, fetch borné (mock de fetch global).
 */

describe('US-J10-06 — webFetchGuard : normalisation allowlist (fail closed)', () => {
  it('normalise hostnames et origines https, déduplique, borne à 32 entrées', () => {
    const hosts = normalizeWebFetchAllowedHosts([
      'example.com',
      'https://Example.COM',
      'example.com.', // point final retiré
      'sub.api.example.org',
    ]);
    expect(hosts).toEqual(['example.com', 'sub.api.example.org']);
    const many = normalizeWebFetchAllowedHosts(Array.from({ length: 50 }, (_, i) => `host-${i}.example.com`));
    expect(many).toHaveLength(MAX_WEB_FETCH_ALLOWED_HOSTS);
  });

  it('rejette les entrées invalides : IP littérale, schéma http, chemin, credential, label invalide', () => {
    expect(() => normalizeWebFetchAllowedHosts(['127.0.0.1'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['10.0.0.8'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['http://example.com'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['https://example.com/path'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['api.example.org/'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['https://user:pass@example.com'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts(['-bad-.example.com'])).toThrow();
    expect(() => normalizeWebFetchAllowedHosts([''])).toThrow();
  });
});

describe('US-J10-06 — webFetchGuard : checkWebFetchUrl', () => {
  it("sans allowlist → WEB_FETCH_NOT_ALLOWED (jamais d'appel réseau)", () => {
    const check = checkWebFetchUrl('https://example.com', []);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe(WEB_FETCH_NOT_ALLOWED);
  });

  it('hôte hors allowlist → WEB_FETCH_NOT_ALLOWED (correspondance exacte, pas de sous-domaine implicite)', () => {
    const check = checkWebFetchUrl('https://evil.example.com', ['example.com']);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.code).toBe(WEB_FETCH_NOT_ALLOWED);
    const sub = checkWebFetchUrl('https://sub.example.com', ['sub.example.com']);
    expect(sub.ok).toBe(true);
  });

  it('schéma non-https et IP littérale (publique ou privée/loopback) → WEB_FETCH_URL_BLOCKED', () => {
    for (const url of [
      'http://example.com',
      'https://8.8.8.8/x',
      'https://127.0.0.1/x',
      'https://169.254.169.254/latest',
      'https://[::1]/x',
    ]) {
      const check = checkWebFetchUrl(url, ['example.com', '8.8.8.8', '127.0.0.1']);
      expect(check.ok).toBe(false);
      if (!check.ok) expect(check.code).toBe(WEB_FETCH_URL_BLOCKED);
    }
  });

  it('URL allowlistée en https → ok', () => {
    expect(checkWebFetchUrl('https://example.com/page?q=1', ['example.com']).ok).toBe(true);
  });
});

describe('US-J10-06 — webFetchGuard : resolveRunAllowedHosts', () => {
  it('le snapshot de release est autoritaire pour un run de release', () => {
    expect(resolveRunAllowedHosts(['https://release.example.com'], ['other.example.com'], true)).toEqual(['release.example.com']);
  });
  it("la config run s'applique pour un run interactif (sans release)", () => {
    expect(resolveRunAllowedHosts(null, ['cfg.example.com'], false)).toEqual(['cfg.example.com']);
  });
  it('fail closed : entrées invalides → allowlist vide', () => {
    expect(resolveRunAllowedHosts(null, ['127.0.0.1'], false)).toEqual([]);
    expect(resolveRunAllowedHosts(['not a host!!'], [], true)).toEqual([]);
  });
});

describe('US-J10-06 — webFetchGuard : content-type + fetch borné (mock global fetch)', () => {
  it('content-types allowlistés : text/*, json, xml (+ suffixes)', () => {
    expect(isAllowedWebFetchContentType('text/html; charset=utf-8')).toBe(true);
    expect(isAllowedWebFetchContentType('application/json')).toBe(true);
    expect(isAllowedWebFetchContentType('application/ld+json')).toBe(true);
    expect(isAllowedWebFetchContentType('image/png')).toBe(false);
    expect(isAllowedWebFetchContentType('application/octet-stream')).toBe(false);
  });

  // US-J10-21 (C5) : le fetcher réel épingle l'IP (DNS résolu + validé) et
  // connecte via node:https — les tests injectent les ports `resolveAddress`
  // (faux DNS épinglé) et `httpGet` (faux transport HTTP).
  const fakeResolve = async (hostname: string) => ({ address: `93.184.216.34`, family: 4, hostname });

  function httpGetQueue(impl: (url: string) => { status: number; headers: Record<string, string>; body?: string }) {
    const calls: string[] = [];
    const httpGet: import('../webFetchGuard').HttpGetPort = async (url) => {
      calls.push(url);
      const r = impl(url);
      const body = r.body ?? '';
      const stream = Readable.from([Buffer.from(body)]);
      return { status: r.status, headers: r.headers, body: stream };
    };
    return { httpGet, calls };
  }

  it('fetch borné : octets plafonnés (truncated=true) et content-type refusé', async () => {
    const { httpGet } = httpGetQueue(() => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'A'.repeat(100) }));
    const fetcher = createDefaultWebFetcher(['example.com'], { maxBytes: 8, timeoutMs: 1_000, resolveAddress: fakeResolve, httpGet });
    const res = await fetcher('https://example.com/big', new AbortController().signal);
    expect(res.data.length).toBe(8);
    expect(res.truncated).toBe(true);

    const bad = httpGetQueue(() => ({ status: 200, headers: { 'content-type': 'image/png' }, body: 'x' }));
    const fetcher2 = createDefaultWebFetcher(['example.com'], { timeoutMs: 1_000, resolveAddress: fakeResolve, httpGet: bad.httpGet });
    await expect(fetcher2('https://example.com/img', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_URL_BLOCKED,
    });
  });

  it("DNS épinglé : la résolution est faite AVANT la connexion et l'IP épinglée est passée au transport", async () => {
    const { httpGet, calls } = httpGetQueue(() => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' }));
    let pinnedSeen: { address: string; family: number } | null = null;
    const fetcher = createDefaultWebFetcher(['example.com'], {
      timeoutMs: 1_000,
      resolveAddress: async (hostname) => {
        const pinned = await fakeResolve(hostname);
        return pinned;
      },
      httpGet: async (url, pinned, signal, timeoutMs) => {
        pinnedSeen = pinned;
        return httpGet(url, pinned, signal, timeoutMs);
      },
    });
    const res = await fetcher('https://example.com/x', new AbortController().signal);
    expect(res.data.toString()).toBe('ok');
    expect(calls).toEqual(['https://example.com/x']);
    expect(pinnedSeen).toMatchObject({ address: '93.184.216.34', family: 4 });
  });

  it('redirection re-validée : saut vers un hôte hors allowlist ou une IP privée/loopback refusé', async () => {
    const evil = httpGetQueue(() => ({ status: 302, headers: { location: 'https://evil.example.com/x' } }));
    const fetcher = createDefaultWebFetcher(['example.com'], { timeoutMs: 1_000, resolveAddress: fakeResolve, httpGet: evil.httpGet });
    await expect(fetcher('https://example.com', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_NOT_ALLOWED,
    });
    expect(isWebFetchGuardError).toBeDefined();

    const meta = httpGetQueue(() => ({ status: 302, headers: { location: 'http://169.254.169.254/latest' } }));
    const fetcher2 = createDefaultWebFetcher(['example.com'], { timeoutMs: 1_000, resolveAddress: fakeResolve, httpGet: meta.httpGet });
    await expect(fetcher2('https://example.com', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_URL_BLOCKED,
    });
  });

  it('redirection vers un hôte allowlisté suivie, résultat renvoyé', async () => {
    const { httpGet, calls } = httpGetQueue((url): { status: number; headers: Record<string, string>; body?: string } =>
      url === 'https://example.com/start'
        ? { status: 302, headers: { location: 'https://cdn.example.com/final' } }
        : { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' },
    );
    const fetcher = createDefaultWebFetcher(['example.com', 'cdn.example.com'], { timeoutMs: 1_000, resolveAddress: fakeResolve, httpGet });
    const res = await fetcher('https://example.com/start', new AbortController().signal);
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe('https://cdn.example.com/final');
    expect(res.data.toString('utf-8')).toBe('{"ok":true}');
    expect(calls).toEqual(['https://example.com/start', 'https://cdn.example.com/final']);
  });
});
