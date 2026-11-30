import {
  LOCAL_LOOPBACK_HOSTS,
  assertValidLocalEndpoint,
  canUseDirectLocalEndpoint,
  isLocalEndpointUrl,
  localEndpointRejectionReason,
  normalizeLocalEndpoint,
  validateLocalEndpoint,
} from '../../utils/localEndpointValidation';

describe('localEndpointValidation (US-SEC-06 — règle modèles locaux, loopback strict)', () => {
  describe('cas positifs', () => {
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
    ])('accepte %s (%s)', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(true);
      expect(result.url).toBeInstanceOf(URL);
      expect(isLocalEndpointUrl(input)).toBe(true);
      expect(localEndpointRejectionReason(input)).toBeNull();
    });

    it('expose exactement les hôtes loopback autorisés', () => {
      expect([...LOCAL_LOOPBACK_HOSTS].sort()).toEqual(['127.0.0.1', '[::1]', 'localhost']);
    });
  });

  describe('cas négatifs — schéma', () => {
    it.each([['file:///etc/passwd'], ['ftp://localhost:21'], ['ws://localhost:1234'], ['javascript:alert(1)']])(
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

  describe('cas négatifs — hôte', () => {
    it.each([
      ['http://evil.com:1234'],
      ['http://localhost.evil.com:1234'],
      ['http://127.0.0.1.evil.com:1234'],
      ['http://localhost.:1234'],
      ['http://2130706433:1234'],
      ['http://0x7f000001:1234'],
      ['http://[::2]:1234'],
      ['http://[fe80::1]:1234'],
      ['http://192.168.1.10:1234'],
      ['http://10.0.0.5:11434'],
      ['https://api.openai.com:443'],
    ])('rejette %s (hors loopback / sous-domaine / DNS externe)', (input) => {
      const result = validateLocalEndpoint(input);
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/Hôte/);
      expect(isLocalEndpointUrl(input)).toBe(false);
    });
  });

  describe('cas négatifs — port et credentials', () => {
    it.each([
      ['http://localhost'],
      ['http://127.0.0.1'],
      ['http://[::1]'],
      ['http://localhost:0'],
      ['http://localhost:70000'],
      ['http://localhost:abc'],
    ])('rejette %s (port explicite requis et valide)', (input) => {
      expect(validateLocalEndpoint(input).valid).toBe(false);
    });

    it('rejette un port explicite hors plage même si l’URL ne lève pas', () => {
      const result = validateLocalEndpoint('http://localhost:0');
      expect(result.valid).toBe(false);
      expect(result.reason).toMatch(/Port/);
    });

    it.each([['http://user:pass@localhost:1234'], ['http://token@127.0.0.1:11434'], ['https://sk-secret@[::1]:11434']])(
      'rejette %s — aucun credential transporté sur un appel local',
      (input) => {
        const result = validateLocalEndpoint(input);
        expect(result.valid).toBe(false);
        expect(result.reason).toMatch(/credential/i);
      },
    );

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
    });

    it('lève une Error avec la raison quand invalide', () => {
      expect(() => assertValidLocalEndpoint('http://evil.com:1234')).toThrow(/Endpoint local invalide/);
      expect(() => assertValidLocalEndpoint('file:///etc/passwd')).toThrow(/Schéma interdit/);
    });
  });

  describe('normalizeLocalEndpoint', () => {
    it('normalise sans credential ni search/hash', () => {
      expect(normalizeLocalEndpoint('http://localhost:1234/v1?x=1#frag')).toBe('http://localhost:1234/v1');
      expect(normalizeLocalEndpoint('http://127.0.0.1:1234/')).toBe('http://127.0.0.1:1234');
      expect(normalizeLocalEndpoint('http://[::1]:11434')).toBe('http://[::1]:11434');
    });

    it('retourne null quand invalide', () => {
      expect(normalizeLocalEndpoint('http://evil.com:1234')).toBeNull();
      expect(normalizeLocalEndpoint('http://user:pass@localhost:1234')).toBeNull();
    });
  });

  describe('canUseDirectLocalEndpoint — seuls les profils marqués isLocalEndpoint === true passent en direct', () => {
    it('accepte un profil marqué avec URL loopback valide', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434', isLocalEndpoint: true })).toBe(true);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://[::1]:11434', isLocalEndpoint: true })).toBe(true);
    });

    it('refuse un profil non marqué, même avec une URL loopback', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434' })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost:11434', isLocalEndpoint: false })).toBe(false);
    });

    it('refuse un profil marqué avec un endpoint non loopback (ex: domaine cloud — fuite de prompts)', () => {
      expect(canUseDirectLocalEndpoint({ endpoint: 'https://api.openai.com:443', isLocalEndpoint: true })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost.evil.com:1234', isLocalEndpoint: true })).toBe(false);
      expect(canUseDirectLocalEndpoint({ endpoint: 'http://localhost', isLocalEndpoint: true })).toBe(false);
    });

    it('refuse null/undefined (provider cloud sans profil local)', () => {
      expect(canUseDirectLocalEndpoint(null)).toBe(false);
      expect(canUseDirectLocalEndpoint(undefined)).toBe(false);
    });
  });
});
