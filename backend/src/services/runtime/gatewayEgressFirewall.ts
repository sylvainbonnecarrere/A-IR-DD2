import { isIpLiteral, isPrivateOrInternalAddress } from './sandboxNetworkPolicy';

/**
 * Barrière egress L3/L4 côté hôte gateway (US-J10-12, Option A) — module PUR.
 *
 * Choix (documenté dans insight-16) : règles `iptables`/`ip6tables` dans la
 * chaîne `DOCKER-USER` de l'hôte gateway, scopées à l'interface `docker0`
 * (pont par défaut = uniquement les conteneurs sandbox `restricted` ; le réseau
 * compose `a-ir-dd2-network` de MongoDB n'est PAS touché), avec un ipset
 * `airdd2-egress-allowed` alimenté PAR RUN par le gateway au lancement du
 * conteneur (IPs résolues à la création, figées — anti-DNS-rebinding) et
 * retiré à la destruction (refcount entre runs via les fichiers d'état).
 *
 * Fail-closed : allowlist illisible/vide/résolution vide => aucune IP dans
 * l'ipset => le conteneur `restricted` retombe en `none` côté policy et reste
 * bloqué au noyau quoi qu'il arrive (drop par défaut sur docker0).
 *
 * Ce module ne dépend NI de Docker NI du filesystem : toute l'I/O est injectée
 * (port `GatewayEgressFirewallPort`), testable unitairement.
 */

/** Nom de l'ipset (hash:ip) contenant les IPs egress autorisées des runs actifs. */
export const EGRESS_IPSET_NAME = 'airdd2-egress-allowed';

/** Chaîne iptables v4 dédiée, sautée depuis DOCKER-USER. */
export const EGRESS_CHAIN_V4 = 'AIRDD2-EGRESS';

/** Chaîne ip6tables dédiée, sautée depuis DOCKER-USER. */
export const EGRESS_CHAIN_V6 = 'AIRDD2-EGRESS-V6';

/** Interface du pont docker par défaut : seules les sandboxes `restricted` y sont. */
export const EGRESS_BRIDGE_IFACE = 'docker0';

/** Ports egress autorisés vers les IPs de l'allowlist (HTTP/HTTPS). */
export const EGRESS_ALLOWED_PORTS = [80, 443] as const;

/** Résolveurs DNS épinglés autorisés depuis docker0 (UDP+TCP 53). */
export const EGRESS_DNS_SERVERS = ['1.1.1.1', '8.8.8.8'] as const;

/** Plafond d'IPs résolues par run (fail-closed anti-DoS DNS). */
export const MAX_EGRESS_IPS_PER_RUN = 64;

/**
 * Plages privées/interdites bloquées explicitement (défense en profondeur avant
 * la règle ipset + drop par défaut) : RFC1918, loopback, link-local, CGNAT,
 * métadonnées cloud, benchmarks, multicast/unspecified + équivalents IPv6.
 */
export const BLOCKED_PRIVATE_RANGES_V4: readonly string[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '224.0.0.0/4',
];

export const BLOCKED_PRIVATE_RANGES_V6: readonly string[] = ['::/128', '::1/128', 'fc00::/7', 'fe80::/10', 'ff00::/8'];

/** Nom de conteneur sandbox valide (miroir du pattern du serveur gateway). */
export const RUN_CONTAINER_NAME_PATTERN = /^airdd2-[A-Za-z0-9_.-]{1,63}$/;

export type EgressDomainLookup = (domain: string) => Promise<readonly string[]>;

export interface RunEgressFile {
  version: 1;
  containerName: string;
  createdAt: string;
  ips: string[];
}

export type GatewayEgressFirewallPort = {
  /**
   * Provisionnement fail-closed au lancement : résout l'allowlist, écrit le
   * fichier d'état par run et pousse les IPs dans l'ipset. `ok:false` si la
   * résolution est vide ou si l'écriture/application échoue (le serveur
   * rétrograde alors le conteneur en `none`).
   */
  provisionRunEgress(
    containerName: string,
    allowlist: readonly string[],
  ): Promise<{ ok: true; ips: string[] } | { ok: false; reason: string }>;
  /** Retrait idempotent à la destruction du conteneur (refcount entre runs). */
  releaseRunEgress(containerName: string): Promise<void>;
  /** Sweep best-effort au démarrage : libère les entrées des conteneurs morts. */
  sweepStaleRunEgress(isContainerRunning: (containerName: string) => Promise<boolean>): Promise<void>;
};

/**
 * Résout les domaines de l'allowlist en un set d'IPs figé, fail-closed :
 * domaine non résolvable => aucune IP ; IP privée/interne => filtrée ;
 * dédoublonnage + tri + plafond. Zéro IP => le caller traite fail-closed.
 */
export async function resolveEgressAllowlistIps(
  domains: readonly string[],
  lookup: EgressDomainLookup,
  maxIps: number = MAX_EGRESS_IPS_PER_RUN,
): Promise<string[]> {
  const ips = new Set<string>();
  for (const domain of domains) {
    const normalized = domain.trim().toLowerCase().replace(/\.$/, '');
    if (!normalized || isIpLiteral(normalized) || isPrivateOrInternalAddress(normalized)) continue;
    let resolved: readonly string[] = [];
    try {
      resolved = await lookup(normalized);
    } catch {
      continue;
    }
    for (const address of resolved) {
      const ip = String(address).trim().toLowerCase();
      if (!isIpLiteral(ip) || isPrivateOrInternalAddress(ip)) continue;
      ips.add(ip);
    }
  }
  return [...ips].sort().slice(0, Math.max(0, maxIps));
}

/** Vrai si `ip` est une IP littérale publique (jamais privée/interne). */
export function isAllowedEgressIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  return isIpLiteral(normalized) && !isPrivateOrInternalAddress(normalized);
}

/**
 * Spec golden des règles hôte (v4) appliquées par
 * `backend/docker/gateway-egress-setup.sh` — rendue déterministe pour les
 * tests snapshot et le garde-fou CI (parité script <-> constantes TS).
 * Ordre : drops privées explicites > DNS épinglés > allowlist ipset > drop.
 */
export function buildHostRuleSpecV4(): string[] {
  const rules: string[] = [];
  for (const cidr of BLOCKED_PRIVATE_RANGES_V4) {
    rules.push(`-i ${EGRESS_BRIDGE_IFACE} -d ${cidr} -j DROP`);
  }
  for (const dns of EGRESS_DNS_SERVERS) {
    rules.push(`-i ${EGRESS_BRIDGE_IFACE} -p udp -d ${dns} --dport 53 -j RETURN`);
    rules.push(`-i ${EGRESS_BRIDGE_IFACE} -p tcp -d ${dns} --dport 53 -j RETURN`);
  }
  rules.push(
    `-i ${EGRESS_BRIDGE_IFACE} -p tcp -m multiport --dports ${EGRESS_ALLOWED_PORTS.join(',')} -m set --match-set ${EGRESS_IPSET_NAME} dst -j RETURN`,
  );
  rules.push(`-i ${EGRESS_BRIDGE_IFACE} -m limit --limit 10/min -j LOG --log-prefix "airdd2-egress-drop " --log-level 4`);
  rules.push(`-i ${EGRESS_BRIDGE_IFACE} -j DROP`);
  return rules;
}

/** Spec golden v6 : drop de tout ce qui sort de docker0 en IPv6 (DNS épinglés sont v4). */
export function buildHostRuleSpecV6(): string[] {
  const rules: string[] = [];
  for (const cidr of BLOCKED_PRIVATE_RANGES_V6) {
    rules.push(`-i ${EGRESS_BRIDGE_IFACE} -d ${cidr} -j DROP`);
  }
  rules.push(`-i ${EGRESS_BRIDGE_IFACE} -j DROP`);
  return rules;
}

/** Nom de fichier d'état par run (le nom de conteneur est déjà validé). */
export function runEgressFileName(containerName: string): string {
  return `${containerName}.json`;
}

/** Sérialise le fichier d'état par run. */
export function buildRunEgressFile(containerName: string, ips: readonly string[], now: Date = new Date()): string {
  const file: RunEgressFile = { version: 1, containerName, createdAt: now.toISOString(), ips: [...ips].sort() };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/**
 * Parse fail-closed d'un fichier d'état par run : toute incohérence (JSON
 * invalide, version, nom, IPs invalides ou au-delà du plafond) => `null`.
 */
export function parseRunEgressFile(containerName: string, content: string): RunEgressFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const file = parsed as Record<string, unknown>;
  if (file.version !== 1 || file.containerName !== containerName || typeof file.createdAt !== 'string') return null;
  if (!Array.isArray(file.ips) || file.ips.length > MAX_EGRESS_IPS_PER_RUN) return null;
  const ips = file.ips.filter((ip): ip is string => typeof ip === 'string' && isAllowedEgressIp(ip));
  if (ips.length !== file.ips.length) return null;
  return { version: 1, containerName, createdAt: file.createdAt, ips: [...ips].sort() };
}

/**
 * Extrait l'intention réseau d'une commande `docker run` du protocole gateway :
 * nom de conteneur + mode + allowlist d'egress transmis par le runner.
 */
export function extractRunNetworkIntent(args: readonly string[]): {
  containerName: string;
  mode: 'restricted' | 'none';
  allowlist: string[];
} | null {
  if (args[0] !== 'run') return null;
  const name = args.find((argument) => argument.startsWith('--name='))?.slice('--name='.length);
  if (!name || !RUN_CONTAINER_NAME_PATTERN.test(name)) return null;
  let mode: 'restricted' | 'none' = 'none';
  let allowlist: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const envValue = argument.startsWith('--env=')
      ? argument.slice('--env='.length)
      : argument === '--env' || argument === '-e'
        ? args[index + 1]
        : undefined;
    if (envValue === undefined) continue;
    if (envValue.startsWith('SANDBOX_NETWORK_MODE=')) {
      const value = envValue.slice('SANDBOX_NETWORK_MODE='.length);
      mode = value === 'restricted' ? 'restricted' : 'none';
    }
    if (envValue.startsWith('SANDBOX_EGRESS_ALLOWLIST=')) {
      try {
        const parsed: unknown = JSON.parse(envValue.slice('SANDBOX_EGRESS_ALLOWLIST='.length));
        if (Array.isArray(parsed)) {
          allowlist = parsed.filter((entry): entry is string => typeof entry === 'string');
        }
      } catch {
        allowlist = [];
      }
    }
  }
  return { containerName: name, mode, allowlist };
}

/**
 * Rétrograde fail-closed une commande `run` en `none` : `--network=none`,
 * flags `--dns` retirés, env `SANDBOX_NETWORK_MODE=none` et allowlist
 * retirée. Le résultat reste validable par `isAllowedCommand`.
 */
export function downgradeRunToNetworkNone(args: readonly string[]): string[] {
  const result: string[] = [];
  let networkSeen = false;
  let modeEnvSeen = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--network' || argument.startsWith('--network=')) {
      if (!networkSeen) {
        result.push('--network=none');
        networkSeen = true;
      }
      continue;
    }
    if (argument === '--dns' || argument.startsWith('--dns=')) {
      if (argument === '--dns') index += 1;
      continue;
    }
    if (argument === '--env' || argument === '-e') {
      const value = args[index + 1];
      index += 1;
      if (typeof value !== 'string') continue;
      if (value.startsWith('SANDBOX_NETWORK_MODE=')) {
        if (!modeEnvSeen) {
          result.push('--env', 'SANDBOX_NETWORK_MODE=none');
          modeEnvSeen = true;
        }
        continue;
      }
      if (value.startsWith('SANDBOX_EGRESS_ALLOWLIST=')) continue;
      result.push(argument, value);
      continue;
    }
    if (argument.startsWith('--env=')) {
      const value = argument.slice('--env='.length);
      if (value.startsWith('SANDBOX_NETWORK_MODE=')) {
        if (!modeEnvSeen) {
          result.push('--env=SANDBOX_NETWORK_MODE=none');
          modeEnvSeen = true;
        }
        continue;
      }
      if (value.startsWith('SANDBOX_EGRESS_ALLOWLIST=')) continue;
      result.push(argument);
      continue;
    }
    result.push(argument);
  }
  if (!networkSeen) {
    const runIndex = result.indexOf('run');
    result.splice(runIndex + 1, 0, '--network=none');
  }
  return result;
}

/** Commandes ipset pour appliquer les IPs d'un run (idempotentes, `-exist`). */
export function buildIpsetAddCommands(ips: readonly string[]): string[][] {
  return ips.map((ip) => ['add', EGRESS_IPSET_NAME, ip, '-exist']);
}

/** Commandes ipset pour retirer les IPs d'un run (idempotentes, `-exist`). */
export function buildIpsetDelCommands(ips: readonly string[]): string[][] {
  return ips.map((ip) => ['del', EGRESS_IPSET_NAME, ip, '-exist']);
}

/**
 * Plan de retrait refcounté : étant donné les fichiers d'état de TOUS les
 * runs (conteneur -> IPs), seules les IPs du run détruit qui ne sont plus
 * référencées par aucun autre run sont retirées de l'ipset (évite de couper
 * l'egress d'un run concurrent partageant la même IP résolue).
 */
export function planIpsetRemoval(
  containerName: string,
  allRunFiles: ReadonlyArray<{ containerName: string; file: RunEgressFile | null }>,
): string[] {
  const own = allRunFiles.find((entry) => entry.containerName === containerName)?.file;
  if (!own) return [];
  const stillReferenced = new Set<string>();
  for (const entry of allRunFiles) {
    if (entry.containerName === containerName || !entry.file) continue;
    for (const ip of entry.file.ips) stillReferenced.add(ip);
  }
  return own.ips.filter((ip) => !stillReferenced.has(ip));
}
