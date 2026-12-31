#!/usr/bin/env node
/**
 * scripts/ci/guard-csp-connect-src.mjs — Gate CSP connect-src (L3b, chantier point 5,
 * directive actée @09 + amendement @02, 2026-12-31)
 *
 * Contexte : la directive helmet `connectSrc` de `backend/src/server.ts` (CSP bloquante
 * en prod depuis L3) doit rester scopée au strict nécessaire. L3b a supprimé les schémas
 * nus `ws:`/`wss:` (canal d'exfiltration any-host) au profit de sources ws/wss scopées
 * LOOPBACK uniquement — requis par le client socket.io codé en dur ws://localhost:3001
 * (services/webSocketService.ts:117), que 'self' ne couvre PAS (cross-origin).
 *
 * Ce gate bloque :
 *   1. tout schéma nu `ws:`, `wss:`, `http:`, `https:` dans la directive connectSrc
 *      de server.ts (schémas larges = exfiltration / ouverture au-delà du loopback) ;
 *   2. `'unsafe-eval'` dans connectSrc (interdit absolument, chantier L3) ;
 *   3. toute entrée hors allowlist actée @09 (ne jamais rouvrir au-delà) ;
 *   4. toute entrée actée manquante (régression du scoping loopback / [::1]).
 *
 * Périmètre : server.ts UNIQUEMENT. La directive dev/preview de vite.config.ts
 * (Report-Only, HMR/react-refresh) est volontairement large et hors scope de ce gate.
 *
 * --self-test : vérifie que le gate bloque bien un hit contrôlé (exit 1 attendu,
 * convention dépôt).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// Allowlist ACTÉE @09 (2026-12-31) — directive connectSrc prod de server.ts.
const ALLOWED = [
  "'self'",
  'ws://localhost:*',
  'ws://127.0.0.1:*',
  'wss://localhost:*',
  'wss://127.0.0.1:*',
  'http://localhost:*',
  'http://127.0.0.1:*',
  'http://[::1]:*',
];

// Schémas nus interdits dans connectSrc (large = opening au-delà du loopback).
const FORBIDDEN_BARE_SCHEMES = ['ws:', 'wss:', 'http:', 'https:'];

function extractConnectSrc(serverSrc) {
  // Array literal multi-lignes : le `]` fermant est sur sa propre ligne
  // (les entrées comme 'http://[::1]:*' contiennent des crochets en ligne).
  const m = /connectSrc:\s*\[([\s\S]*?)\n\s*\]/.exec(serverSrc);
  if (!m) return null;
  const entries = [];
  const re = /'([^']*)'|"([^"]*)"/g;
  let e;
  while ((e = re.exec(m[1]))) entries.push(e[1] ?? e[2]);
  return entries;
}

function runChecks(serverSrc) {
  const errors = [];
  const entries = extractConnectSrc(serverSrc);
  if (!entries) {
    return { errors: ['server.ts: tableau connectSrc introuvable ou non parsable (array multi-lignes attendu)'], entries: [] };
  }

  for (const entry of entries) {
    if (FORBIDDEN_BARE_SCHEMES.includes(entry)) {
      errors.push(
        `schéma nu interdit dans connectSrc : '${entry}' (L3b : sources ws/wss scopées loopback uniquement, jamais https: broad)`,
      );
    }
    if (entry.includes('unsafe-eval')) {
      errors.push("'unsafe-eval' interdit dans connectSrc (chantier L3)");
    }
    if (!ALLOWED.includes(entry)) {
      errors.push(`entrée hors allowlist actée @09 : '${entry}' — toute ouverture au-delà nécessite un arbitrage @09`);
    }
  }
  for (const required of ALLOWED) {
    if (!entries.includes(required)) {
      errors.push(`entrée actée manquante dans connectSrc : '${required}' (régression du scoping loopback/[::1])`);
    }
  }
  return { errors, entries };
}

function main() {
  const serverSrc = readFileSync(resolve(ROOT, 'backend/src/server.ts'), 'utf8');

  if (process.argv.includes('--self-test')) {
    // hit contrôlé : réintroduction d'un schéma nu ws: + entrée hors allowlist
    const badServer = serverSrc.replace("'ws://localhost:*',", "'ws:', 'https:', 'ws://localhost:*',");
    const r = runChecks(badServer);
    if (r.errors.length >= 2) {
      console.log('[guard-csp-connect-src] self-test OK: les hits contrôlés sont bloqués:', r.errors.length, 'erreur(s)');
      process.exit(1); // convention dépôt : exit 1 = hit bloqué en self-test
    }
    console.error("[guard-csp-connect-src] self-test FAILED: les hits contrôlés n'ont pas été bloqués");
    process.exit(0);
  }

  const { errors, entries } = runChecks(serverSrc);
  if (errors.length > 0) {
    console.error('[guard-csp-connect-src] FAIL:');
    for (const e of errors) console.error('  -', e);
    process.exit(1);
  }
  console.log(
    `[guard-csp-connect-src] PASS: connectSrc scopé — ${entries.length} entrées, allowlist @09 intacte (aucun schéma nu ws:/wss:/https:)`,
  );
}

main();
