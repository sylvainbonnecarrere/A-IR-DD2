#!/usr/bin/env node
/**
 * guard-no-sourcemaps — gate CI US-SEC-10 (J8-SEC, insight-04 §3) :
 * AUCUN fichier `*.map` (sourcemap) dans le build front `dist/` (ni dans un
 * bundle de déploiement). `vite.config.ts` pose `sourcemap: false` explicitement ;
 * ce gate échoue si un `.map` apparaît malgré tout (build + release-artifacts +
 * deploy bundle).
 *
 * Contrôle : parcours récursif du répertoire scanné (défaut `dist/`) à la
 * recherche de fichiers `.map`. Toute occurrence = FAIL (exit 1).
 *
 * Usage :
 *   node scripts/ci/guard-no-sourcemaps.mjs                     # scan dist/ -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-no-sourcemaps.mjs --dir deploy-bundle # répertoire explicite
 *   node scripts/ci/guard-no-sourcemaps.mjs --self-test         # hit contrôlé -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = sourcemap présente (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

function findSourcemaps(dir, base, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      findSourcemaps(full, base, acc);
    } else if (entry.endsWith('.map')) {
      acc.push(path.relative(base, full));
    }
  }
  return acc;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const dirFlagIndex = args.indexOf('--dir');
  const rootFlagIndex = args.indexOf('--root');
  let dir;
  if (dirFlagIndex >= 0) {
    dir = path.resolve(args[dirFlagIndex + 1]);
  } else if (rootFlagIndex >= 0) {
    dir = path.resolve(args[rootFlagIndex + 1], 'dist');
  } else {
    dir = path.resolve(process.cwd(), 'dist');
  }

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-no-sourcemaps-'));
    try {
      const assets = path.join(tmp, 'dist', 'assets');
      mkdirSync(assets, { recursive: true });
      writeFileSync(path.join(assets, 'index-abc123.js'), 'console.log(1);\n');
      writeFileSync(path.join(assets, 'index-abc123.js.map'), '{"version":3,"sources":["../../services/llmService.ts"]}\n');
      writeFileSync(path.join(tmp, 'dist', 'index.html'), '<html></html>\n');
      const maps = findSourcemaps(path.join(tmp, 'dist'), path.join(tmp, 'dist'));
      if (maps.length === 1 && maps[0].endsWith('.map')) {
        console.log(`[guard-no-sourcemaps] SELF-TEST OK: sourcemap contr\u00f4l\u00e9e d\u00e9tect\u00e9e (${maps[0]}) -> exit 1 attendu`);
        process.exit(1);
      }
      console.error(`[guard-no-sourcemaps] SELF-TEST FAILED: maps=${JSON.stringify(maps)}`);
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const maps = findSourcemaps(dir, dir);
  if (maps.length > 0) {
    console.error(`[guard-no-sourcemaps] FAIL: ${maps.length} sourcemap(s) pr\u00e9sente(s) dans ${dir} :`);
    for (const map of maps) {
      console.error(`  - ${map}`);
    }
    console.error(
      '[guard-no-sourcemaps] R\u00e8gle J8-SEC (US-SEC-10, insight-04 \u00a73) : `sourcemap: false` dans vite.config.ts ; aucun `*.map` dans dist/ ni dans le bundle de d\u00e9ploiement prod.',
    );
    process.exit(1);
  }
  console.log(`[guard-no-sourcemaps] PASS: aucune sourcemap (*.map) dans ${dir}.`);
  process.exit(0);
}

main();
