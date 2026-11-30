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
