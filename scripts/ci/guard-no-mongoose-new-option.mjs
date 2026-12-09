#!/usr/bin/env node
/**
 * guard-no-mongoose-new-option — correctif post US-INFRA-01 (mongoose 9.13.3) :
 * l'option `new: true|false` de `findOneAndUpdate()`/`findOneAndReplace()` est
 * DÉPRÉCIÉE sous mongoose 9 (warning runtime à chaque appel :
 * « the `new` option ... is deprecated. Use `returnDocument: 'after'` instead »).
 * Remplacer par `returnDocument: 'after'` (équivalent historique) ou
 * `returnDocument: 'before'`. Sont aussi bloquées les options de connexion
 * supprimées depuis mongoose 7 (`useNewUrlParser`, `useUnifiedTopology`,
 * `useCreateIndex`, `useFindAndModify`).
 *
 * Périmètre : tous les fichiers .ts/.tsx de `backend/src` (tests inclus — une
 * assertion mock sur `{ new: true }` doit suivre le renommage).
 *
 * Usage :
 *   node scripts/ci/guard-no-mongoose-new-option.mjs              # scan (exit 1 si violation)
 *   node scripts/ci/guard-no-mongoose-new-option.mjs --self-test  # dérive contrôlée -> exit 1 attendu
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const SRC_DIR = 'backend/src';
// `new:` comme option de requête mongoose (et non un champ nommé `new` isolé)
const NEW_OPTION_RE = /\bnew\s*:\s*(?:true|false)\b/;
// options de connexion supprimées (mongoose >= 7)
const REMOVED_CONNECT_OPTION_RE = /\b(?:useNewUrlParser|useUnifiedTopology|useCreateIndex|useFindAndModify)\b/;

function listTsFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      listTsFiles(full, acc);
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

/** Violations (fichier:ligne) dans rootDir/backend/src. */
export function scanNoMongooseNewOption(rootDir) {
  const base = path.join(rootDir, SRC_DIR);
  const violations = [];
  for (const file of listTsFiles(base)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (NEW_OPTION_RE.test(line) || REMOVED_CONNECT_OPTION_RE.test(line)) {
        violations.push(`${path.relative(rootDir, file)}:${i + 1}`);
      }
    });
  }
  return violations;
}

function main() {
  if (process.argv.includes('--self-test')) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-mongoose-new-'));
    try {
      const src = path.join(tmp, SRC_DIR);
      mkdirSync(src, { recursive: true });
      writeFileSync(path.join(src, 'clean.ts'), "const r = await Model.findOneAndUpdate(f, u, { returnDocument: 'after' });\n");
      if (scanNoMongooseNewOption(tmp).length !== 0) throw new Error('self-test: clean tree must pass');
      writeFileSync(path.join(src, 'evil.ts'), 'const r = await Model.findOneAndUpdate(f, u, { new: true });\n');
      let v = scanNoMongooseNewOption(tmp);
      if (v.length !== 1 || !v[0].includes('evil.ts')) throw new Error(`self-test: new:true must be blocked, got ${v}`);
      writeFileSync(path.join(src, 'evil2.ts'), 'await mongoose.connect(uri, { useFindAndModify: false });\n');
      v = scanNoMongooseNewOption(tmp);
      if (v.length !== 2) throw new Error(`self-test: removed connect option must be blocked, got ${v}`);
      console.log('[guard-no-mongoose-new-option] self-test OK (new:true + useFindAndModify bloqués)');
      process.exit(1); // le self-test DOIT échouer globalement (dérive contrôlée)
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const root = process.cwd();
  const violations = scanNoMongooseNewOption(root);
  if (violations.length > 0) {
    console.error('[guard-no-mongoose-new-option] FAIL — options mongoose dépréciées/supprimées dans backend/src :');
    for (const v of violations) console.error(`  - ${v}`);
    console.error(
      "Utiliser `returnDocument: 'after'|'before'` (mongoose 9 déprécie `new:`) et retirer useNewUrlParser/useUnifiedTopology/useCreateIndex/useFindAndModify.",
    );
    process.exit(1);
  }
  console.log('[guard-no-mongoose-new-option] PASS: aucune option `new:` ni option de connexion supprimée dans backend/src');
}

main();
