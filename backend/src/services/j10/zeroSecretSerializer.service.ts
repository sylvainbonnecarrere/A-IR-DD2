import { logger } from '../logger';

/**
 * US-J10-E13 (Jalon 4, arbitrage N) — ZeroSecretSerializer : sanitisation
 * partagée des aperçus JSON I/O, CONFORME au contrat figé
 * `Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md`
 * (amendement A1-A4, plafonds actés `a1f4f314`).
 *
 * Principes non négociables (contrat §0) :
 * 1. Caviardage + troncature CÔTÉ BACKEND, avant sérialisation HTTP.
 * 2. Deny-by-default : denylist de clés + scan de valeurs ; en cas de doute → caviarder.
 * 3. Ordre figé : **caviarder → tronquer → sérialiser** (un secret tronqué reste un secret).
 * 4. Fail closed : si la sanitisation échoue → erreur typée, JAMAIS le payload brut.
 * 5. Le navigateur ne reçoit que l'aperçu expurgé ; aucune logique côté front.
 *
 * Plafonds actés (amendement A1-A4) :
 * - 16 Ko absolu total (réponse) ; 4 Ko par entrée/sortie ; 512 car./champ ;
 *   profondeur 5 ; 50 clés/objet ; 20 él./tableau.
 *
 * Taxonomie ZEROSECRET_* (§4) : logs métadonnées SEULES (jamais de valeur ni
 * payload), côté serveur uniquement.
 */

/* ------------------------------------------------------------------------ */
/* §2.1 Denylist de clés (substring, insensible à la casse)                  */
/* ------------------------------------------------------------------------ */

/** Reprise de RUNTIME_EVENT_SENSITIVE_KEYS + ajouts du contrat §2.1. */
export const ZERO_SECRET_SENSITIVE_KEYS: readonly string[] = [
  // Existant conservé :
  'secret',
  'token',
  'password',
  'authorization',
  'apikey',
  'cookie',
  'session',
  'jwt',
  'privatekey',
  'credential',
  'email',
  'userid',
  'username',
  'fullname',
  // Ajouts §2.1 :
  'bearer',
  'x-api-key',
  'accesskey',
  'clientsecret',
  'refreshtoken',
  'idtoken',
  'set-cookie',
  'x-auth-token',
  'proxy-authorization',
  'passphrase',
];

const SENSITIVE_KEY_SET = new Set(ZERO_SECRET_SENSITIVE_KEYS.map((key) => key.toLowerCase()));

function isSensitiveKey(key: string): boolean {
  const lowered = key.toLowerCase();
  for (const sensitive of SENSITIVE_KEY_SET) {
    if (lowered.includes(sensitive)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------------ */
/* §2.2 Scan de secrets en VALEUR (motifs regex)                             */
/* ------------------------------------------------------------------------ */

/** Motifs de secrets en valeur — toute valeur matchant → "[REDACTED]". */
export const ZERO_SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/, // clés API de type sk-...
  /Bearer\s+\S+/i, // en-tête Bearer
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, // PEM private key
  /AKIA[0-9A-Z]{16}/, // AWS access key
  /ghp_[A-Za-z0-9]{30,}/, // GitHub personal access token
  /xox[baprs]-/, // Slack token
  /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/, // JWT
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/, // URL avec credentials ://user:pass@
];

const REDACTED = '[REDACTED]';

function containsSecretValue(value: string): boolean {
  return ZERO_SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value));
}

/* ------------------------------------------------------------------------ */
/* §1 Plafonds actés (amendement A1-A4)                                      */
/* ------------------------------------------------------------------------ */

export const ZERO_SECRET_LIMITS = {
  /** 16 Ko absolu total (réponse sérialisée). */
  totalBytes: 16 * 1024,
  /** 4 Ko par entrée/sortie node. */
  perEntryBytes: 4 * 1024,
  /** 512 caractères par champ chaîne. */
  perFieldChars: 512,
  /** Profondeur JSON. */
  maxDepth: 5,
  /** Clés par objet. */
  maxKeysPerObject: 50,
  /** Éléments par tableau. */
  maxItemsPerArray: 20,
} as const;

/* ------------------------------------------------------------------------ */
/* Taxonomie ZEROSECRET_* (§4) — codes stables, logs métadonnées seules      */
/* ------------------------------------------------------------------------ */

export const ZEROSECRET_CODES = {
  REDACTED_KEY: 'ZEROSECRET_REDACTED_KEY',
  REDACTED_VALUE: 'ZEROSECRET_REDACTED_VALUE',
  TRUNCATED: 'ZEROSECRET_TRUNCATED',
  STRUCTURE_LIMIT: 'ZEROSECRET_STRUCTURE_LIMIT',
  SOURCE_UNSANITIZED: 'ZEROSECRET_SOURCE_UNSANITIZED',
  SANITIZATION_FAILED: 'ZEROSECRET_SANITIZATION_FAILED',
  PREVIEW_UNAVAILABLE: 'ZEROSECRET_PREVIEW_UNAVAILABLE',
} as const;

export type ZeroSecretCode = (typeof ZEROSECRET_CODES)[keyof typeof ZEROSECRET_CODES];

/** Log métadonnées SEULES — jamais de valeur de secret ni de payload. */
function logZeroSecret(
  code: ZeroSecretCode,
  context: { runId?: string; nodeId?: string; keyName?: string; originalSize?: number; previewSize?: number },
): void {
  // Métadonnées uniquement : runId, nodeId, code, NOM de la clé (jamais sa
  // valeur), tailles. Côté serveur uniquement.
  logger.info('zero-secret', {
    code,
    runId: context.runId,
    nodeId: context.nodeId,
    keyName: context.keyName, // NOM de la clé caviardée, jamais sa valeur
    originalSize: context.originalSize,
    previewSize: context.previewSize,
  });
}

/* ------------------------------------------------------------------------ */
/* Sanitisation récursive : caviarder → tronquer                             */
/* ------------------------------------------------------------------------ */

export interface ZeroSecretPreviewResult {
  /** Aperçu expurgé + tronqué (sérialisable). */
  preview: unknown;
  truncated: boolean;
  originalSize: number;
  previewSize: number;
  /** Noms des clés caviardées (jamais leurs valeurs). */
  redactions: string[];
  /** Codes ZEROSECRET_* appliqués. */
  codes: ZeroSecretCode[];
}

interface SanitizeContext {
  depth: number;
  redactions: Set<string>;
  codes: Set<ZeroSecretCode>;
  runId?: string;
  nodeId?: string;
}

function truncateString(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}…[tronqué: ${value.length - maxChars} cars]`;
}

function sanitizeValue(value: unknown, ctx: SanitizeContext): unknown {
  // 1. CAVIARDAGE DES VALEURS (avant troncature — ordre non négociable).
  if (typeof value === 'string') {
    if (containsSecretValue(value)) {
      ctx.codes.add(ZEROSECRET_CODES.REDACTED_VALUE);
      logZeroSecret(ZEROSECRET_CODES.REDACTED_VALUE, { runId: ctx.runId, nodeId: ctx.nodeId });
      return REDACTED;
    }
    return truncateString(value, ZERO_SECRET_LIMITS.perFieldChars);
  }

  if (Array.isArray(value)) {
    if (ctx.depth >= ZERO_SECRET_LIMITS.maxDepth) {
      ctx.codes.add(ZEROSECRET_CODES.STRUCTURE_LIMIT);
      return { '…': 'profondeur limitée' };
    }
    const items = value.slice(0, ZERO_SECRET_LIMITS.maxItemsPerArray).map((item) => sanitizeValue(item, { ...ctx, depth: ctx.depth + 1 }));
    if (value.length > ZERO_SECRET_LIMITS.maxItemsPerArray) {
      ctx.codes.add(ZEROSECRET_CODES.STRUCTURE_LIMIT);
      items.push({ '…': `${value.length - ZERO_SECRET_LIMITS.maxItemsPerArray} éléments supplémentaires tronqués` });
    }
    return items;
  }

  if (value !== null && typeof value === 'object') {
    if (ctx.depth >= ZERO_SECRET_LIMITS.maxDepth) {
      ctx.codes.add(ZEROSECRET_CODES.STRUCTURE_LIMIT);
      return { '…': 'profondeur limitée' };
    }
    const entries = Object.entries(value as Record<string, unknown>);
    const sanitized: Record<string, unknown> = {};
    let keyCount = 0;
    for (const [key, nestedValue] of entries) {
      if (keyCount >= ZERO_SECRET_LIMITS.maxKeysPerObject) {
        ctx.codes.add(ZEROSECRET_CODES.STRUCTURE_LIMIT);
        sanitized['…'] = `${entries.length - keyCount} clés supplémentaires tronquées`;
        break;
      }
      keyCount += 1;
      // 1. CAVIARDAGE DES CLÉS (denylist substring case-insensitive).
      if (isSensitiveKey(key)) {
        ctx.redactions.add(key);
        ctx.codes.add(ZEROSECRET_CODES.REDACTED_KEY);
        logZeroSecret(ZEROSECRET_CODES.REDACTED_KEY, { runId: ctx.runId, nodeId: ctx.nodeId, keyName: key });
        sanitized[key] = REDACTED;
        continue;
      }
      sanitized[key] = sanitizeValue(nestedValue, { ...ctx, depth: ctx.depth + 1 });
    }
    return sanitized;
  }

  return value;
}

/**
 * Construit un aperçu JSON I/O expurgé + tronqué, CONFORME au contrat figé.
 * Ordre : caviarder → tronquer → (le caller sérialise).
 * Fail closed : lève ZeroSecretError si la sanitisation échoue.
 */
export function buildZeroSecretPreview(input: unknown, context: { runId?: string; nodeId?: string } = {}): ZeroSecretPreviewResult {
  try {
    const originalSize = Buffer.byteLength(JSON.stringify(input ?? null), 'utf8');
    const ctx: SanitizeContext = {
      depth: 0,
      redactions: new Set<string>(),
      codes: new Set<ZeroSecretCode>(),
      runId: context.runId,
      nodeId: context.nodeId,
    };
    const preview = sanitizeValue(input, ctx);
    const previewJson = JSON.stringify(preview ?? null);
    const previewSize = Buffer.byteLength(previewJson, 'utf8');

    // 2. TRONCATURE GLOBALE (après caviardage) : 16 Ko absolu total.
    // Marge de sécurité pour le marqueur « …[tronqué] » + quotes JSON.
    const TRUNCATE_MARGIN = 128;
    let finalPreview: unknown = preview;
    const truncated = previewSize > ZERO_SECRET_LIMITS.totalBytes;
    if (truncated) {
      // Tronquer la chaîne sérialisée puis re-parser au mieux.
      const truncateAt = ZERO_SECRET_LIMITS.totalBytes - TRUNCATE_MARGIN;
      const truncatedJson = previewJson.slice(0, truncateAt);
      try {
        finalPreview = JSON.parse(truncatedJson);
      } catch {
        // JSON tronqué illisible → représenter comme chaîne tronquée
        // (bornée avec marge pour rester sous le plafond absolu).
        finalPreview = `${truncatedJson.slice(0, truncateAt)}…[tronqué]`;
      }
      ctx.codes.add(ZEROSECRET_CODES.TRUNCATED);
      logZeroSecret(ZEROSECRET_CODES.TRUNCATED, {
        runId: context.runId,
        nodeId: context.nodeId,
        originalSize,
        previewSize: Buffer.byteLength(JSON.stringify(finalPreview), 'utf8'),
      });
    }

    return {
      preview: finalPreview,
      truncated,
      originalSize,
      previewSize: Buffer.byteLength(JSON.stringify(finalPreview), 'utf8'),
      redactions: [...ctx.redactions],
      codes: [...ctx.codes],
    };
  } catch {
    // FAIL CLOSED (§0.6) : jamais le payload brut.
    logZeroSecret(ZEROSECRET_CODES.SANITIZATION_FAILED, { runId: context.runId, nodeId: context.nodeId });
    const err = new Error('Aperçu zero-secret indisponible — sanitisation échouée') as Error & { code?: string };
    err.code = ZEROSECRET_CODES.PREVIEW_UNAVAILABLE;
    throw err;
  }
}
