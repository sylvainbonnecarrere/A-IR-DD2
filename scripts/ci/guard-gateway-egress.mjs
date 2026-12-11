#!/usr/bin/env node
/**
 * guard-gateway-egress — US-J10-12 : garde-fou CI de la barrière egress L3/L4
 * côté hôte gateway (Option A, iptables/ipset via DOCKER-USER).
 *
 * Vérifie (sans root, sans docker daemon) :
 *   1. le script hôte `backend/docker/gateway-egress-setup.sh` existe, est
 *      syntaxiquement valide (`bash -n`) et son `--self-test` passe (spec
 *      déterministe + invariants de sécurité : drop par défaut, plages privées,
 *      DNS épinglés, ipset, aucun ACCEPT) ;
 *   2. parité des constantes entre le script shell et le module TS
 *      `gatewayEgressFirewall.ts` (ipset, chaînes, interface, DNS, CIDRs, ports) ;
 *   3. le câblage gateway est présent (DockerGatewayServer provisionne/libère,
 *      dockerGatewayMain installe HostGatewayEgressFirewall) ;
 *   4. le job CI `j10-egress-sandbox-it` existe dans .github/workflows/ci.yml ;
 *   5. le runbook et l'insight US-J10-12 sont déposés.
 *
 * Usage :
 *   node scripts/ci/guard-gateway-egress.mjs              # scan du repo (exit 1 si violation)
 *   node scripts/ci/guard-gateway-egress.mjs --self-test  # dérive contrôlée bloquée -> exit 1 attendu
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const SETUP_SCRIPT = 'backend/docker/gateway-egress-setup.sh';
const FIREWALL_TS = 'backend/src/services/runtime/gatewayEgressFirewall.ts';
const SERVER_TS = 'backend/src/services/runtime/DockerGatewayServer.ts';
const MAIN_TS = 'backend/src/services/runtime/dockerGatewayMain.ts';
const CI_YML = '.github/workflows/ci.yml';
const RUNBOOK = 'Guides/Features/J10-RUNTIME/runbook-j10-12-egress.md';
const INSIGHT_RE = /^Guides\/Features\/J10-RUNTIME\/insight\/insight-1[6-9]-.*egress.*\.md$/;

/** Constantes attendues en parité script shell <-> module TS. */
const PARITY_TOKENS = [
  'airdd2-egress-allowed',
  'AIRDD2-EGRESS',
  'docker0',
  '1.1.1.1',
  '8.8.8.8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '100.64.0.0/10',
  'fc00::/7',
  'fe80::/10',
];

export function scanGatewayEgress(rootDir) {
  const violations = [];
  const read = (rel) => {
    const full = path.join(rootDir, rel);
    if (!existsSync(full)) {
      violations.push(`${rel}: fichier absent`);
      return '';
    }
    return readFileSync(full, 'utf8');
  };

  const script = read(SETUP_SCRIPT);
  if (script) {
    try {
      execFileSync('bash', ['-n', path.join(rootDir, SETUP_SCRIPT)], { stdio: 'pipe' });
    } catch (error) {
      violations.push(`${SETUP_SCRIPT}: bash -n échoué (${error.status})`);
    }
    try {
      execFileSync('bash', [path.join(rootDir, SETUP_SCRIPT), '--self-test'], { stdio: 'pipe' });
    } catch {
      violations.push(`${SETUP_SCRIPT}: --self-test a échoué (invariants egress manquants)`);
    }
    for (const token of PARITY_TOKENS) {
      if (!script.includes(token)) violations.push(`${SETUP_SCRIPT}: token absent: ${token}`);
    }
    if (/^\s*-j ACCEPT/m.test(script.replace(/self_test[\s\S]*$/, ''))) {
      violations.push(`${SETUP_SCRIPT}: un ACCEPT inattendu dans les règles gérées`);
    }
  }

  const firewall = read(FIREWALL_TS);
  for (const token of PARITY_TOKENS) {
    if (firewall && !firewall.includes(token)) violations.push(`${FIREWALL_TS}: token absent: ${token}`);
  }
  if (script && !script.includes('80,443')) violations.push(`${SETUP_SCRIPT}: ports egress 80,443 absents`);
  if (firewall && !firewall.includes('EGRESS_ALLOWED_PORTS = [80, 443]'))
    violations.push(`${FIREWALL_TS}: EGRESS_ALLOWED_PORTS [80, 443] absent`);
  for (const symbol of [
    'EGRESS_IPSET_NAME',
    'resolveEgressAllowlistIps',
    'parseRunEgressFile',
    'planIpsetRemoval',
    'downgradeRunToNetworkNone',
  ]) {
    if (firewall && !firewall.includes(symbol)) violations.push(`${FIREWALL_TS}: export manquant: ${symbol}`);
  }

  const server = read(SERVER_TS);
  for (const token of ['egressFirewall', 'provisionRunEgress', 'releaseRunEgress', 'downgradeRunToNetworkNone']) {
    if (server && !server.includes(token)) violations.push(`${SERVER_TS}: câblage manquant: ${token}`);
  }

  const main = read(MAIN_TS);
  if (main && !main.includes('HostGatewayEgressFirewall')) {
    violations.push(`${MAIN_TS}: HostGatewayEgressFirewall non instancié`);
  }

  const ci = read(CI_YML);
  if (ci && !ci.includes('j10-egress-sandbox-it')) {
    violations.push(`${CI_YML}: job j10-egress-sandbox-it absent`);
  }

  if (read(RUNBOOK).length === 0) violations.push(`${RUNBOOK}: runbook absent`);

  let insightFound = false;
  try {
    const insightDir = path.join(rootDir, 'Guides/Features/J10-RUNTIME/insight');
    insightFound = readdirSync(insightDir).some((name) => INSIGHT_RE.test(`Guides/Features/J10-RUNTIME/insight/${name}`));
  } catch {
    insightFound = false;
  }
  if (!insightFound) violations.push('insight-1x-*egress*.md absent dans Guides/Features/J10-RUNTIME/insight/');

  return violations;
}

function main() {
  const rootDir = process.cwd();
  if (process.argv.includes('--self-test')) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-gateway-egress-'));
    try {
      const scriptPath = path.join(tmp, SETUP_SCRIPT);
      copyFileSync(path.join(rootDir, SETUP_SCRIPT), scriptPath);
      const mutated = readFileSync(scriptPath, 'utf8').replace('-i ${BRIDGE_IFACE} -j DROP', '-i ${BRIDGE_IFACE} -j ACCEPT');
      writeFileSync(scriptPath, mutated);
      execFileSync('bash', [scriptPath, '--self-test'], { stdio: 'pipe' });
      console.error("self-test FAILED: la dérive contrôlée (ACCEPT) n'a pas été bloquée");
      process.exit(0);
    } catch {
      // Convention gate : dérive contrôlée bloquée => exit 1 ATTENDU (le step CI
      // échoue si le self-test sort 0).
      console.log('self-test OK: dérive contrôlée bloquée (exit 1 attendu)');
      process.exit(1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const violations = scanGatewayEgress(rootDir);
  if (violations.length > 0) {
    for (const violation of violations) console.error(`FAIL ${violation}`);
    process.exit(1);
  }
  console.log('OK barrière egress L3/L4 gateway (script idempotent, parité TS, câblage, CI, runbook, insight)');
}

main();
