import { isAllowedLocalEndpoint, LOCAL_ENDPOINT_POLICY_ERROR } from '../utils/localEndpointPolicy';
import {
  isPrivateOrLoopbackIPv4,
  isPrivateOrLoopbackIPv6,
  parseAllowedLocalHosts,
  validateLocalEndpointUrl,
  validateUrl,
} from '../services/urlValidator';

const ALLOWED_HOSTS_ENV = 'LOCAL_ENDPOINT_ALLOWED_HOSTS';

describe('US-J9-19 — politique endpoints locaux côté serveur (miroir front)', () => {
  let savedAllowlist: string | undefined;

  beforeEach(() => {
    savedAllowlist = process.env[ALLOWED_HOSTS_ENV];
    delete process.env[ALLOWED_HOSTS_ENV];
  });

  afterEach(() => {
    if (savedAllowlist === undefined) {
      delete process.env[ALLOWED_HOSTS_ENV];
    } else {
      process.env[ALLOWED_HOSTS_ENV] = savedAllowlist;
    }
  });

  describe('validateLocalEndpointUrl — cas positifs', () => {
    it.each([
      ['http://localhost:11434', 'loopback'],
      ['http://127.0.0.1:1234', 'loopback v4'],
      ['http://[::1]:11434', 'loopback v6'],
      ['http://192.168.56.1:1234', 'grief QA §3b'],
      ['http://10.0.0.5:1234', '10/8'],
      ['http://172.16.0.1:1234', '172.16/12'],
      ['http://172.31.255.255:1234', '172.16/12 borne haute'],
      ['http://169.254.10.20:1234', 'link-local v4'],
      ['https://192.168.56.1:443', 'https privé'],
      ['http://[fe80::1]:11434', 'link-local v6'],
      ['http://[fd00::1]:1234', 'ULA fd00'],
      ['http://[fc00::1]:1234', 'ULA fc00'],
      ['http://host.docker.internal:1234', 'docker host'],
    ])('accepte %s (%s)', (input: string, _label: string) => {
      expect(validateLocalEndpointUrl(input).valid).toBe(true);
      expect(isAllowedLocalEndpoint(input)).toBe(true);
    });
  });

  describe('validateLocalEndpointUrl — cas négatifs (miroir mission)', () => {
    it.each([
      ['http://8.8.8.8:443', 'IP publique refusée (SSRF externe bloquée)'],
      ['http://2130706433:1234', 'IPv4 décimal déguisée'],
      ['http://0x7f000001:1234', 'IPv4 hex déguisée'],
      ['http://0177.0.0.1:1234', 'IPv4 octale déguisée'],
      ['http://010.0.0.1:1234', 'zéro initial refusé'],
      ['http://localhost.evil.com:1234', 'sous-domaine'],
      ['http://evil.com:1234', 'DNS externe'],
      ['http://user:pass@10.0.0.5:1234', 'credential refusé'],
      ['http://192.168.56.1', 'port manquant'],
      ['http://[0:0:0:0:0:0:0:1]:1234', 'forme IPv6 longue refusée'],
      ['http://[2001:db8::1]:1234', 'IPv6 publique'],
      ['ftp://192.168.56.1:21', 'schéma ftp refusé'],
      ['http://ollama.lan:11434', 'hostname hors allowlist (non configurée)'],
      ['', 'endpoint vide'],
    ])('rejette %s (%s)', (input: string, _label: string) => {
      expect(validateLocalEndpointUrl(input).valid).toBe(false);
      expect(isAllowedLocalEndpoint(input)).toBe(false);
    });
  });

  describe('allowlist serveur LOCAL_ENDPOINT_ALLOWED_HOSTS', () => {
    it('accepte un hostname allowlisté quand configurée, refuse sinon', () => {
      expect(validateLocalEndpointUrl('http://ollama.lan:11434').valid).toBe(false);
      process.env[ALLOWED_HOSTS_ENV] = 'ollama.lan, lmstudio.lan';
      expect(validateLocalEndpointUrl('http://ollama.lan:11434').valid).toBe(true);
      expect(validateLocalEndpointUrl('http://lmstudio.lan:1234').valid).toBe(true);
      expect(validateLocalEndpointUrl('http://sub.ollama.lan:11434').valid).toBe(false);
      expect(validateLocalEndpointUrl('http://ollama.lan.evil.com:11434').valid).toBe(false);
    });

    it('parseAllowedLocalHosts : bornes et assainissement', () => {
      expect(parseAllowedLocalHosts(' Ollama.LAN ,,bad host!,ok.lan')).toEqual(['ollama.lan', 'ok.lan']);
      expect(parseAllowedLocalHosts(Array.from({ length: 50 }, (_, i) => `h${i}.lan`).join(','))).toHaveLength(32);
      expect(parseAllowedLocalHosts(undefined)).toEqual([]);
    });
  });

  describe("classifieurs d'IP littérales", () => {
    it.each([['127.0.0.1'], ['10.0.0.5'], ['172.16.0.1'], ['172.31.9.9'], ['192.168.56.1'], ['169.254.0.1']])(
      'IPv4 privée acceptée : %s',
      (host) => expect(isPrivateOrLoopbackIPv4(host)).toBe(true),
    );
    it.each([['8.8.8.8'], ['172.32.0.1'], ['192.167.1.1'], ['2130706433'], ['0x7f000001'], ['0177.0.0.1'], ['127.1']])(
      'IPv4 refusée : %s',
      (host) => expect(isPrivateOrLoopbackIPv4(host)).toBe(false),
    );
    it.each([['[::1]'], ['[fe80::1]'], ['[fc00::1]'], ['[fd12:3456::1]']])('IPv6 privée acceptée : %s', (host) =>
      expect(isPrivateOrLoopbackIPv6(host)).toBe(true),
    );
    it.each([['[2001:db8::1]'], ['[::2]'], ['[0:0:0:0:0:0:0:1]'], ['[fe80::1%eth0]']])('IPv6 refusée : %s', (host) =>
      expect(isPrivateOrLoopbackIPv6(host)).toBe(false),
    );
  });

  describe('contraintes structurelles du proxy (inchangées)', () => {
    it('refuse search/hash/chemin sur un endpoint local valide par ailleurs', () => {
      expect(isAllowedLocalEndpoint('http://192.168.56.1:1234?x=1')).toBe(false);
      expect(isAllowedLocalEndpoint('http://192.168.56.1:1234#frag')).toBe(false);
      expect(isAllowedLocalEndpoint('http://192.168.56.1:1234/v1/chat/completions')).toBe(false);
    });

    it('LOCAL_ENDPOINT_POLICY_ERROR documente la politique assouplie', () => {
      expect(LOCAL_ENDPOINT_POLICY_ERROR).toMatch(/private\/link-local/);
      expect(LOCAL_ENDPOINT_POLICY_ERROR).toMatch(/LOCAL_ENDPOINT_ALLOWED_HOSTS/);
    });
  });

  describe('garde-fou SSRF web_fetch (validateUrl) — INCHangé et strict', () => {
    it('continue de bloquer TOUTES les IP littérales (même privées) et le non-https', () => {
      expect(() => validateUrl('http://192.168.56.1:1234')).toThrow();
      expect(() => validateUrl('https://192.168.56.1:443')).toThrow(/Internal hosts are not allowed/);
      expect(() => validateUrl('https://8.8.8.8:443')).toThrow(/Internal hosts are not allowed/);
      expect(() => validateUrl('http://example.com')).toThrow(/https/);
      expect(validateUrl('https://example.com')).toBe(true);
    });
  });
});
