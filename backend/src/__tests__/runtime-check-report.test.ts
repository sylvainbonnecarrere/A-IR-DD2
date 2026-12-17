jest.mock('../../scripts/runtime/runtime-utils.cjs', () => ({
  runtimeImages: [
    { label: 'Node.js runtime', image: 'node:test' },
    { label: 'Python runtime', image: 'python:test' },
  ],
  parseArgs: (argv: string[]) => new Set(argv.slice(2)),
  printOutput: jest.fn(),
  summarizeStatus: (components: Array<{ status: string }>) => {
    if (components.some((component) => component.status === 'unhealthy')) return 'unhealthy';
    if (components.some((component) => component.status === 'degraded')) return 'degraded';
    return 'healthy';
  },
  buildTextReport: jest.fn(),
  inspectDockerState: jest.fn(),
  inspectAppConfig: jest.fn(),
  imageExists: jest.fn(),
  verifyRuntimeImage: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- script .cjs sans types (hors allowJs) ; require CJS delibere, module mocke ci-dessus
const utils = require('../../scripts/runtime/runtime-utils.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- script CLI .cjs sans declaration de types ; require CJS delibere
const { main } = require('../../scripts/runtime/check-runtime.cjs');

const dockerAbsent = {
  available: false,
  rootless: false,
  mode: 'unknown',
  securityLevel: 'unavailable',
  executionReady: false,
  detail: 'Docker indisponible',
};

const demoAppConfig = {
  mode: 'demo',
  effectHandlers: 'stub',
  workerMode: 'embedded',
  workerIdConfigured: false,
  storageRoot: '/tmp/j10-check',
  storageWritable: true,
  mongo: { status: 'unknown', detail: 'MONGODB_URI absent' },
  coherent: true,
  problems: [],
};

describe('runtime check report (US-EZIM-G0-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    utils.inspectDockerState.mockResolvedValue(dockerAbsent);
    utils.inspectAppConfig.mockResolvedValue(demoAppConfig);
    utils.imageExists.mockResolvedValue(false);
  });

  it('mode démo cohérent + Docker absent hors CI -> exit 0 dégradé, schéma --json complet', async () => {
    const exitCode = await main(['node', 'check', '--json']);
    expect(exitCode).toBe(0);

    const payload = utils.printOutput.mock.calls[0][0];
    expect(payload.status).toBe('degraded');
    expect(payload.app).toMatchObject({
      mode: 'demo',
      effectHandlers: 'stub',
      workerMode: 'embedded',
      coherent: true,
    });
    expect(payload.app.mongo.status).toBe('unknown');
    expect(payload.app).toHaveProperty('storageRoot');
    expect(payload.app).toHaveProperty('workerIdConfigured');
    expect(payload).toHaveProperty('docker');
    expect(payload).toHaveProperty('images');
    expect(utils.printOutput).toHaveBeenCalledWith(payload, true);
  });

  it('mode prod déclaré sans handlers wired -> config incohérente -> exit 1', async () => {
    utils.inspectAppConfig.mockResolvedValue({
      ...demoAppConfig,
      mode: 'prod',
      workerMode: 'dedicated',
      coherent: false,
      problems: [
        "Mode production déclaré (J10_WORKER_MODE=dedicated) mais J10_EFFECT_HANDLERS != 'wired' → activation bloquée (422 RUNTIME_NOT_WIRED)",
      ],
    });
    const exitCode = await main(['node', 'check', '--json']);
    expect(exitCode).toBe(1);
    const payload = utils.printOutput.mock.calls[0][0];
    expect(payload.status).toBe('unhealthy');
    expect(payload.app.coherent).toBe(false);
    expect(payload.app.problems[0]).toContain('RUNTIME_NOT_WIRED');
  });

  it('mode local wired, Mongo absent non bloquant hors prod -> exit 0', async () => {
    utils.inspectAppConfig.mockResolvedValue({
      ...demoAppConfig,
      mode: 'local',
      effectHandlers: 'wired',
      mongo: { status: 'unknown', detail: 'MONGODB_URI absent' },
    });
    expect(await main(['node', 'check', '--json'])).toBe(0);
    expect(utils.printOutput.mock.calls[0][0].app.effectHandlers).toBe('wired');
  });

  it('rétrocompat images : Docker disponible mais image non vérifiée -> exit 1', async () => {
    utils.inspectDockerState.mockResolvedValue({
      available: true,
      version: '27.0.0',
      rootless: true,
      mode: 'rootless',
      securityLevel: 'production-ready',
      executionReady: true,
    });
    utils.imageExists.mockResolvedValue(true);
    utils.verifyRuntimeImage.mockResolvedValue({ verified: false, detail: 'probe failed' });

    expect(await main(['node', 'check', '--json'])).toBe(1);
    const payload = utils.printOutput.mock.calls[0][0];
    expect(payload.images.every((image: { verified: boolean }) => image.verified === false)).toBe(true);
  });

  it('Docker disponible mais images absentes (runner CI frais) + config cohérente -> exit 0 dégradé non bloquant', async () => {
    utils.inspectDockerState.mockResolvedValue({
      available: true,
      version: '27.0.0',
      rootless: false,
      mode: 'rootful-linux',
      securityLevel: 'dev-only',
      executionReady: true,
      warning: 'Daemon rootful',
    });
    utils.imageExists.mockResolvedValue(false);

    expect(await main(['node', 'check', '--json'])).toBe(0);
    const payload = utils.printOutput.mock.calls[0][0];
    expect(payload.status).toBe('degraded');
    expect(payload.images.every((image: { status: string }) => image.status === 'degraded')).toBe(true);
    expect(payload.app.coherent).toBe(true);
  });

  it('Docker disponible + images vérifiées + config cohérente -> exit 0 healthy', async () => {
    utils.inspectDockerState.mockResolvedValue({
      available: true,
      version: '27.0.0',
      rootless: true,
      mode: 'rootless',
      securityLevel: 'production-ready',
      executionReady: true,
    });
    utils.imageExists.mockResolvedValue(true);
    utils.verifyRuntimeImage.mockResolvedValue({ verified: true, output: 'v24.22.1' });

    expect(await main(['node', 'check', '--json'])).toBe(0);
    expect(utils.printOutput.mock.calls[0][0].status).toBe('healthy');
  });
});
