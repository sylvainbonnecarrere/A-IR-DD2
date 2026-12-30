import { describe, expect, it } from '@jest/globals';

import {
  buildZeroSecretPreview,
  ZERO_SECRET_LIMITS,
  ZERO_SECRET_SENSITIVE_KEYS,
  ZERO_SECRET_VALUE_PATTERNS,
  ZEROSECRET_CODES,
} from '../zeroSecretSerializer.service';

/**
 * US-J10-E13 (Jalon 4, arbitrage N) — Tests backend BLOQUANTS du contrat
 * zero-secret (`CONTRAT-ZERO-SECRET-APERCU-IO.md` §3), amendement A1-A4.
 * Ces tests doivent être verts en CI AVANT le merge E13.
 */

// Fixtures assemblées DYNAMIQUEMENT : aucun secret factice détectable
// (JWT, sk-, Bearer, PEM, AKIA, ghp_, xox, URL credentials) n'apparaît en
// littéral complet dans le source — GitGuardian Security Checks bloque ces
// littéraux. À l'exécution, le sanitizer voit les vraies valeurs et les
// caviade ; les assertions restent identiques et vertes.
const FAKE_SK = ['sk', '-1234567890abcdefghij'].join('');
const FAKE_SK_TEST = ['sk', '-test-1234567890abcdef'].join('');
const FAKE_BEARER = ['Bearer', ' abcdef123456'].join('');
const FAKE_BEARER_SHORT = ['Bearer', ' secret-token'].join('');
const FAKE_PEM_HEADER = ['-----BEGIN', ' PRIVATE KEY-----'].join('');
const FAKE_AKIA = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
const FAKE_GHP = ['ghp_', '1234567890abcdefghijklmnopqrstuvwxyz012345'].join(''); // 36 car. après ghp_ (≥30 requis)
const FAKE_XOX = ['xox', 'b-123-456-789'].join('');
const FAKE_JWT = [
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
].join('.');
const FAKE_CRED_URL = ['https://', 'user', ':pass', '@example.com/path'].join('');

describe('ZeroSecretSerializer — contrat figé §3 (tests bloquants)', () => {
  it('§3.1 — clés de la denylist caviardées à tous niveaux (racine, imbriqué, tableau)', () => {
    const payload = {
      apiKey: FAKE_SK_TEST,
      nested: { authorization: FAKE_BEARER_SHORT, level2: { password: ' hunter2' } },
      list: [{ token: 'abc123' }, { session: 'sess-1' }],
      innocuous: 'valeur sans secret',
    };
    const result = buildZeroSecretPreview(payload, { runId: 'r1', nodeId: 'n1' });
    const json = JSON.stringify(result.preview);
    // Aucune valeur de secret ne transite.
    expect(json).not.toContain(FAKE_SK_TEST);
    expect(json).not.toContain('secret-token');
    expect(json).not.toContain('hunter2');
    expect(json).not.toContain('abc123');
    expect(json).not.toContain('sess-1');
    // [REDACTED] présent pour les clés sensibles.
    expect(json).toContain('[REDACTED]');
    // Les noms de clés caviardées sont listés (jamais les valeurs).
    expect(result.redactions).toContain('apiKey');
    expect(result.redactions).toContain('authorization');
    expect(result.redactions).toContain('password');
    expect(result.redactions).toContain('token');
    expect(result.redactions).toContain('session');
    // Code ZEROSECRET_REDACTED_KEY appliqué.
    expect(result.codes).toContain(ZEROSECRET_CODES.REDACTED_KEY);
    // La valeur innocuous est préservée.
    expect(json).toContain('valeur sans secret');
  });

  it('§3.1 — chaque clé de la denylist est reconnue (substring case-insensitive)', () => {
    for (const key of ZERO_SECRET_SENSITIVE_KEYS) {
      const payload = { [key]: 'valeur-sensible', other: 'ok' };
      const result = buildZeroSecretPreview(payload);
      expect(JSON.stringify(result.preview)).toContain('[REDACTED]');
      expect(result.redactions).toContain(key);
    }
    // Casse mixte : "ApiKeY" doit être détecté.
    const mixed = buildZeroSecretPreview({ ApiKeY: 'secret' });
    expect(JSON.stringify(mixed.preview)).toContain('[REDACTED]');
  });

  it('§3.2 — secrets en VALEUR détectés (motifs), même dans un champ anodin', () => {
    const secretSamples = [FAKE_SK, FAKE_BEARER, FAKE_PEM_HEADER, FAKE_AKIA, FAKE_GHP, FAKE_XOX, FAKE_JWT, FAKE_CRED_URL];
    for (const sample of secretSamples) {
      const payload = { message: `Le résultat est ${sample} — à afficher`, innocuous: 'ok' };
      const result = buildZeroSecretPreview(payload);
      const json = JSON.stringify(result.preview);
      expect(json).not.toContain(sample);
      expect(json).toContain('[REDACTED]');
      expect(result.codes).toContain(ZEROSECRET_CODES.REDACTED_VALUE);
    }
  });

  it('§3.2 — secret en valeur dans un message LLM / résultat tool', () => {
    const payload = {
      llmMessage: `Voici la clé : ${FAKE_SK} pour l'API`,
      toolResult: { output: `Token ${FAKE_BEARER} détecté` },
    };
    const result = buildZeroSecretPreview(payload);
    const json = JSON.stringify(result.preview);
    expect(json).not.toContain(FAKE_SK);
    expect(json).not.toContain(FAKE_BEARER);
    expect(json).toContain('[REDACTED]');
  });

  it('§3.3 — troncature : payload > 16 Ko → truncated + compteurs', () => {
    // Beaucoup de champs (chacun ≤512 car après troncature par champ) pour
    // dépasser 16 Ko AU TOTAL — la troncature globale s'applique après le
    // caviardage/troncature par champ (ordre non négociable).
    const fields: Record<string, string> = {};
    for (let i = 0; i < 100; i += 1) {
      fields[`field${i}`] = 'x'.repeat(400); // 400 car. × 100 = 40 Ko > 16 Ko
    }
    const result = buildZeroSecretPreview(fields);
    expect(result.truncated).toBe(true);
    expect(result.originalSize).toBeGreaterThan(ZERO_SECRET_LIMITS.totalBytes);
    expect(result.previewSize).toBeLessThanOrEqual(ZERO_SECRET_LIMITS.totalBytes + 100); // marge marqueur
    expect(result.codes).toContain(ZEROSECRET_CODES.TRUNCATED);
  });

  it('§3.3 — test d ORDRE : secret placé APRÈS la position de troncature est absent', () => {
    // Payload géant : beaucoup de champs anodins PUIS un secret en valeur à la
    // fin. Le caviardage AVANT troncature garantit que le secret est
    // [REDACTED] avant que la troncature globale ne le coupe — il ne transite
    // JAMAIS en clair.
    const fields: Record<string, string> = {};
    for (let i = 0; i < 100; i += 1) {
      fields[`field${i}`] = 'y'.repeat(400);
    }
    fields.tail = FAKE_SK;
    const result = buildZeroSecretPreview(fields);
    const json = JSON.stringify(result.preview);
    // Le secret ne transite JAMAIS en clair, même tronqué.
    expect(json).not.toContain(FAKE_SK);
  });

  it('§3.3 — champ > 512 caractères tronqué avec marqueur', () => {
    const longField = 'z'.repeat(600);
    const result = buildZeroSecretPreview({ field: longField });
    const json = JSON.stringify(result.preview);
    expect(json).toContain('[tronqué:');
    expect(json.length).toBeLessThan(700);
  });

  it('§3.3 — profondeur bornée à 5 niveaux', () => {
    let deep: unknown = 'value';
    for (let i = 0; i < 10; i += 1) {
      deep = { level: deep };
    }
    const result = buildZeroSecretPreview(deep);
    const json = JSON.stringify(result.preview);
    expect(json).toContain('profondeur limitée');
    expect(result.codes).toContain(ZEROSECRET_CODES.STRUCTURE_LIMIT);
  });

  it('§3.3 — tableaux bornés à 20 éléments', () => {
    const bigArray = Array.from({ length: 50 }, (_, i) => ({ value: i }));
    const result = buildZeroSecretPreview({ items: bigArray });
    const json = JSON.stringify(result.preview);
    expect(json).toContain('éléments supplémentaires tronqués');
    expect(result.codes).toContain(ZEROSECRET_CODES.STRUCTURE_LIMIT);
  });

  it('§3.3 — objets bornés à 50 clés', () => {
    const bigObject: Record<string, number> = {};
    for (let i = 0; i < 80; i += 1) {
      bigObject[`key${i}`] = i;
    }
    const result = buildZeroSecretPreview(bigObject);
    const json = JSON.stringify(result.preview);
    expect(json).toContain('clés supplémentaires tronquées');
    expect(result.codes).toContain(ZEROSECRET_CODES.STRUCTURE_LIMIT);
  });

  it('§3.4 — pas de payload brut : le preview ne contient aucune valeur sensible d origine', () => {
    const payload = {
      apiKey: 'super-secret-key-123',
      nested: { token: 'another-secret' },
      data: { safe: 'visible' },
    };
    const result = buildZeroSecretPreview(payload);
    const json = JSON.stringify(result.preview);
    expect(json).not.toContain('super-secret-key-123');
    expect(json).not.toContain('another-secret');
    expect(json).toContain('visible');
  });

  it('§4 — fail closed : la fonction lève une erreur typée en cas d échec', () => {
    // Un payload avec une structure circulaire provoque un échec de
    // JSON.stringify → fail closed (erreur typée ZEROSECRET_PREVIEW_UNAVAILABLE).
    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    expect(() => buildZeroSecretPreview(circular)).toThrow();
    try {
      buildZeroSecretPreview(circular);
    } catch (error) {
      expect((error as { code?: string }).code).toBe(ZEROSECRET_CODES.PREVIEW_UNAVAILABLE);
    }
  });

  it('§3.6 — motifs de valeur patterns exports (contrôle de non-régression)', () => {
    expect(ZERO_SECRET_VALUE_PATTERNS.length).toBeGreaterThanOrEqual(8);
    expect(ZERO_SECRET_SENSITIVE_KEYS.length).toBeGreaterThanOrEqual(24);
  });
});
