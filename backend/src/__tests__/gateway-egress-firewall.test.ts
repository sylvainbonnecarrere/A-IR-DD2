import { mkdtemp, readFile, readdir, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import {
  BLOCKED_PRIVATE_RANGES_V4,
  buildHostRuleSpecV4,
  buildHostRuleSpecV6,
  buildIpsetAddCommands,
  buildIpsetDelCommands,
  buildRunEgressFile,
  downgradeRunToNetworkNone,
  EGRESS_CHAIN_V4,
  EGRESS_IPSET_NAME,
  extractRunNetworkIntent,
  isAllowedEgressIp,
  MAX_EGRESS_IPS_PER_RUN,
  parseRunEgressFile,
  planIpsetRemoval,
  resolveEgressAllowlistIps,
  runEgressFileName,
} from '../services/runtime/gatewayEgressFirewall';
import { HostGatewayEgressFirewall } from '../services/runtime/gatewayEgressFirewallHost';

describe('resolveEgressAllowlistIps (fail-closed, anti-DNS-rebinding)', () => {
  const lookup = async (domain: string): Promise<readonly string[]> => {
    if (domain === 'fail.example') throw new Error('NXDOMAIN');
    if (domain === 'bing.com') return ['204.79.197.200', '13.107.21.200'];
    if (domain === 'rebind.example') return ['169.254.169.254', '10.0.0.1']; // ne doit PAS passer
    if (domain === 'multi.example') return ['93.184.216.34', '93.184.216.34']; // dédoublonné
    return [];
  };

  it('résout, déduplique, trie et filtre les IPs privées (jamais autorisées)', async () => {
    const ips = await resolveEgressAllowlistIps(['bing.com', 'multi.example', 'rebind.example'], lookup);
    expect(ips).toEqual(['13.107.21.200', '204.79.197.200', '93.184.216.34']);
    expect(ips.every(isAllowedEgressIp)).toBe(true);
  });

  it('fail-closed : domaine non résolvable contribue aucune IP ; tout non résolvable => liste vide', async () => {
    expect(await resolveEgressAllowlistIps(['fail.example'], lookup)).toEqual([]);
    expect(await resolveEgressAllowlistIps(['fail.example', 'unknown.example'], lookup)).toEqual([]);
  });

  it('ignore les entrées d allowlist qui sont des IPs littérales ou des noms privés', async () => {
    const ips = await resolveEgressAllowlistIps(['10.1.2.3', 'localhost', 'bing.com'], lookup);
    expect(ips).toEqual(['13.107.21.200', '204.79.197.200']);
  });

  it('plafonne le nombre d IPs (anti-DoS DNS)', async () => {
    const many = Array.from({ length: MAX_EGRESS_IPS_PER_RUN + 10 }, (_, i) => `8.8.${i % 250}.${i % 250}`);
    const ips = await resolveEgressAllowlistIps(['multi.example'], async () => many);
    expect(ips.length).toBe(MAX_EGRESS_IPS_PER_RUN);
  });
});

describe('buildHostRuleSpecV4/V6 (spec golden idempotent, scopé docker0)', () => {
  it('v4 : drops privées explicites > DNS épinglés > ipset > LOG limité > DROP défaut, sans ACCEPT', () => {
    const spec = buildHostRuleSpecV4();
    expect(spec).toEqual(buildHostRuleSpecV4()); // déterministe (appliquer 2x = même état)
    expect(spec.some((rule) => rule.includes('-j ACCEPT'))).toBe(false);
    expect(spec[spec.length - 1]).toBe('-i docker0 -j DROP');
    for (const cidr of BLOCKED_PRIVATE_RANGES_V4) {
      expect(spec).toContain(`-i docker0 -d ${cidr} -j DROP`);
    }
    expect(spec).toContain('-i docker0 -p udp -d 1.1.1.1 --dport 53 -j RETURN');
    expect(spec).toContain('-i docker0 -p tcp -d 8.8.8.8 --dport 53 -j RETURN');
    expect(spec).toContain(`-i docker0 -p tcp -m multiport --dports 80,443 -m set --match-set ${EGRESS_IPSET_NAME} dst -j RETURN`);
    // Le drop privé précède l allowlist (défense en profondeur).
    expect(spec.findIndex((rule) => rule.includes('169.254.0.0/16'))).toBeLessThan(
      spec.findIndex((rule) => rule.includes(`--match-set ${EGRESS_IPSET_NAME}`)),
    );
  });

  it('v6 : drops ULA/link-local/loopback puis DROP default', () => {
    const spec = buildHostRuleSpecV6();
    expect(spec).toContain('-i docker0 -d fc00::/7 -j DROP');
    expect(spec).toContain('-i docker0 -d fe80::/10 -j DROP');
    expect(spec).toContain('-i docker0 -d ::1/128 -j DROP');
    expect(spec[spec.length - 1]).toBe('-i docker0 -j DROP');
  });

  it('constantes en parité avec le script hôte', () => {
    expect(EGRESS_IPSET_NAME).toBe('airdd2-egress-allowed');
    expect(EGRESS_CHAIN_V4).toBe('AIRDD2-EGRESS');
  });
});

describe('fichiers d etat par run (build/parse fail-closed)', () => {
  it('roundtrip build -> parse', () => {
    const content = buildRunEgressFile('airdd2-gateway-abc', ['93.184.216.34', '13.107.21.200']);
    const parsed = parseRunEgressFile('airdd2-gateway-abc', content);
    expect(parsed).toEqual({
      version: 1,
      containerName: 'airdd2-gateway-abc',
      createdAt: expect.any(String),
      ips: ['13.107.21.200', '93.184.216.34'],
    });
    expect(runEgressFileName('airdd2-gateway-abc')).toBe('airdd2-gateway-abc.json');
  });

  it('fail-closed : JSON invalide, mauvais nom, mauvaise version, IP privée ou plafond => null', () => {
    expect(parseRunEgressFile('airdd2-a', 'not json')).toBeNull();
    expect(parseRunEgressFile('airdd2-a', JSON.stringify({ version: 2, containerName: 'airdd2-a', createdAt: 'x', ips: [] }))).toBeNull();
    expect(parseRunEgressFile('airdd2-a', buildRunEgressFile('airdd2-b', ['1.2.3.4']))).toBeNull();
    expect(parseRunEgressFile('airdd2-a', buildRunEgressFile('airdd2-a', ['169.254.169.254']))).toBeNull();
    const tooMany = Array.from({ length: MAX_EGRESS_IPS_PER_RUN + 1 }, (_, i) => `8.8.8.${i % 250}`);
    expect(parseRunEgressFile('airdd2-a', buildRunEgressFile('airdd2-a', tooMany))).toBeNull();
  });
});

describe('extractRunNetworkIntent / downgradeRunToNetworkNone', () => {
  const restrictedArgs = [
    'run',
    '--rm',
    '--name=airdd2-egress-1',
    '--network=bridge',
    '--dns=1.1.1.1',
    '--dns=8.8.8.8',
    '--env',
    'SANDBOX_NETWORK_MODE=restricted',
    '--env',
    'SANDBOX_EGRESS_ALLOWLIST=["bing.com","duckduckgo.com"]',
    'airdd2-runtime-node:24.19.0-ubuntu-noble',
    'node',
    '--eval',
    'x',
  ];

  it('extrait nom + mode restricted + allowlist des args docker run', () => {
    expect(extractRunNetworkIntent(restrictedArgs)).toEqual({
      containerName: 'airdd2-egress-1',
      mode: 'restricted',
      allowlist: ['bing.com', 'duckduckgo.com'],
    });
  });

  it('mode none / commande non-run / nom invalide => intent none ou null', () => {
    expect(extractRunNetworkIntent(['kill', 'airdd2-x'])).toBeNull();
    expect(extractRunNetworkIntent(['run', '--name=evil name', '--network=none'])).toBeNull();
    const noneIntent = extractRunNetworkIntent(['run', '--name=airdd2-n', '--network=none', '--env=SANDBOX_NETWORK_MODE=none']);
    expect(noneIntent).toEqual({ containerName: 'airdd2-n', mode: 'none', allowlist: [] });
    // JSON d'allowlist illisible => allowlist vide (fail-closed)
    expect(
      extractRunNetworkIntent([
        'run',
        '--name=airdd2-n',
        '--env=SANDBOX_NETWORK_MODE=restricted',
        '--env=SANDBOX_EGRESS_ALLOWLIST=not-json',
      ])?.allowlist,
    ).toEqual([]);
  });

  it('downgrade fail-closed : network none, --dns retirés, env mode none, allowlist retirée, reste intact', () => {
    const downgraded = downgradeRunToNetworkNone(restrictedArgs);
    expect(downgraded).toContain('--network=none');
    expect(downgraded.some((arg) => arg === '--network=bridge' || arg.startsWith('--network=bridge'))).toBe(false);
    expect(downgraded.some((arg) => arg === '--dns' || arg.startsWith('--dns'))).toBe(false);
    expect(downgraded).toContain('--env');
    expect(downgraded).toContain('SANDBOX_NETWORK_MODE=none');
    expect(downgraded.some((arg) => typeof arg === 'string' && arg.includes('SANDBOX_EGRESS_ALLOWLIST'))).toBe(false);
    expect(downgraded).toContain('--name=airdd2-egress-1');
    expect(downgraded).toContain('airdd2-runtime-node:24.19.0-ubuntu-noble');
    expect(downgraded.filter((arg) => arg === '--network=none').length).toBe(1);
  });
});

describe('planIpsetRemoval (refcount entre runs, pas de fuite ni de coupure prematuree)', () => {
  it('ne retire que les IPs non référencées par un autre run', () => {
    const files = [
      { containerName: 'airdd2-a', file: parseRunEgressFile('airdd2-a', buildRunEgressFile('airdd2-a', ['1.1.1.1', '2.2.2.2'])) },
      { containerName: 'airdd2-b', file: parseRunEgressFile('airdd2-b', buildRunEgressFile('airdd2-b', ['2.2.2.2', '3.3.3.3'])) },
    ];
    expect(planIpsetRemoval('airdd2-a', files)).toEqual(['1.1.1.1']);
    expect(planIpsetRemoval('airdd2-b', files)).toEqual(['3.3.3.3']);
  });

  it('fichier propre illisible/absent => rien à retirer (fail-closed, idempotent)', () => {
    expect(planIpsetRemoval('airdd2-ghost', [])).toEqual([]);
    expect(planIpsetRemoval('airdd2-a', [{ containerName: 'airdd2-a', file: null }])).toEqual([]);
  });

  it('commandes ipset add/del idempotentes (-exist)', () => {
    expect(buildIpsetAddCommands(['1.2.3.4'])).toEqual([['add', EGRESS_IPSET_NAME, '1.2.3.4', '-exist']]);
    expect(buildIpsetDelCommands(['1.2.3.4'])).toEqual([['del', EGRESS_IPSET_NAME, '1.2.3.4', '-exist']]);
  });
});

describe('HostGatewayEgressFirewall (state dir réel, ipset injecté)', () => {
  let stateDir: string;
  let execCalls: Array<{ binary: string; args: string[] }>;

  beforeEach(async () => {
    stateDir = await mkdtemp(path.join(tmpdir(), 'airdd2-egress-test-'));
    execCalls = [];
  });

  afterEach(async () => {
    await rm(stateDir, { recursive: true, force: true });
  });

  const makeFirewall = (lookup?: (domain: string) => Promise<readonly string[]>) =>
    new HostGatewayEgressFirewall({
      stateDir,
      exec: async (binary, args) => {
        execCalls.push({ binary, args });
        return { exitCode: 0, stderr: '' };
      },
      lookup: lookup ?? (async (domain) => (domain === 'bing.com' ? ['204.79.197.200'] : [])),
    });

  it('provision : résout, écrit le fichier par run et pousse les IPs dans l ipset', async () => {
    const fw = makeFirewall();
    const result = await fw.provisionRunEgress('airdd2-run-1', ['bing.com']);
    expect(result).toEqual({ ok: true, ips: ['204.79.197.200'] });
    expect(execCalls).toEqual([{ binary: 'ipset', args: ['add', EGRESS_IPSET_NAME, '204.79.197.200', '-exist'] }]);
    const written = parseRunEgressFile('airdd2-run-1', await readFile(path.join(stateDir, 'airdd2-run-1.json'), 'utf8'));
    expect(written?.ips).toEqual(['204.79.197.200']);
  });

  it('provision fail-closed : résolution vide => ok:false, AUCUN fichier, AUCUN ipset', async () => {
    const fw = makeFirewall(async () => []);
    const result = await fw.provisionRunEgress('airdd2-run-2', ['nothing.example']);
    expect(result.ok).toBe(false);
    expect(execCalls).toEqual([]);
    expect(await readdir(stateDir)).toEqual([]);
  });

  it('provision fail-closed : échec ipset => ok:false et fichier nettoyé (pas de fuite)', async () => {
    const fw = new HostGatewayEgressFirewall({
      stateDir,
      exec: async () => ({ exitCode: 1, stderr: 'permission denied' }),
      lookup: async () => ['204.79.197.200'],
    });
    const result = await fw.provisionRunEgress('airdd2-run-3', ['bing.com']);
    expect(result.ok).toBe(false);
    expect(await readdir(stateDir)).toEqual([]);
  });

  it('release : refcount entre runs, retrait ipset + fichier, idempotent', async () => {
    const fw = makeFirewall(async () => ['204.79.197.200', '13.107.21.200']);
    await fw.provisionRunEgress('airdd2-run-a', ['bing.com']);
    await fw.provisionRunEgress('airdd2-run-b', ['bing.com']);
    execCalls.length = 0;
    await fw.releaseRunEgress('airdd2-run-a');
    // Toutes les IPs sont encore référencées par run-b => aucun del
    expect(execCalls.filter((call) => call.args[0] === 'del')).toEqual([]);
    await fw.releaseRunEgress('airdd2-run-b');
    expect(execCalls.filter((call) => call.args[0] === 'del')).toEqual([
      { binary: 'ipset', args: ['del', EGRESS_IPSET_NAME, '13.107.21.200', '-exist'] },
      { binary: 'ipset', args: ['del', EGRESS_IPSET_NAME, '204.79.197.200', '-exist'] },
    ]);
    expect(await readdir(stateDir)).toEqual([]);
    // Idempotent : second release sur conteneur inconnu ne plante pas.
    await fw.releaseRunEgress('airdd2-run-b');
    await fw.releaseRunEgress('airdd2-ghost');
  });

  it('sweep : libère uniquement les conteneurs morts', async () => {
    const fw = makeFirewall();
    await fw.provisionRunEgress('airdd2-alive', ['bing.com']);
    await fw.provisionRunEgress('airdd2-dead', ['bing.com']);
    execCalls.length = 0;
    await fw.sweepStaleRunEgress(async (name) => name === 'airdd2-alive');
    expect(await readdir(stateDir)).toEqual(['airdd2-alive.json']);
  });
});
