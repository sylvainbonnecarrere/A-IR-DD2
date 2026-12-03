import {
  SANDBOX_EGRESS_DNS_SERVERS,
  SANDBOX_NON_ROOT_USER,
  buildEgressAllowlistEnvValue,
  isEgressHostAllowed,
  isIpLiteral,
  isPrivateOrInternalAddress,
  resolveSandboxNetworkPolicy,
} from '../services/runtime/sandboxNetworkPolicy';
import { WEB_SEARCH_ENGINE_VALUES } from '../schemas/web-search-params.schema';
import { buildEgressGuardNode, buildEgressGuardPython, buildTypescriptWrapper } from '../services/runtime/runtimeWrappers';

describe('resolveSandboxNetworkPolicy (stratégie par outil, deny-by-default)', () => {
  it('none par défaut, quoi que dise le contrat', () => {
    expect(resolveSandboxNetworkPolicy({ networkMode: 'none', functionName: 'web_search_py', origin: 'native' })).toEqual({
      mode: 'none',
      egressAllowlist: [],
    });
    expect(resolveSandboxNetworkPolicy({ networkMode: undefined })).toEqual({ mode: 'none', egressAllowlist: [] });
  });

  it('restricted + outil natif avec allowlist (web_search_py) => restricted avec les moteurs du contrat', () => {
    const policy = resolveSandboxNetworkPolicy({ networkMode: 'restricted', functionName: 'web_search_py', origin: 'native' });
    expect(policy.mode).toBe('restricted');
    expect([...policy.egressAllowlist]).toEqual([...WEB_SEARCH_ENGINE_VALUES]);
  });

  it('restricted sans allowlist connue (outil custom ou natif inconnu) => retombe en none (deny-by-default)', () => {
    expect(resolveSandboxNetworkPolicy({ networkMode: 'restricted', functionName: 'ts_echo', origin: 'custom' }).mode).toBe('none');
    expect(resolveSandboxNetworkPolicy({ networkMode: 'restricted', functionName: 'inconnu', origin: 'native' }).mode).toBe('none');
    expect(resolveSandboxNetworkPolicy({ networkMode: 'restricted', functionName: 'web_search_py', origin: 'custom' }).mode).toBe('none');
  });

  it('constantes de hardening : user non-root 10001:10001 + DNS épinglés', () => {
    expect(SANDBOX_NON_ROOT_USER).toBe('10001:10001');
    expect([...SANDBOX_EGRESS_DNS_SERVERS]).toEqual(['1.1.1.1', '8.8.8.8']);
  });

  it('buildEgressAllowlistEnvValue sérialise la allowlist en JSON', () => {
    const policy = resolveSandboxNetworkPolicy({ networkMode: 'restricted', functionName: 'web_search_py', origin: 'native' });
    expect(JSON.parse(buildEgressAllowlistEnvValue(policy))).toContain('duckduckgo.com');
  });
});

describe('isEgressHostAllowed / isPrivateOrInternalAddress / isIpLiteral (fonctions pures)', () => {
  const allowlist = ['duckduckgo.com', 'bing.com'];

  it('autorise le domaine exact et ses sous-domaines, refuse le reste', () => {
    expect(isEgressHostAllowed('duckduckgo.com', allowlist)).toBe(true);
    expect(isEgressHostAllowed('html.duckduckgo.com', allowlist)).toBe(true);
    expect(isEgressHostAllowed('WWW.BING.COM.', allowlist)).toBe(true);
    expect(isEgressHostAllowed('example.com', allowlist)).toBe(false);
    expect(isEgressHostAllowed('duckduckgo.com.evil.com', allowlist)).toBe(false);
    expect(isEgressHostAllowed('notbing.com', allowlist)).toBe(false);
  });

  it('refuse toujours les IP littérales et adresses privées en mode restricted', () => {
    expect(isEgressHostAllowed('1.2.3.4', allowlist)).toBe(false);
    expect(isEgressHostAllowed('127.0.0.1', allowlist)).toBe(false);
    expect(isEgressHostAllowed('169.254.169.254', allowlist)).toBe(false);
    expect(isEgressHostAllowed('localhost', allowlist)).toBe(false);
  });

  it('isPrivateOrInternalAddress couvre RFC1918, loopback, link-local, CGNAT, métadonnées, IPv6', () => {
    for (const host of [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      'localhost',
      'foo.internal',
      '::1',
      'fd00::1',
      'fe80::1',
    ]) {
      expect(isPrivateOrInternalAddress(host)).toBe(true);
    }
    for (const host of ['8.8.8.8', '1.1.1.1', 'duckduckgo.com', '2606:4700:4700::1111']) {
      expect(isPrivateOrInternalAddress(host)).toBe(false);
    }
  });

  it('isIpLiteral distingue IP et domaine', () => {
    expect(isIpLiteral('1.2.3.4')).toBe(true);
    expect(isIpLiteral('::1')).toBe(true);
    expect(isIpLiteral('example.com')).toBe(false);
  });
});

describe("garde-fous d'egress des wrappers (US-J9-00)", () => {
  it('les 3 wrappers embarquent le garde-fou', () => {
    expect(buildTypescriptWrapper()).toContain('SANDBOX_EGRESS_ALLOWLIST');
    expect(buildTypescriptWrapper()).toContain('_egNet.Socket.prototype.connect');
    expect(buildEgressGuardPython()).toContain('_eg_socket.socket.connect = _eg_guarded_connect');
  });

  it("le garde-fou Node bloque tout en mode none et n'autorise que l'allowlist en restricted", () => {
    const guard = buildEgressGuardNode();
    expect(guard).toContain('if (_egMode === "none") return true;');
    expect(guard).toContain('h.endsWith("." + d)');
  });

  it('le garde-fou Python bloque tout en mode none, patch connect + getaddrinfo, allowlist par nom ET par IP résolue', () => {
    const guard = buildEgressGuardPython();
    expect(guard).toContain('if _EG_MODE == "none":');
    expect(guard).toContain('_eg_socket.socket.connect = _eg_guarded_connect');
    expect(guard).toContain('_eg_socket.getaddrinfo = _eg_guarded_getaddrinfo');
    expect(guard).toContain('return any(h == d or h.endswith("." + d) for d in _EG_ALLOWLIST)');
    expect(guard).toContain('return str(ip) in _EG_ALLOWED_IPS');
  });
});
