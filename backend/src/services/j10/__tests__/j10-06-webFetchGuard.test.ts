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

  function mockFetchOnce(impl: (url: string) => { status: number; headers: Record<string, string>; body?: string }) {
    return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const r = impl(url);
      const body = r.body ?? '';
      return {
        status: r.status,
        ok: r.status >= 200 && r.status < 300,
        headers: { get: (name: string) => r.headers[name.toLowerCase()] ?? null },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(body));
            controller.close();
          },
        }),
      } as unknown as Response;
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetch borné : octets plafonnés (truncated=true) et content-type refusé', async () => {
    const fetcher = createDefaultWebFetcher(['example.com'], { maxBytes: 8, timeoutMs: 1_000 });
    mockFetchOnce(() => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'A'.repeat(100) }));
    const res = await fetcher('https://example.com/big', new AbortController().signal);
    expect(res.data.length).toBe(8);
    expect(res.truncated).toBe(true);

    mockFetchOnce(() => ({ status: 200, headers: { 'content-type': 'image/png' }, body: 'x' }));
    await expect(fetcher('https://example.com/img', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_URL_BLOCKED,
    });
  });

  it('redirection re-validée : saut vers un hôte hors allowlist ou une IP privée/loopback refusé', async () => {
    const fetcher = createDefaultWebFetcher(['example.com'], { timeoutMs: 1_000 });
    mockFetchOnce(() => ({ status: 302, headers: { location: 'https://evil.example.com/x' } }));
    await expect(fetcher('https://example.com', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_NOT_ALLOWED,
    });
    expect(isWebFetchGuardError).toBeDefined();

    mockFetchOnce(() => ({ status: 302, headers: { location: 'http://169.254.169.254/latest' } }));
    await expect(fetcher('https://example.com', new AbortController().signal)).rejects.toMatchObject({
      code: WEB_FETCH_URL_BLOCKED,
    });
  });

  it('redirection vers un hôte allowlisté suivie, résultat renvoyé', async () => {
    const fetcher = createDefaultWebFetcher(['example.com', 'cdn.example.com'], { timeoutMs: 1_000 });
    const spy = jest.spyOn(globalThis, 'fetch');
    spy.mockImplementationOnce(
      async () =>
        ({
          status: 302,
          headers: { get: () => 'https://cdn.example.com/final' },
          body: null,
        }) as unknown as Response,
    );
    spy.mockImplementationOnce(
      async () =>
        ({
          status: 200,
          headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"ok":true}'));
              controller.close();
            },
          }),
        }) as unknown as Response,
    );
    const res = await fetcher('https://example.com/start', new AbortController().signal);
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe('https://cdn.example.com/final');
    expect(res.data.toString('utf-8')).toBe('{"ok":true}');
  });
});
