/**
 * L1-3b (chantier sécurité 2026-12-31) : les routes endpoints locaux
 * (`/api/lmstudio/*`, `/api/local-llm/*` — IP privées) sont en **requireAuth**.
 * Tests avec le middleware RÉEL (sans mock) : 401 sans token ou token invalide.
 * Les handlers ne sont JAMAIS atteints (le 401 court-circuite avant proxy).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';

import '../middleware/auth.middleware'; // enregistre la strategy JWT passport
import lmstudioRoutes from '../routes/lmstudio.routes';
import localLlmRoutes from '../routes/local-llm.routes';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/lmstudio', lmstudioRoutes);
app.use('/api/local-llm', localLlmRoutes);

describe('L1-3b — routes endpoints locaux : auth OBLIGATOIRE (401 sans token)', () => {
  it('GET /api/lmstudio/health sans token → 401', async () => {
    await request(app).get('/api/lmstudio/health').expect(401);
  });

  it('GET /api/lmstudio/models sans token → 401', async () => {
    await request(app).get('/api/lmstudio/models').expect(401);
  });

  it('POST /api/lmstudio/chat/completions sans token → 401', async () => {
    await request(app)
      .post('/api/lmstudio/chat/completions')
      .send({ endpoint: 'http://localhost:1234', model: 'local-model', messages: [{ role: 'user', content: 'hi' }] })
      .expect(401);
  });

  it('GET /api/local-llm/detect-capabilities sans token → 401', async () => {
    await request(app).get('/api/local-llm/detect-capabilities?endpoint=http://localhost:11434').expect(401);
  });

  it('token invalide → 401 (lmstudio + local-llm)', async () => {
    await request(app).get('/api/lmstudio/health').set('Authorization', 'Bearer invalid-token').expect(401);
    await request(app)
      .get('/api/local-llm/detect-capabilities?endpoint=http://localhost:11434')
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);
  });
});
