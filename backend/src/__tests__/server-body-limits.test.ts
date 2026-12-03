import request from 'supertest';

import { app } from '../server';

/**
 * US-J9-00 : `express.json` global à 1mb, limites 50mb explicitement sur les
 * préfixes média (uploads base64) — le reste à ~1mb.
 */
describe('body limits par route (US-J9-00)', () => {
  const jsonBody = (sizeBytes: number) => JSON.stringify({ data: 'x'.repeat(sizeBytes) });

  it('rejette un body > 1mb sur une route générique (413)', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('content-type', 'application/json')
      .send(jsonBody(2 * 1024 * 1024));
    expect(res.status).toBe(413);
  });

  it('accepte un body < 1mb sur une route générique (pas de 413)', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('content-type', 'application/json')
      .send(jsonBody(512 * 1024));
    expect(res.status).not.toBe(413);
  });

  it('garde une limite explicite 50mb sur le préfixe média /api/media (pas de 413 à 2mb)', async () => {
    const res = await request(app)
      .post('/api/media/anything')
      .set('content-type', 'application/json')
      .send(jsonBody(2 * 1024 * 1024));
    expect(res.status).not.toBe(413);
  });

  it('garde une limite explicite 50mb sur /api/agent-instances (uploads base64)', async () => {
    const res = await request(app)
      .post('/api/agent-instances/507f1f77bcf86cd799439011/journal')
      .set('content-type', 'application/json')
      .send(jsonBody(2 * 1024 * 1024));
    // parser de 50mb OK (pas de 413) ; la route exige l'auth => 401
    expect(res.status).toBe(401);
  });
});
