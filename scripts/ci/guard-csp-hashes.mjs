#!/usr/bin/env node
/**
 * scripts/ci/guard-csp-hashes.mjs — Gate CSP hashes (QA 2026-12-04, Corrections.md §2a)
 *
 * Contexte : les violations console « Executing inline script violates CSP » à chaque
 * chargement viennent de scripts inline (importmap dans index.html + preamble
 * react-refresh injecté en dev) qu'il faut autoriser par HASH sha256 dans le header
 * `Content-Security-Policy-Report-Only` — jamais 'unsafe-inline'.
 *
 * Deux sources de header : vite.config.ts (dev/preview, hashes importmap calculés
 * dynamiquement depuis index.html) et backend/src/server.ts (prod helmet, hashes
 * calculés dynamiquement depuis index.html depuis le fix 2026-12-04).
 *
 * Ce gate bloque :
 *   1. une dérive du hash importmap : le hash recalculé depuis index.html doit être
 *      produit dynamiquement (fonction de calcul présente) dans vite.config.ts ET
 *      server.ts — un hash codé en dur et périmé côté serveur est interdit ;
 *   2. une divergence de la constante REACT_REFRESH_PREAMBLE_HASH entre les deux fichiers ;
 *   3. un report-uri CSP non relatif (doit être `/api/csp-report` — same-origin via le
 *      proxy Vite en dev / route backend en prod).
 *
 * --self-test : vérifie que le gate bloque bien un hit contrôlé (exit 1 attendu).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

export function computeInlineScriptHashes(html) {
  const hashes = [];
  const re = /<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].trim().length > 0) hashes.push(`sha256-${createHash('sha256').update(m[1]).digest('base64')}`);
  }
  return hashes;
}

function extractPreambleHash(src) {
  const m = /REACT_REFRESH_PREAMBLE_HASH\s*=\s*"([^"]*)"/.exec(src);
  return m ? m[1] : null;
}

function runChecks(viteConfigSrc, serverSrc, indexHtml) {
  const errors = [];
  const hashes = computeInlineScriptHashes(indexHtml);
  // QA 2026-12-07 (wave 5) : l'importmap CDN inline a été supprimé d'index.html — 0 script inline
  // source est DÉSORMAIS l'état nominal. Le guard vérifie surtout que tout script inline restant
  // est hashé dynamiquement côté middleware + preamble (le self-test couvre la dérive).
  if (hashes.length === 0) {
    console.log('  index.html: 0 script inline source (importmap CDN supprimé, wave 5) — OK');
  }

  // 1. calcul dynamique côté front et serveur (anti hash codé en dur périmé)
  for (const [name, src] of [
    ['vite.config.ts', viteConfigSrc],
    ['backend/src/server.ts', serverSrc],
  ]) {
    if (!/createHash\('sha256'\)/.test(src) || !/computeInlineScriptHashes|inlineScriptHashes/.test(src)) {
      errors.push(`${name}: les hashes inline doivent être CALCULÉS depuis index.html (createHash + fonction de scan), pas codés en dur`);
    }
    // 3. report-uri relatif uniquement
    if (!src.includes('report-uri /api/csp-report') && !src.includes("reportUri: ['/api/csp-report']")) {
      errors.push(`${name}: report-uri CSP doit être relatif (/api/csp-report)`);
    }
  }

  // 4. preview/prod doivent hasher le fichier SERVÉ (dist/index.html), pas la source
  if (!viteConfigSrc.includes('dist/index.html')) {
    errors.push('vite.config.ts: le middleware preview doit hasher dist/index.html (fichier servi), pas la source index.html');
  }
  if (!serverSrc.includes('dist/index.html')) {
    errors.push('backend/src/server.ts: helmet doit préférer dist/index.html (fichier servi en prod)');
  }

  // 2. constante preamble identique des deux côtés
  const viteHash = extractPreambleHash(viteConfigSrc);
  const serverHash = extractPreambleHash(serverSrc);
  if (!viteHash || !serverHash) {
    errors.push('REACT_REFRESH_PREAMBLE_HASH introuvable dans vite.config.ts ou server.ts');
  } else if (viteHash !== serverHash) {
    errors.push(`REACT_REFRESH_PREAMBLE_HASH divergent: vite.config.ts=${viteHash} server.ts=${serverHash}`);
  }

  return { errors, hashes, viteHash, serverHash };
}

function main() {
  const viteConfigSrc = read('vite.config.ts');
  const serverSrc = read('backend/src/server.ts');
  const indexHtml = read('index.html');
  const { errors, hashes } = runChecks(viteConfigSrc, serverSrc, indexHtml);

  if (process.argv.includes('--self-test')) {
    // hit contrôlé : hash codé en dur périmé côté serveur + preamble divergent
    const badServer = serverSrc.replace(/createHash\('sha256'\)/g, 'createHash("md5")');
    const badVite = viteConfigSrc.replace(extractPreambleHash(viteConfigSrc), "'sha256-AAAA'");
    const r = runChecks(badVite, badServer, indexHtml);
    if (r.errors.length > 0) {
      console.log('[guard-csp-hashes] self-test OK: le hit contrôlé est bloqué:', r.errors.length, 'erreur(s)');
      process.exit(1); // convention dépôt : exit 1 = hit bloqué en self-test
    }
    console.error("[guard-csp-hashes] self-test FAILED: le hit contrôlé n'a pas été bloqué");
    process.exit(0);
  }

  if (errors.length > 0) {
    console.error('[guard-csp-hashes] FAIL:');
    for (const e of errors) console.error('  -', e);
    process.exit(1);
  }
  console.log(`[guard-csp-hashes] PASS: ${hashes.length} hash(es) inline calculés dynamiquement, preamble identique, report-uri relatif`);
  console.log('  hashes importmap:', hashes.join(' '));
}

main();
