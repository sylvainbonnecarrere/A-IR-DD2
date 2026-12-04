import {
  LOCAL_LOOPBACK_HOSTS,
  assertValidLocalEndpoint,
  canUseDirectLocalEndpoint,
  getAllowedLocalHosts,
  isLocalEndpointUrl,
  isPrivateOrLoopbackIPv4,
  isPrivateOrLoopbackIPv6,
  localEndpointRejectionReason,
  normalizeLocalEndpoint,
  parseAllowedLocalHosts,
  validateLocalEndpoint,
} from '../../utils/localEndpointValidation';

const ALLOWED_HOSTS_ENV = 'VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS';

describe('localEndpointValidation (US-SEC-06 assoupli par US-J9-19 — local = loopback + IP privées littérales + allowlist)', () => {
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

  describe('cas positifs — loopback (héritage US-SEC-06)', () => {
    it.each([
      ['http://localhost:11434', 'Ollama par défaut'],
      ['http://127.0.0.1:1234', 'LMStudio par défaut'],
      ['https://localhost:8443', 'https explicite'],
      ['http://[::1]:11434', 'IPv6 loopback entre crochets'],
      ['http://LOCALHOST:1234', 'hôte en capitales (normalisé)'],
      ['  http://localhost:3928  ', 'espaces en périphérie (trim)'],
      ['http://localhost:80', 'port 80 explicite (normalisé par URL, accepté car écrit)'],
      ['https://127.0.0.1:443', 'port 443 explicite'],
      ['http://localhost:1234/v1', 'chemin autorisé'],
      ['http://127.0.0.1:1234/v1/chat/completions', 'chemin API LMStudio'],
    ])('accepte %s (%s)', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(true);
      expect(result.url).toBeInstanceOf(URL);
      expect(isLocalEndpointUrl(input)).toBe(true);
      expect(localEndpointRejectionReason(input)).toBeNull();
    });

    it('expose exactement les hôtes loopback historiques', () => {
      expect([...LOCAL_LOOPBACK_HOSTS].sort()).toEqual(['127.0.0.1', '[::1]', 'localhost']);
    });
  });

  describe('cas positifs — IP littérales privées/loopback (US-J9-19)', () => {
    it.each([
      ['http://192.168.56.1:1234', 'grief QA §3b — Ollama sur une autre machine du LAN'],
      ['http://192.168.1.10:1234', '192.168/16'],
      ['http://10.0.0.5:1234', '10/8 — LMStudio LAN'],
      ['http://10.255.255.254:11434', 'borne haute 10/8'],
      ['http://172.16.0.1:1234', '172.16/12 — borne basse'],
      ['http://172.31.255.255:1234', '172.16/12 — borne haute'],
      ['http://169.254.10.20:1234', '169.254/16 — link-local'],
      ['http://127.0.0.1:1234', '127/8'],
      ['http://127.53.0.9:11434', '127/8 — toute la plage loopback'],
      ['https://192.168.56.1:443', 'https sur IP privée'],
      ['http://[fe80::1]:11434', 'fe80::/10 — link-local v6'],
      ['http://[fd00::1]:1234', 'fc00::/7 — ULA (fd00)'],
      ['http://[fc00::1]:1234', 'fc00::/7 — ULA (fc00)'],
      ['http://[FE80::1]:11434', 'IPv6 en capitales (normalisé)'],
      ['http://192.168.56.1:1234/v1', 'chemin autorisé sur IP privée'],
    ])('accepte %s (%s)', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(true);
      expect(result.url).toBeInstanceOf(URL);
    });
  });

  describe('cas positifs — allowlist de hostnames (US-J9-19)', () => {
    it('accepte un hostname allowlisté quand VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS est configurée', () => {
      process.env[ALLOWED_HOSTS_ENV] = 'ollama.lan,lmstudio.lan';
      expect(validateLocalEndpoint('http://ollama.lan:11434').valid).toBe(true);
      expect(validateLocalEndpoint('http://lmstudio.lan:1234').valid).toBe(true);
      expect(validateLocalEndpoint('http://OLLAMA.LAN:11434').valid).toBe(true);
    });

    it("refuse un hostname non listé même si l'allowlist est configurée (pas de sous-domaine implicite)", () => {
      process.env[ALLOWED_HOSTS_ENV] = 'ollama.lan';
      expect(validateLocalEndpoint('http://sub.ollama.lan:11434').valid).toBe(false);
      expect(validateLocalEndpoint('http://evil-ollama.lan:11434').valid).toBe(false);
      expect(validateLocalEndpoint('http://ollama.lan.evil.com:11434').valid).toBe(false);
    });

    it("refuse tout hostname quand l'allowlist est vide", () => {
      expect(validateLocalEndpoint('http://ollama.lan:11434').valid).toBe(false);
      expect(validateLocalEndpoint('http://lmstudio.lan:1234').valid).toBe(false);
    });
  });

  describe('parseAllowedLocalHosts — bornes et assainissement', () => {
    it('trim, minuscules, dédoublonne, ignore les entrées invalides', () => {
      expect(parseAllowedLocalHosts(' Ollama.LAN ,lmstudio.lan,ollama.lan,,bad host!,..')).toEqual(['ollama.lan', 'lmstudio.lan']);
    });

    it("borne le nombre d'entrées à 32", () => {
      const many = Array.from({ length: 50 }, (_, i) => `host${i}.lan`).join(',');
      expect(parseAllowedLocalHosts(many)).toHaveLength(32);
    });

    it('borne la taille par hostname à 253 caractères et refuse les labels invalides', () => {
      expect(parseAllowedLocalHosts(`${'a'.repeat(254)}.lan`)).toEqual([]);
      expect(parseAllowedLocalHosts('-bad-.lan,host..lan,ok.lan')).toEqual(['ok.lan']);
      expect(parseAllowedLocalHosts(undefined)).toEqual([]);
      expect(parseAllowedLocalHosts('')).toEqual([]);
    });

    it('getAllowedLocalHosts lit process.env sous Jest', () => {
      process.env[ALLOWED_HOSTS_ENV] = 'ollama.lan';
      expect(getAllowedLocalHosts()).toEqual(['ollama.lan']);
    });
  });

  describe("classifieurs d'IP littérales — parsing strict", () => {
    it.each([['127.0.0.1'], ['127.1.2.3'], ['10.0.0.5'], ['172.16.0.1'], ['172.31.9.9'], ['192.168.56.1'], ['169.254.0.1']])(
      'IPv4 privée/loopback acceptée : %s',
      (host) => {
        expect(isPrivateOrLoopbackIPv4(host)).toBe(true);
      },
    );

    it.each([
      ['8.8.8.8'],
      ['172.32.0.1'],
      ['172.15.0.1'],
      ['192.167.1.1'],
      ['11.0.0.1'],
      ['169.253.1.1'],
      ['0.0.0.0'],
      ['100.64.0.1'],
      ['2130706433'],
      ['0x7f000001'],
      ['0177.0.0.1'],
      ['127.1'],
      ['127.0.0.256'],
      ['1.2.3.4.5'],
      ['01.2.3.4'],
    ])('IPv4 refusée (publique ou déguisée) : %s', (host) => {
      expect(isPrivateOrLoopbackIPv4(host)).toBe(false);
    });

    it.each([['[::1]'], ['[fe80::1]'], ['[febf::1]'], ['[fc00::1]'], ['[fd12:3456::1]']])('IPv6 privée/loopback acceptée : %s', (host) => {
      expect(isPrivateOrLoopbackIPv6(host)).toBe(true);
    });

    it.each([
      ['[2001:db8::1]'],
      ['[::2]'],
      ['[::]'],
      ['[fe7f::1]'],
      ['[fec0::1]'],
      ['[0:0:0:0:0:0:0:1]'],
      ['[fe80:0:0:0:0:0:0:1]'],
      ['[fe80::1%25eth0]'],
      ['fe80::1'],
      ['[::1::]'],
    ])('IPv6 refusée (publique, longue, zone, malformée) : %s', (host) => {
      expect(isPrivateOrLoopbackIPv6(host)).toBe(false);
    });
  });

  describe('cas négatifs — schéma', () => {
    it.each([['file:///etc/passwd'], ['ftp://localhost:21'], ['ws://localhost:1234'], ['javascript:alert(1)'], ['ftp://192.168.56.1:21']])(
      'rejette le schéma non http(s) : %s',
      (input) => {
        expect(validateLocalEndpoint(input).valid).toBe(false);
      },
    );

    it('rejette file:///etc/passwd avec une raison explicite', () => {
      const result = validateLocalEndpoint('file:///etc/passwd');
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/Schéma interdit/);
    });
  });

  describe('cas négatifs — hôte (US-J9-19 : publiques, déguisées, DNS externe toujours refusés)', () => {
    it.each([
      ['http://evil.com:1234'],
      ['http://localhost.evil.com:1234'],
      ['http://127.0.0.1.evil.com:1234'],
      ['http://localhost.:1234'],
      ['http://8.8.8.8:443', 'IP publique refusée (SSRF externe bloquée)'],
      ['http://1.1.1.1:443', 'IP publique refusée'],
      ['https://api.openai.com:443'],
      ['http://2130706433:1234', 'IPv4 décimal déguisée'],
      ['http://0x7f000001:1234', 'IPv4 hex déguisée'],
      ['http://0177.0.0.1:1234', 'IPv4 octale déguisée (zéro initial)'],
      ['http://127.1:1234', 'forme courte déguisée'],
      ['http://172.32.0.1:1234', 'hors 172.16/12'],
      ['http://192.167.1.1:1234', 'hors 192.168/16'],
      ['http://169.253.1.1:1234', 'hors 169.254/16'],
      ['http://[::2]:1234', 'IPv6 non loopback'],
      ['http://[2001:db8::1]:1234', 'IPv6 publique'],
      ['http://[0:0:0:0:0:0:0:1]:1234', 'forme IPv6 longue de ::1 refusée'],
      ['http://[fe80:0:0:0:0:0:0:1]:11434', 'forme IPv6 longue link-local refusée'],
      ['http://ollama.lan:11434', 'hostname hors allowlist (non configurée ici)'],
      ['http://sub.ollama.lan:11434'],
    ])('rejette %s (%s)', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/Hôte/);
      expect(isLocalEndpointUrl(input)).toBe(false);
    });
  });

  describe('cas négatifs — zone IPv6', () => {
    it('rejette une adresse IPv6 avec identifiant de zone', () => {
      expect(validateLocalEndpoint('http://[fe80::1%25eth0]:11434').valid).toBe(false);
      expect(isPrivateOrLoopbackIPv6('[fe80::1%eth0]')).toBe(false);
    });
  });

  describe('cas négatifs — port et credentials', () => {
    it.each([
      ['http://localhost'],
      ['http://127.0.0.1'],
      ['http://[::1]'],
      ['http://192.168.56.1', 'IP privée sans port explicite'],
      ['http://10.0.0.5', 'idem 10/8'],
      ['http://[fd00::1]'],
      ['http://localhost:0'],
      ['http://localhost:70000'],
      ['http://localhost:abc'],
      ['http://192.168.56.1:0'],
    ])('rejette %s (port explicite requis et valide)', (input) => {
      expect(validateLocalEndpoint(input).valid).toBe(false);
    });

    it('rejette un port explicite hors plage même si l’URL ne l’élève pas', () => {
      const result = validateLocalEndpoint('http://192.168.56.1:0');
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/Port/);
    });

    it.each([
      ['http://user:pass@localhost:1234'],
      ['http://token@127.0.0.1:11434'],
      ['https://sk-secret@[::1]:11434'],
      ['http://user:pass@10.0.0.5:1234', 'aucun credential même sur IP privée'],
      ['http://user:pass@192.168.56.1:1234'],
    ])('rejette %s — aucun credential transporté sur un appel local', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/credential/i);
    });

    it('rejette une URL illisible ou vide', () => {
      expect(validateLocalEndpoint('').valid).toBe(false);
      expect(validateLocalEndpoint('   ').valid).toBe(false);
      expect(validateLocalEndpoint('not a url').valid).toBe(false);
      expect(validateLocalEndpoint('http://').valid).toBe(false);
    });
  });

  describe('assertValidLocalEndpoint', () => {
    it('retourne l’URL parsée quand valide', () => {
      const url = assertValidLocalEndpoint('http://[::1]:11434');
      expect(url.hostname).toBe('[::1]');
      expect(url.port).toBe('11434');
      expect(assertValidLocalEndpoint('http://192.168.56.1:1234').hostname).toBe('192.168.56.1');
    });

    it('lève une Error avec la raison quand invalide', () => {
      expect(() => assertValidLocalEndpoint('http://evil.com:1234')).toThrow(/Endpoint local invalide/);
      expect(() => assertValidLocalEndpoint('http://8.8.8.8:443')).toThrow(/Hôte/);
      expect(() => assertValidLocalEndpoint('file:///etc/passwd')).toThrow(/Schéma interdit/);
    });
  });

  describe('normalizeLocalEndpoint', () => {
    it('normalise sans credential ni search/hash', () => {
      expect(normalizeLocalEndpoint('http://localhost:1234/v1?x=1#frag')).toBe('http://localhost:1234/v1');
      expect(normalizeLocalEndpoint('http://127.0.0.1:1234/')).toBe('http://127.0.0.1:1234');
      expect(normalizeLocalEndpoint('http://[::1]:11434')).toBe('http://[::1]:11434');
      expect(normalizeLocalEndpoint('http://192.168.56.1:1234/')).toBe('http://192.168.56.1:1234');
    });

    it('retourne null quand invalide', () => {
      expect(normalizeLocalEndpoint('http://evil.com:1234')).toBeNull();
      expect(normalizeLocalEndpoint('http://8.8.8.8:443')).toBeNull();
      expect(normalizeLocalEndpoint('http://user:pass@10.0.0.5:1234')).toBeNull();
    });
  });

  describe('canUseDirectLocalEndpoint — seuls les profils marqués isLocalEndpoint === true passent en direct', () => {
    it('accepte un profil marqué avec URL loopback ou LAN privée valide', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434', isLocalEndpoint: true })).toBe(true);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://[::1]:11434', isLocalEndpoint: true })).toBe(true);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://192.168.56.1:1234', isLocalEndpoint: true })).toBe(true);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://[fd00::1]:1234', isLocalEndpoint: true })).toBe(true);
    });

    it('refuse un profil non marqué, même avec une URL locale', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434' })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://192.168.56.1:1234' })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434', isLocalEndpoint: false })).toBe(false);
    });

    it('refuse un profil marqué avec un endpoint public ou externe (fuite de prompts)', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'https://api.openai.com:443', isLocalEndpoint: true })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://8.8.8.8:443', isLocalEndpoint: true })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost.evil.com:1234', isLocalEndpoint: true })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost', isLocalEndpoint: true })).toBe(false);
    });

    it('refuse null/undefined (provider cloud sans profil local)', () => {
      expect(canUseDirectLocalEndpoint(null)).toBe(false);
      expect(canUseDirectLocalEndpoint(undefined)).toBe(false);
    });
  });
});
