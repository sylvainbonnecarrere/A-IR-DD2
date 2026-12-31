// H6(a) — US-SEC lot H6 : ne pas attribuer par DÉFAUT la capability 'Web Fetch Tool'
// sans garde-fous configurés (webSearchParams.allowed_domains + max_uses) lors de la
// création d'instance par fallback prototype (`POST /from-prototype`).
// Un choix EXPLICITE du frontend de conserver la capability est respecté.
//
// NOTE isolation : le afterEach global de src/__tests__/setup.ts vide toutes les
// collections SAUF 'users' entre les tests — le workflow est donc recréé dans
// beforeEach (l'utilisateur, préservé, est créé en beforeAll).

import request from 'supertest';
import express from 'express';
import passport from 'passport';
import '../middleware/auth.middleware'; // Initialise la strategy JWT passport
import { User, type IUser } from '../models/User.model';
import { Workflow } from '../models/Workflow.model';
import { AgentInstance } from '../models/AgentInstance.model';
import workflowsRoutes from '../routes/workflows.routes';
import agentPrototypesRoutes from '../routes/agent-prototypes.routes';
import agentInstancesRoutes from '../routes/agent-instances.routes';
import { generateAccessToken } from '../utils/jwt';

const WEB_FETCH_TOOL = 'Web Fetch Tool';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/workflows/:workflowId/instances', agentInstancesRoutes);
app.use('/api/workflows', workflowsRoutes);
app.use('/api/agent-prototypes', agentPrototypesRoutes);
app.use('/api/agent-instances', agentInstancesRoutes);

describe('H6(a) — attribution par défaut Web Fetch Tool sans webSearchParams (from-prototype)', () => {
  let testUser: IUser;
  let accessToken: string;
  let workflowId: string;

  beforeAll(async () => {
    testUser = await User.create({
      email: `h6a-${Date.now()}@test.com`,
      password: 'hashedpassword12345',
      username: `h6atest${Date.now()}`,
    });
    accessToken = generateAccessToken({ sub: testUser.id, email: testUser.email, role: testUser.role });
  }, 30000);

  beforeEach(async () => {
    // Recréé à chaque test : le afterEach global de setup.ts vide 'workflows'.
    const wfRes = await request(app).post('/api/workflows').set('Authorization', `Bearer ${accessToken}`).send({ name: 'H6(a) Workflow' });
    workflowId = wfRes.body._id;
  });

  afterAll(async () => {
    await Workflow.deleteMany({ userId: testUser._id });
    await AgentInstance.deleteMany({ userId: testUser._id });
    await User.deleteMany({ _id: testUser._id });
  });

  const createPrototype = async (payload: Record<string, unknown>) => {
    const res = await request(app)
      .post('/api/agent-prototypes')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Prototype H6(a)',
        role: 'Assistant',
        systemPrompt: 'Tu es un assistant',
        llmProvider: 'Gemini',
        llmModel: 'gemini-2.0-flash-exp',
        robotId: 'AR_001',
        tools: [],
        ...payload,
      })
      .expect(201);
    return res.body._id as string;
  };

  const createInstanceFromPrototype = async (prototypeId: string, configurationJson?: Record<string, unknown>) => {
    const res = await request(app)
      .post(`/api/workflows/${workflowId}/instances/from-prototype`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ prototypeId, position: { x: 100, y: 100 }, ...(configurationJson ? { configuration_json: configurationJson } : {}) })
      .expect(201);
    const persisted = await AgentInstance.findById(res.body.id).lean();
    return persisted!;
  };

  it('fallback prototype SANS webSearchParams : Web Fetch Tool NON attribué (retiré)', async () => {
    const prototypeId = await createPrototype({ capabilities: ['Chat', WEB_FETCH_TOOL] });
    const instance = await createInstanceFromPrototype(prototypeId);
    expect(instance.capabilities).toEqual(['Chat']);
    expect(instance.capabilities).not.toContain(WEB_FETCH_TOOL);
  });

  it('fallback prototype AVEC webSearchParams configurés : Web Fetch Tool CONSERVÉ', async () => {
    const prototypeId = await createPrototype({
      capabilities: ['Chat', WEB_FETCH_TOOL],
      webSearchParams: { allowed_domains: ['example.com'], max_uses: 5 },
    });
    const instance = await createInstanceFromPrototype(prototypeId);
    expect(instance.capabilities).toContain(WEB_FETCH_TOOL);
  });

  it('choix EXPLICITE du frontend (capabilities envoyées) : Web Fetch Tool RESPECTÉ même sans webSearchParams', async () => {
    const prototypeId = await createPrototype({ capabilities: ['Chat'] });
    const instance = await createInstanceFromPrototype(prototypeId, { capabilities: ['Chat', WEB_FETCH_TOOL] });
    expect(instance.capabilities).toContain(WEB_FETCH_TOOL);
  });
});
