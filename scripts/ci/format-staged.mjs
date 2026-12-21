#!/usr/bin/env node
/**
 * `format:staged` — formate les fichiers stagés avec prettier --write.
 * À lancer AVANT `git commit` (insight-37 rec 4) pour éviter l'échec du
 * Hygiene Gate en CI. Sans dependency supplémentaire (utilise prettier
 * déjà présent + git).
 *
 * Usage : `npm run format:staged && git commit -m "..."`
 * Ou brancher sur un hook pre-commit local : `git config core.hooksPath .githooks`
 * avec `.githooks/pre-commit` = `npm run format:staged && git add -u`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const prettierBin = require.resolve('prettier/bin/prettier.cjs');

let staged;
try {
  staged = execFileSync('git', ['diff', '--name-only', '--cached', '--diff-filter=ACM'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .trim()
    .split('\n')
    .filter(Boolean);
} catch {
  console.error('[format:staged] impossible de lire les fichiers stagés');
  process.exit(1);
}

if (staged.length === 0) {
  console.log('[format:staged] aucun fichier stagé — OK');
  process.exit(0);
}

console.log(`[format:staged] ${staged.length} fichier(s) stagé(s), prettier --write :`);
const result = spawnSync(process.execPath, [prettierBin, '--write', ...staged, '--ignore-unknown'], { cwd: root, stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status ?? 1);

// Re-stage les fichiers formatés.
const addResult = spawnSync('git', ['add', ...staged], { cwd: root, stdio: 'inherit' });
process.exit(addResult.status ?? 0);
