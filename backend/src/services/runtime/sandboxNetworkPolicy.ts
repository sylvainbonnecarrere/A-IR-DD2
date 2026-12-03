import { WEB_SEARCH_ENGINE_VALUES } from '../../schemas/web-search-params.schema';
import type { UserToolNetworkMode } from '../../models/UserTool.model';

/**
 * Politique réseau de la sandbox — stratégie PAR OUTIL (pattern Policy/Strategy),
 * pas un flag global (US-J9-00, revue archis 2026-12-02) :
 *
 * - `none` par défaut : `--network=none`, aucun egress ;
 * - `restricted` uniquement quand la politique de l'outil déclare une allowlist
 *   d'egress (domaines), appliquée via un egress filtré (DNS épinglés +
 *   allowlist transmise au conteneur et appliquée par le garde-fou des wrappers
 *   `runtimeWrappers.ts`). Un outil `restricted` SANS allowlist connue retombe
 *   sur `none` (deny-by-default).
 *
 * Domaine pur : aucune dépendance Docker/Express/Mongoose, testable unitairement.
 */

export type SandboxNetworkMode = UserToolNetworkMode;

export interface SandboxNetworkPolicy {
  mode: SandboxNetworkMode;
  /** Domaines autorisés en egress quand `mode === 'restricted'` (match par suffixe : `bing.com` couvre `www.bing.com`). */
  egressAllowlist: readonly string[];
}

/** UID/GID non-root des images runtime (`USER sandbox`, uid 10001 — voir les Dockerfile de backend/docker/runtime). */
export const SANDBOX_NON_ROOT_USER = '10001:10001';

/** Résolveurs DNS publics épinglés pour le mode `restricted` (évite un résolveur arbitraire côté hôte). */
export const SANDBOX_EGRESS_DNS_SERVERS = ['1.1.1.1', '8.8.8.8'] as const;

/**
 * Allowlist d'egress par fonction native (stratégie par outil).
 * `web_search_py` a besoin des moteurs de recherche déclarés dans le contrat
 * `web-search-params.schema.ts` (source de vérité unique).
 */
const NATIVE_TOOL_EGRESS_ALLOWLIST: Record<string, readonly string[]> = {
  web_search_py: WEB_SEARCH_ENGINE_VALUES,
};

export interface ResolveSandboxNetworkPolicyInput {
  networkMode?: SandboxNetworkMode | null;
  functionName?: string | null;
  origin?: string | null;
}

/**
 * Résout la politique réseau effective d'une exécution. Fonction pure.
 * Deny-by-default : `restricted` sans allowlist d'outil connue => `none`.
 */
export function resolveSandboxNetworkPolicy(input: ResolveSandboxNetworkPolicyInput): SandboxNetworkPolicy {
  if (input.networkMode !== 'restricted') {
    return { mode: 'none', egressAllowlist: [] };
  }
  const allowlist = input.origin === 'native' && input.functionName ? NATIVE_TOOL_EGRESS_ALLOWLIST[input.functionName] : undefined;
  if (!allowlist || allowlist.length === 0) {
    return { mode: 'none', egressAllowlist: [] };
  }
  return { mode: 'restricted', egressAllowlist: allowlist };
}

/** Sérialise l'allowlist pour la variable d'env `SANDBOX_EGRESS_ALLOWLIST` (JSON). */
export function buildEgressAllowlistEnvValue(policy: SandboxNetworkPolicy): string {
  return JSON.stringify([...policy.egressAllowlist]);
}

/** Vrai si `host` est une IP littérale (v4 ou v6). */
export function isIpLiteral(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (normalized.includes(':')) return true; // IPv6
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(normalized);
}

/**
 * Vrai si `host` désigne une adresse privée/interne/loopback (SSRF) :
 * plages RFC1918 + loopback + link-local + CGNAT + métadonnées cloud + `localhost`.
 * Fonction pure.
 */
export function isPrivateOrInternalAddress(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/\.$/, '');
  if (!normalized) return true;
  if (normalized === 'localhost' || normalized.endsWith('.localhost') || normalized.endsWith('.internal')) return true;
  if (normalized === 'metadata.google.internal') return true;
  if (isIpLiteral(normalized)) {
    const parts = normalized.split('.');
    if (parts.length === 4) {
      const [a, b] = parts.map(Number);
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 169 && b === 254) return true; // link-local / métadonnées cloud
      if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
      if (a === 192 && b === 0) return true; // 192.0.0.0/24
      if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
      return false;
    }
    // IPv6 : loopback, unspecified, ULA, link-local
    return (
      ['::1', '::'].includes(normalized) ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    );
  }
  return false;
}

/**
 * Vrai si `host` est autorisé par l'allowlist d'egress (mode `restricted`) :
 * match exact ou par suffixe de domaine (`bing.com` autorise `www.bing.com`).
 * Les IP littérales et adresses privées ne sont JAMAIS autorisées.
 * Fonction pure.
 */
export function isEgressHostAllowed(host: string, allowlist: readonly string[]): boolean {
  const normalized = host.trim().toLowerCase().replace(/\.$/, '');
  if (!normalized) return false;
  if (isIpLiteral(normalized) || isPrivateOrInternalAddress(normalized)) return false;
  return allowlist.some((entry) => {
    const domain = entry.trim().toLowerCase().replace(/\.$/, '');
    return normalized === domain || normalized.endsWith(`.${domain}`);
  });
}
