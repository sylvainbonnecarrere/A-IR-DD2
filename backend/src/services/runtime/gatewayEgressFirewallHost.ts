import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import { lookup } from 'dns/promises';
import path from 'path';
import {
  buildIpsetAddCommands,
  buildIpsetDelCommands,
  buildRunEgressFile,
  parseRunEgressFile,
  planIpsetRemoval,
  resolveEgressAllowlistIps,
  runEgressFileName,
  RUN_CONTAINER_NAME_PATTERN,
  type EgressDomainLookup,
  type GatewayEgressFirewallPort,
} from './gatewayEgressFirewall';

/**
 * Implémentation HÔTE de la barrière egress L3/L4 (US-J10-12, Option A) :
 * le gateway (processus Node sur l'hôte docker) écrit un fichier d'état PAR
 * RUN dans `stateDir` et pousse les IPs résolues dans l'ipset
 * `airdd2-egress-allowed` via la CLI `ipset`. Les règles de base (chaîne
 * DOCKER-USER) sont installées UNE fois par l'opérateur via
 * `backend/docker/gateway-egress-setup.sh` — jamais au boot d'un conteneur.
 *
 * Fail-closed : résolution vide, fichier illisible ou échec ipset => `ok:false`
 * (le serveur rétrograde le conteneur en `none`) ; retrait idempotent avec
 * refcount entre runs (aucune fuite de règles, aucune coupure prématurée).
 */

export const DEFAULT_EGRESS_STATE_DIR = '/var/lib/airdd2/gateway-egress';

export interface HostGatewayEgressFirewallOptions {
  stateDir?: string;
  ipsetBinary?: string;
  lookup?: EgressDomainLookup;
  exec?: (binary: string, args: string[]) => Promise<{ exitCode: number; stderr: string }>;
}

function defaultExec(binary: string, args: string[]): Promise<{ exitCode: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { timeout: 10_000 }, (error, _stdout, stderr) => {
      if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'number') {
        resolve({ exitCode: error.code, stderr: String(stderr ?? error.message) });
        return;
      }
      if (error) {
        reject(error);
        return;
      }
      resolve({ exitCode: 0, stderr: String(stderr ?? '') });
    });
  });
}

async function defaultLookup(domain: string): Promise<readonly string[]> {
  const records = await lookup(domain, { all: true });
  return records.map((record) => record.address);
}

export class HostGatewayEgressFirewall implements GatewayEgressFirewallPort {
  private readonly stateDir: string;
  private readonly ipsetBinary: string;
  private readonly lookupFn: EgressDomainLookup;
  private readonly execFn: NonNullable<HostGatewayEgressFirewallOptions['exec']>;

  constructor(options: HostGatewayEgressFirewallOptions = {}) {
    this.stateDir = options.stateDir ?? process.env.AIRDD2_GATEWAY_EGRESS_DIR?.trim() ?? DEFAULT_EGRESS_STATE_DIR;
    this.ipsetBinary = options.ipsetBinary ?? 'ipset';
    this.lookupFn = options.lookup ?? defaultLookup;
    this.execFn = options.exec ?? defaultExec;
  }

  private filePath(containerName: string): string {
    return path.join(this.stateDir, runEgressFileName(containerName));
  }

  private async runIpset(args: string[]): Promise<void> {
    const result = await this.execFn(this.ipsetBinary, args);
    if (result.exitCode !== 0) {
      throw new Error(`ipset ${args[0]} failed (exit ${result.exitCode}): ${result.stderr.trim()}`);
    }
  }

  private async readAllRunFiles(): Promise<Array<{ containerName: string; file: ReturnType<typeof parseRunEgressFile> }>> {
    let entries: string[] = [];
    try {
      entries = await fs.readdir(this.stateDir);
    } catch {
      return [];
    }
    const result: Array<{ containerName: string; file: ReturnType<typeof parseRunEgressFile> }> = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const containerName = entry.slice(0, -'.json'.length);
      if (!RUN_CONTAINER_NAME_PATTERN.test(containerName)) continue;
      let content = '';
      try {
        content = await fs.readFile(this.filePath(containerName), 'utf8');
      } catch {
        continue;
      }
      result.push({ containerName, file: parseRunEgressFile(containerName, content) });
    }
    return result;
  }

  async provisionRunEgress(
    containerName: string,
    allowlist: readonly string[],
  ): Promise<{ ok: true; ips: string[] } | { ok: false; reason: string }> {
    if (!RUN_CONTAINER_NAME_PATTERN.test(containerName)) {
      return { ok: false, reason: 'invalid container name' };
    }
    const ips = await resolveEgressAllowlistIps(allowlist, this.lookupFn);
    if (ips.length === 0) {
      return { ok: false, reason: 'allowlist resolved to zero public IPs (fail-closed)' };
    }
    try {
      await fs.mkdir(this.stateDir, { recursive: true });
      const target = this.filePath(containerName);
      const temporary = `${target}.${process.pid}.tmp`;
      await fs.writeFile(temporary, buildRunEgressFile(containerName, ips), { mode: 0o640 });
      await fs.rename(temporary, target);
    } catch (error) {
      return { ok: false, reason: `state file write failed: ${error instanceof Error ? error.message : String(error)}` };
    }
    try {
      for (const command of buildIpsetAddCommands(ips)) {
        await this.runIpset(command);
      }
    } catch (error) {
      await fs.unlink(this.filePath(containerName)).catch(() => undefined);
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
    return { ok: true, ips };
  }

  async releaseRunEgress(containerName: string): Promise<void> {
    if (!RUN_CONTAINER_NAME_PATTERN.test(containerName)) return;
    const all = await this.readAllRunFiles();
    const toRemove = planIpsetRemoval(containerName, all);
    for (const command of buildIpsetDelCommands(toRemove)) {
      await this.runIpset(command).catch(() => undefined);
    }
    await fs.unlink(this.filePath(containerName)).catch(() => undefined);
  }

  async sweepStaleRunEgress(isContainerRunning: (containerName: string) => Promise<boolean>): Promise<void> {
    const all = await this.readAllRunFiles();
    for (const entry of all) {
      let running = false;
      try {
        running = await isContainerRunning(entry.containerName);
      } catch {
        continue;
      }
      if (!running) {
        await this.releaseRunEgress(entry.containerName);
      }
    }
  }
}
