import { sanitizeHtml, sanitizeUrl, sanitizeDataImageUrl } from '../../utils/sanitizeHtml';

describe('sanitizeHtml (US-SEC-07 — wrapper DOMPurify strict)', () => {
  it('conserve le HTML de formatage sûr (markdown léger)', () => {
    const out = sanitizeHtml('<p>Hello <strong>world</strong></p><ul><li>a</li><li>b</li></ul><pre><code>x=1</code></pre>');
    expect(out).toContain('<p>Hello <strong>world</strong></p>');
    expect(out).toContain('<li>a</li>');
    expect(out).toContain('<code>x=1</code>');
  });

  it('force target=_blank rel=noopener noreferrer sur les liens autorisés', () => {
    const out = sanitizeHtml('<a href="https://example.com">lien</a>');
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it.each([
    ['img onerror', '<img src=x onerror=alert(1)>'],
    ['svg onload', '<svg onload=alert(1)></svg>'],
    ['script', '<script>alert(1)</script>'],
    ['iframe', '<iframe src="https://evil.example"></iframe>'],
    ['a javascript:', '<a href="javascript:alert(1)">x</a>'],
    ['a javascript: obfusqué (espaces)', '<a href="  java\tscript:alert(1)">x</a>'],
    ['a data:text/html', '<a href="data:text/html,<script>alert(1)</script>">x</a>'],
    ['svg a xlink:href javascript:', '<svg><a xlink:href="javascript:alert(1)"><text x="10" y="10">x</text></a></svg>'],
    ['svg script', '<svg><script>alert(1)</script></svg>'],
    [
      'svg foreignObject',
      '<svg><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror=alert(1)></body></foreignObject></svg>',
    ],
    ['body onload', '<body onload=alert(1)>x</body>'],
    ['object data', '<object data="javascript:alert(1)"></object>'],
    ['embed src', '<embed src="data:text/html,<script>alert(1)</script>">'],
    ['form + button formaction', '<form action="javascript:alert(1)"><button formaction="javascript:alert(1)">go</button></form>'],
    ['input onfocus autofocus', '<input autofocus onfocus=alert(1)>'],
    ['video source onerror', '<video><source onerror=alert(1) src="x"></video>'],
    ['style tag', '<style>body{background:url(javascript:alert(1))}</style>'],
    ['attribut style inline', '<div style="background:url(javascript:alert(1))">x</div>'],
    ['data-* attribute', '<div data-payload="alert(1)">x</div>'],
    ['mXSS noscript', '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'],
    ['mXSS mglyph/style', '<math><mtext><table><mglyph><style><!--</style><img title="--></mglyph><img src=x onerror=alert(1)>">'],
    ['base href', '<base href="https://evil.example/">'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">'],
    ['link stylesheet', '<link rel="stylesheet" href="https://evil.example/x.css">'],
  ])('rejette le payload XSS %s', (_label, payload) => {
    const out = sanitizeHtml(payload);
    expect(out).not.toMatch(
      /onerror|onload|onfocus|javascript:|vbscript:|<script|<iframe|<object|<embed|<style|<base|<meta|<link|<form|<input|foreignObject|data-payload|data:text\/html/i,
    );
  });

  it('ne garde aucun handler on* même sur balise autorisée', () => {
    const out = sanitizeHtml('<p onclick="alert(1)" onmouseover="alert(2)">x</p>');
    expect(out).toBe('<p>x</p>');
  });

  it('retourne une chaîne vide pour une entrée non chaîne', () => {
    expect(sanitizeHtml(undefined)).toBe('');
    expect(sanitizeHtml(null)).toBe('');
    expect(sanitizeHtml('')).toBe('');
  });
});

describe('sanitizeUrl (US-SEC-07 — URLs LLM/grounding)', () => {
  it.each([
    ['https', 'https://example.com/page'],
    ['http', 'http://example.com'],
    ['mailto', 'mailto:a@b.c'],
    ['tel', 'tel:+33600000000'],
    ['blob local', 'blob:http://localhost:4000/abcd-1234'],
    ['chemin relatif', '/api/media/123'],
    ['ancre', '#section'],
    ['data image base64', 'data:image/png;base64,iVBORw0KGgo='],
  ])('autorise %s', (_label, url) => {
    expect(sanitizeUrl(url)).toBe(url);
  });

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['javascript: casse', 'JaVaScRiPt:alert(1)'],
    ['javascript: avec tabulation', 'java\tscript:alert(1)'],
    ['javascript: espaces de tête', '   javascript:alert(1)'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['data text/html', 'data:text/html,<script>alert(1)</script>'],
    ['data svg html', 'data:image/svg+xml,<svg onload=alert(1)>'],
    ['file:', 'file:///etc/passwd'],
    ['protocol-relative', '//evil.example/x'],
    ['schéma inconnu', 'ftp://example.com/x'],
  ])('rejette %s', (_label, url) => {
    expect(sanitizeUrl(url)).toBe('');
  });

  it('retourne une chaîne vide pour une entrée absente', () => {
    expect(sanitizeUrl(undefined)).toBe('');
    expect(sanitizeUrl(null)).toBe('');
    expect(sanitizeUrl('')).toBe('');
    expect(sanitizeUrl('   ')).toBe('');
  });
});

describe('sanitizeDataImageUrl (US-SEC-07 — médias base64)', () => {
  it('construit la data URL pour une image', () => {
    expect(sanitizeDataImageUrl('image/png', 'iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it.each([
    ['text/html', 'text/html'],
    ['script', 'application/javascript'],
  ])('rejette un mimeType non image (%s)', (_label, mime) => {
    expect(sanitizeDataImageUrl(mime, 'AAAA')).toBe('');
  });

  it('rejette une base64 absente', () => {
    expect(sanitizeDataImageUrl('image/png', '')).toBe('');
    expect(sanitizeDataImageUrl('image/png', undefined)).toBe('');
  });
});
