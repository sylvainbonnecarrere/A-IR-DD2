/**
 * US-J9-14 — persistance backend de la surcharge tracée :
 * PUT /api/agent-instances/:id avec `customizedFields: [..., 'capabilities']` +
 * `configuration_json.capabilities` doit persister les deux champs (surcharge
 * capabilities de l'instance, jamais écrite dans l'ancien champ provider).
 *
 * Nécessite MongoDB de test (suite rejouée en CI comme les autres routes).
 */
import express from 'express';
import passport from 'passport';
import request from 'supertest';
import '../middleware/auth.middleware';
import { User } from '../models/User.model';
import { Workflow } from '../models/Workflow.model';
import { AgentInstance } from '../models/AgentInstance.model';
import agentInstancesRoutes from '../routes/agent-instances.routes';
import { generateAccessToken } from '../utils/jwt';

const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/agent-instances', agentInstancesRoutes);

describe('US-J9-14 — PUT instance : surcharge capabilities tracée dans customizedFields', () => {
  afterEach(async () => {
    await AgentInstance.deleteMany({});
    await Workflow.deleteMany({});
    await User.deleteMany({ email: /j9-14-customized-/i });
  });

  it('persiste customizedFields ∋ capabilities + configuration_json.capabilities', async () => {
    const user = await User.create({
      email: `j9-14-customized-${Date.now()}@test.com`,
      password: 'hashedpassword12345',
      username: `j914customized${Date.now()}`,
    });
    const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });

    const workflow = await Workflow.create({
      userId: user._id,
      name: 'J9-14 Workflow',
      isActive: true,
      isDefault: true,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
    });

    const instance = await AgentInstance.create({
      workflowId: workflow._id,
      userId: user._id,
      prototypeId: undefined,
      executionId: `exec-j9-14-${Date.now()}`,
      status: 'running',
      name: 'Instance J9-14',
      role: 'assistant',
      systemPrompt: 'system',
      llmProvider: 'openai',
      llmModel: 'gpt-5',
      capabilities: ['Chat'],
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
      isMinimized: false,
      isMaximized: false,
      zIndex: 1,
      content: [],
      metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
    });

    const res = await request(app)
      .put(`/api/agent-instances/${instance._id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        customizedFields: ['model', 'capabilities'],
        prototypeVersion: '2026-12-07T00:00:00.000Z',
        configuration_json: {
          model: 'gpt-5-nano',
          capabilities: ['Chat', 'Reasoning Mode'],
        },
      });

    expect(res.status).toBe(200);

    const saved = await AgentInstance.findById(instance._id).lean();
    expect(saved?.customizedFields).toEqual(['model', 'capabilities']);
    expect(saved?.prototypeVersion).toBe('2026-12-07T00:00:00.000Z');
    expect(saved?.capabilities).toEqual(['Chat', 'Reasoning Mode']);
    expect(saved?.llmModel).toBe('gpt-5-nano');
  });

  it('rétrocompat : PUT sans customizedFields ne touche pas le champ (undefined conservé)', async () => {
    const user = await User.create({
      email: `j9-14-customized-legacy-${Date.now()}@test.com`,
      password: 'hashedpassword12345',
      username: `j914customizedlegacy${Date.now()}`,
    });
    const accessToken = generateAccessToken({ sub: user.id, email: user.email, role: user.role });

    const workflow = await Workflow.create({
      userId: user._id,
      name: 'J9-14 Legacy Workflow',
      isActive: true,
      isDefault: true,
      canvasState: { zoom: 1, panX: 0, panY: 0 },
    });

    const instance = await AgentInstance.create({
      workflowId: workflow._id,
      userId: user._id,
      executionId: `exec-j9-14-legacy-${Date.now()}`,
      status: 'running',
      name: 'Instance legacy',
      role: 'assistant',
      systemPrompt: 'system',
      llmProvider: 'openai',
      llmModel: 'gpt-4o',
      capabilities: ['Chat'],
      robotId: 'AR_001',
      position: { x: 0, y: 0 },
      isMinimized: false,
      isMaximized: false,
      zIndex: 1,
      content: [],
      metrics: { totalTokens: 0, totalErrors: 0, totalMediaGenerated: 0, callCount: 0 },
    });

    const res = await request(app)
      .put(`/api/agent-instances/${instance._id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Instance legacy renommée' });

    expect(res.status).toBe(200);
    const saved = await AgentInstance.findById(instance._id).lean();
    expect(saved?.name).toBe('Instance legacy renommée');
    expect(saved?.customizedFields ?? []).toEqual([]);
  });
});
