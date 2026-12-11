import { randomUUID } from 'crypto';
import { tmpdir } from 'os';
import path from 'path';
import { DockerGatewayAdmission } from '../services/runtime/DockerGatewayAdmission';
import { DockerGatewayClient } from '../services/runtime/DockerGatewayClient';
import { DockerGatewayServer } from '../services/runtime/DockerGatewayServer';
import type { DockerGatewayCommandRunner } from '../services/runtime/DockerGatewayProtocol';
import type { GatewayEgressFirewallPort } from '../services/runtime/gatewayEgressFirewall';

const itUnix = process.platform === 'win32' ? it.skip : it;

class FakeEgressFirewall implements GatewayEgressFirewallPort {
  provisions: Array<{ containerName: string; allowlist: readonly string[] }> = [];
  releases: string[] = [];
  sweeps = 0;

  constructor(
    private readonly result: { ok: true; ips: string[] } | { ok: false; reason: string } = { ok: true, ips: ['204.79.197.200'] },
  ) {}

  async provisionRunEgress(containerName: string, allowlist: readonly string[]) {
    this.provisions.push({ containerName, allowlist });
    return this.result;
  }

  async releaseRunEgress(containerName: string): Promise<void> {
    this.releases.push(containerName);
  }

  async sweepStaleRunEgress(): Promise<void> {
    this.sweeps += 1;
  }
}

const RESTRICTED_RUN_ARGS = [
  'run',
  '--rm',
  '--interactive',
  '--name=airdd2-egress-test',
  '--network=bridge',
  '--dns=1.1.1.1',
  '--dns=8.8.8.8',
  '--user=10001:10001',
  '--env',
  'SANDBOX_NETWORK_MODE=restricted',
  '--env',
  'SANDBOX_EGRESS_ALLOWLIST=["bing.com"]',
  'airdd2-runtime-node:24.19.0-ubuntu-noble',
  'node',
  '--input-type=commonjs',
  '--eval',
  'console.log(1)',
];

const NONE_RUN_ARGS = [
  'run',
  '--rm',
  '--interactive',
  '--name=airdd2-none-test',
  '--network=none',
  '--user=10001:10001',
  '--env',
  'SANDBOX_NETWORK_MODE=none',
  'airdd2-runtime-node:24.19.0-ubuntu-noble',
  'node',
  '--input-type=commonjs',
  '--eval',
  'console.log(1)',
];

describe('Docker gateway egress L3/L4 (US-J10-12)', () => {
  let server: DockerGatewayServer | undefined;
  let socketPath = '';

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  async function startGateway(runner: DockerGatewayCommandRunner, egressFirewall?: GatewayEgressFirewallPort) {
    const admission = new DockerGatewayAdmission();
    const epoch = admission.activateWorker('worker-1');
    socketPath = path.join(tmpdir(), `airdd2-gateway-${randomUUID()}.sock`);
    server = new DockerGatewayServer({ socketPath, admission, commandRunner: runner, egressFirewall });
    await server.listen();
    return { client: new DockerGatewayClient({ socketPath, epoch }) };
  }

  const okRunner = (): DockerGatewayCommandRunner => ({
    run: jest.fn().mockResolvedValue({ exitCode: 0, stdout: 'ok', stderr: '', timedOut: false }),
  });

  itUnix('run restricted + firewall OK : provision avec l allowlist, exécution en bridge, release à la fin', async () => {
    const runner = okRunner();
    const firewall = new FakeEgressFirewall();
    const { client } = await startGateway(runner, firewall);

    await expect(client.run('docker', RESTRICTED_RUN_ARGS, { timeoutMs: 5_000 })).resolves.toMatchObject({ exitCode: 0 });

    expect(firewall.provisions).toEqual([{ containerName: 'airdd2-egress-test', allowlist: ['bing.com'] }]);
    const [executedArgs] = jest.mocked(runner.run).mock.calls[0];
    expect(executedArgs).toContain('--network=bridge');
    expect(firewall.releases).toEqual(['airdd2-egress-test']);
    expect(firewall.sweeps).toBe(1); // sweep best-effort au démarrage
  });

  itUnix('run restricted + provision en échec : fail-closed rétrogradé en none (network/dns/env), réponse 200', async () => {
    const runner = okRunner();
    const firewall = new FakeEgressFirewall({ ok: false, reason: 'allowlist resolved to zero public IPs (fail-closed)' });
    const { client } = await startGateway(runner, firewall);

    await expect(client.run('docker', RESTRICTED_RUN_ARGS, { timeoutMs: 5_000 })).resolves.toMatchObject({ exitCode: 0 });

    const [executedArgs] = jest.mocked(runner.run).mock.calls[0];
    expect(executedArgs).toContain('--network=none');
    expect(executedArgs.some((arg) => arg === '--dns' || arg.startsWith('--dns'))).toBe(false);
    expect(executedArgs).toContain('SANDBOX_NETWORK_MODE=none');
    expect(executedArgs.some((arg) => typeof arg === 'string' && arg.includes('SANDBOX_EGRESS_ALLOWLIST'))).toBe(false);
    // Rien n'a été provisionné => rien à libérer.
    expect(firewall.releases).toEqual([]);
  });

  itUnix('run restricted SANS firewall configuré : fail-closed rétrogradé en none', async () => {
    const runner = okRunner();
    const { client } = await startGateway(runner, undefined);

    await expect(client.run('docker', RESTRICTED_RUN_ARGS, { timeoutMs: 5_000 })).resolves.toMatchObject({ exitCode: 0 });

    const [executedArgs] = jest.mocked(runner.run).mock.calls[0];
    expect(executedArgs).toContain('--network=none');
  });

  itUnix('run none : aucun provisionnement, aucune règle L3', async () => {
    const runner = okRunner();
    const firewall = new FakeEgressFirewall();
    const { client } = await startGateway(runner, firewall);

    await expect(client.run('docker', NONE_RUN_ARGS, { timeoutMs: 5_000 })).resolves.toMatchObject({ exitCode: 0 });

    expect(firewall.provisions).toEqual([]);
    expect(firewall.releases).toEqual([]);
    const [executedArgs] = jest.mocked(runner.run).mock.calls[0];
    expect(executedArgs).toContain('--network=none');
  });

  itUnix('kill d un conteneur : release des règles L3 (idempotent, pas de fuite)', async () => {
    const runner = okRunner();
    const firewall = new FakeEgressFirewall();
    const { client } = await startGateway(runner, firewall);

    await client.run('docker', ['kill', 'airdd2-egress-test']).catch(() => undefined);

    expect(firewall.releases).toEqual(['airdd2-egress-test']);
  });

  itUnix('run restricted dont l exécution échoue : release quand même (finally)', async () => {
    const runner: DockerGatewayCommandRunner = {
      run: jest.fn().mockResolvedValue({ exitCode: 1, stdout: '', stderr: 'boom', timedOut: false, errorMessage: 'boom' }),
    };
    const firewall = new FakeEgressFirewall();
    const { client } = await startGateway(runner, firewall);

    await client.run('docker', RESTRICTED_RUN_ARGS, { timeoutMs: 5_000 }).catch(() => undefined);

    expect(firewall.provisions).toHaveLength(1);
    expect(firewall.releases).toEqual(['airdd2-egress-test']);
  });
});
