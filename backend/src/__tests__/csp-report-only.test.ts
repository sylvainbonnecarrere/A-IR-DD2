import request from 'supertest';
import { app } from '../server';

// US-SEC-07 (J8-SEC) : la CSP doit être posée en Report-Only UNIQUEMENT
// (jamais de header `Content-Security-Policy` bloquant dans cette US),
// avec les ajustements Monaco (worker-src blob:, wasm-unsafe-eval) et
// l'endpoint de rapport documenté POST /api/csp-report.
describe('US-SEC-07 — CSP Report-Only + endpoint de rapport', () => {
  it('pose Content-Security-Policy-Report-Only et jamais le header bloquant', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBeUndefined();
    const reportOnly = res.headers['content-security-policy-report-only'] as string | undefined;
    expect(reportOnly).toBeDefined();
    expect(reportOnly).toContain("default-src 'self'");
    expect(reportOnly).toContain("worker-src 'self' blob:");
    expect(reportOnly).toContain("'wasm-unsafe-eval'");
    expect(reportOnly).toContain('report-uri /api/csp-report');
  });

  it('accepte et acquitte un rapport CSP (application/csp-report -> 204)', async () => {
    const res = await request(app)
      .post('/api/csp-report')
      .set('Content-Type', 'application/csp-report')
      .send(
        JSON.stringify({
          'csp-report': {
            'document-uri': 'http://localhost:4000/',
            'violated-directive': 'img-src',
            'effective-directive': 'img-src',
            'blocked-uri': 'https://evil.example/x.png',
            disposition: 'report',
          },
        }),
      );
    expect(res.status).toBe(204);
  });
});

// L3b (chantier point 5, directive actée @09 + amendement @02, 2026-12-31) :
// le connect-src ne doit contenir AUCUN schéma nu ws:/wss:/http:/https: (canal
// d'exfiltration any-host) et exactement les sources actées — sources ws/wss scopées
// loopback (requis par le socket.io codé en dur ws://localhost:3001,
// services/webSocketService.ts:117, que 'self' ne couvre PAS) + http://[::1]:*
// (LLM locaux, utils/localEndpointValidation.ts LOCAL_LOOPBACK_HOSTS).
// Le header est Report-Only en test (NODE_ENV != production) mais la directive
// est identique en bloquant — le contenu est ce que ce test verrouille.
describe('L3b — scoping connect-src (schémas ws/wss loopback uniquement)', () => {
  const EXPECTED = [
    "'self'",
    'ws://localhost:*',
    'ws://127.0.0.1:*',
    'wss://localhost:*',
    'wss://127.0.0.1:*',
    'http://localhost:*',
    'http://127.0.0.1:*',
    'http://[::1]:*',
  ];

  it('connect-src : aucun schéma nu, allowlist @09 exacte', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    const header = res.headers['content-security-policy-report-only'] as string | undefined;
    expect(header).toBeDefined();
    const m = /connect-src ([^;]+)/.exec(header!);
    expect(m).not.toBeNull();
    const tokens = m![1].trim().split(/\s+/);

    // schémas nus interdits (tokens exacts)
    for (const bare of ['ws:', 'wss:', 'http:', 'https:']) {
      expect(tokens).not.toContain(bare);
    }
    expect(tokens).not.toContain("'unsafe-eval'");

    // allowlist actée exacte (aucune entrée en plus ou en moins)
    expect([...tokens].sort()).toEqual([...EXPECTED].sort());
  });
});
