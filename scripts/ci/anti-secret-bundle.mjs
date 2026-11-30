#!/usr/bin/env node
/**
 * anti-secret-bundle — gate CI US-SEC-01 (J8-SEC) : aucun secret dans le bundle `dist/`
 * ni dans la configuration de build.
 *
 * Trois contrôles :
 *   1. scan de `dist/` (après `npm run build`) pour les patterns de secrets :
 *      `sk-[A-Za-z0-9_-]{20,}`, `AIza[0-9A-Za-z_-]{20,}`, `xai-[0-9A-Za-z_-]{20,}`,
 *      `ghp_[0-9A-Za-z]{30,}`, `gho_[0-9A-Za-z]{30,}`, `github_pat_[0-9A-Za-z_]{22,}`,
 *      `-----BEGIN … PRIVATE KEY-----` ;
 *   2. `vite.config.ts` ne doit contenir aucun `define` de clé
 *      (`process.env.*KEY|SECRET|TOKEN|PASSWORD` dans un bloc `define`) ;
 *   3. règle front : aucun `process.env.*(KEY|SECRET|TOKEN|PASSWORD)` référencé
 *      dans le code front (services/ components/ hooks/ utils/ stores/ contexts/
 *      App.tsx index.tsx config/) — grep équivalent à la règle CI demandée par US-SEC-01 ;
 *   4. règle front (revue PR #51) : aucun `process.env.X` côté front hors `NODE_ENV`
 *      et hors guard `typeof process` — Vite ne définit pas `process` dans le navigateur
 *      ("process is not defined" au runtime), n'utiliser que `import.meta.env.VITE_*`,
 *
 * Exclusions documentées (faux positifs intentionnels) :
 *   - chemins contenant `tests/`, `__tests__/`, `fixtures/`, `snapshots/` ;
 *   - fichiers `*.test.*`, `*.spec.*`, `*.snap`, `*.fixture.*` ;
 *   - `.env.example` (placeholders autorisés, mais toute affectation `*_KEY=<valeur>`
 *     non vide et non commentée y est interdite — contrôle séparé) ;
 *   - fichiers Markdown (docs, hors périmètre du grep code front).
 *
 * Les secrets détectés ne sont jamais imprimés en clair (masqués : préfixe + 4 chars).
 *
 * Usage :
 *   node scripts/ci/anti-secret-bundle.mjs                     # depuis la racine du dépôt
 *   node scripts/ci/anti-secret-bundle.mjs --dist dist --root .
 *   node scripts/ci/anti-secret-bundle.mjs --skip-dist         # contrôles config + front seuls
 *   node scripts/ci/anti-secret-bundle.mjs --self-test         # faux secret contrôlé -> exit 1 attendu, puis nettoyage
 *
 * Codes de sortie : 0 = PASS, 1 = secret/define détecté (FAIL), 2 = erreur d'usage.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const SECRET_PATTERNS = [
  { name: 'openai-like sk-', re: /sk-[A-Za-z0-9_-]{20,}/g },
  { name: 'google AIza', re: /AIza[0-9A-Za-z_-]{20,}/g },
  { name: 'xai', re: /xai-[0-9A-Za-z_-]{20,}/g },
  { name: 'github ghp_', re: /ghp_[0-9A-Za-z]{30,}/g },
  { name: 'github gho_', re: /gho_[0-9A-Za-z]{30,}/g },
  { name: 'github fine-grained', re: /github_pat_[0-9A-Za-z_]{22,}/g },
  { name: 'private key', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
];

const FRONT_SOURCE_DIRS = ['services', 'components', 'hooks', 'utils', 'stores', 'contexts', 'config'];
const FRONT_SOURCE_FILES = ['App.tsx', 'index.tsx'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const FRONT_ENV_KEY_RE = /process\.env\.[A-Za-z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Za-z0-9_]*/g;
// Contrôle 4 (revue PR #51) : Vite ne définit pas `process` dans le navigateur —
// tout `process.env.X` côté front (hors NODE_ENV, hors guard `typeof process`) plante au runtime
// ("process is not defined"). Interdit, sauf commentaire.
const FRONT_ENV_ANY_RE = /process\.env\.([A-Za-z0-9_]+)/g;
const VITE_DEFINE_KEY_RE = /define\s*:\s*\{([\s\S]*?)\n\s*\},/g;
const VITE_ENV_KEY_RE = /['"]process\.env\.[A-Za-z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Za-z0-9_]*['"]/g;
const ENV_EXAMPLE_SECRET_ASSIGNMENT_RE = /^[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*\s*=\s*\S+/;

function isExcludedPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (/(^|\/)(tests?|__tests__|fixtures?|snapshots?)(\/|$)/.test(normalized)) return true;
  if (/\.(test|spec|snap|fixture)\.[cm]?[jt]sx?$/.test(normalized)) return true;
  if (normalized.endsWith('.md')) return true;
  if (normalized.split('/').pop() === '.env.example') return true;
  return false;
}

function maskSecret(value) {
  const keep = value.slice(0, Math.min(8, value.length));
  return `${keep}…`;
}

function walkFiles(dir, base = dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = path.relative(base, full);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (isExcludedPath(rel)) continue;
      walkFiles(full, base, acc);
    } else if (stat.isFile()) {
      acc.push({ full, rel });
    }
  }
  return acc;
}

export function scanDirectoryForSecrets(dir) {
  const findings = [];
  for (const { full, rel } of walkFiles(dir)) {
    if (isExcludedPath(rel)) continue;
    let content;
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    for (const { name, re } of SECRET_PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(content)) !== null) {
        const line = content.slice(0, match.index).split('\n').length;
        findings.push({ file: rel, line, pattern: name, sample: maskSecret(match[0]) });
        if (re.lastIndex === match.index) re.lastIndex += 1;
      }
    }
  }
  return findings;
}

export function checkViteConfig(root) {
  const findings = [];
  const configPath = path.join(root, 'vite.config.ts');
  if (!existsSync(configPath)) {
    findings.push({ file: 'vite.config.ts', line: 0, pattern: 'config absente', sample: 'fichier introuvable' });
    return findings;
  }
  const content = readFileSync(configPath, 'utf8');
  let m;
  VITE_ENV_KEY_RE.lastIndex = 0;
  while ((m = VITE_ENV_KEY_RE.exec(content)) !== null) {
    const line = content.slice(0, m.index).split('\n').length;
    findings.push({ file: 'vite.config.ts', line, pattern: 'define/process.env de clé', sample: m[0] });
  }
  VITE_DEFINE_KEY_RE.lastIndex = 0;
  while ((m = VITE_DEFINE_KEY_RE.exec(content)) !== null) {
    const block = m[1];
    if (/\b(KEY|SECRET|TOKEN|PASSWORD)\b/i.test(block)) {
      const line = content.slice(0, m.index).split('\n').length;
      findings.push({ file: 'vite.config.ts', line, pattern: 'bloc define avec clé', sample: 'define: { …KEY… }' });
    }
  }
  return findings;
}

export function checkEnvExample(root) {
  const findings = [];
  const envExample = path.join(root, '.env.example');
  if (!existsSync(envExample)) return findings;
  const lines = readFileSync(envExample, 'utf8').split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || trimmed === '') return;
    if (ENV_EXAMPLE_SECRET_ASSIGNMENT_RE.test(trimmed)) {
      findings.push({
        file: '.env.example',
        line: idx + 1,
        pattern: 'affectation de secret non vide',
        sample: trimmed.split('=')[0] + '=…',
      });
    }
  });
  return findings;
}

export function checkFrontSources(root) {
  const findings = [];
  const targets = [
    ...FRONT_SOURCE_DIRS.map((d) => path.join(root, d)).filter((p) => existsSync(p)),
    ...FRONT_SOURCE_FILES.map((f) => path.join(root, f)).filter((p) => existsSync(p)),
  ];
  for (const target of targets) {
    const stat = statSync(target);
    const files = stat.isDirectory() ? walkFiles(target, root) : [{ full: target, rel: path.relative(root, target) }];
    for (const { full, rel } of files) {
      if (isExcludedPath(rel)) continue;
      if (!SOURCE_EXTENSIONS.has(path.extname(full))) continue;
      let content;
      try {
        content = readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      FRONT_ENV_KEY_RE.lastIndex = 0;
      let m;
      while ((m = FRONT_ENV_KEY_RE.exec(content)) !== null) {
        const line = content.slice(0, m.index).split('\n').length;
        findings.push({ file: rel, line, pattern: 'process.env.*KEY côté front', sample: m[0] });
      }
      FRONT_ENV_ANY_RE.lastIndex = 0;
      while ((m = FRONT_ENV_ANY_RE.exec(content)) !== null) {
        const varName = m[1];
        if (varName === 'NODE_ENV') continue;
        const lineStart = content.lastIndexOf('\n', m.index) + 1;
        const nl = content.indexOf('\n', m.index);
        const lineText = content.slice(lineStart, nl === -1 ? content.length : nl);
        const trimmed = lineText.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
        if (lineText.includes('typeof process')) continue; // guard Jest/navigateur autorisé
        const line = content.slice(0, m.index).split('\n').length;
        findings.push({ file: rel, line, pattern: 'process.env.* non supporté par Vite côté front (hors NODE_ENV / guard)', sample: m[0] });
      }
    }
  }
  return findings;
}

function printFindings(prefix, findings) {
  for (const f of findings) {
    console.error(`${prefix}  - ${f.file}:${f.line} [${f.pattern}] ${f.sample}`);
  }
}

function parseArgs(argv) {
  const args = { root: process.cwd(), dist: null, skipDist: false, skipConfig: false, skipFront: false, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      args.root = path.resolve(argv[++i] ?? '');
    } else if (arg === '--dist') {
      args.dist = path.resolve(argv[++i] ?? '');
    } else if (arg === '--skip-dist') {
      args.skipDist = true;
    } else if (arg === '--skip-config') {
      args.skipConfig = true;
    } else if (arg === '--skip-front') {
      args.skipFront = true;
    } else if (arg === '--self-test') {
      args.selfTest = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (args.dist === null) args.dist = path.join(args.root, 'dist');
  return args;
}

export function runChecks(args) {
  const findings = { dist: [], viteConfig: [], envExample: [], front: [] };
  if (!args.skipDist) {
    if (!existsSync(args.dist)) {
      throw new Error(`dist introuvable (${args.dist}) : lancez d'abord \`npm run build\` (ou --skip-dist)`);
    }
    findings.dist = scanDirectoryForSecrets(args.dist);
  }
  if (!args.skipConfig) {
    findings.viteConfig = checkViteConfig(args.root);
    findings.envExample = checkEnvExample(args.root);
  }
  if (!args.skipFront) {
    findings.front = checkFrontSources(args.root);
  }
  return findings;
}

function hasFindings(findings) {
  return Object.values(findings).some((list) => list.length > 0);
}

function runSelfTest(scriptPath) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'anti-secret-bundle-selftest-'));
  const fakeDist = path.join(tmp, 'dist', 'assets');
  mkdirSync(fakeDist, { recursive: true });
  const fakeSecretFile = path.join(fakeDist, 'chunk-fake.js');
  const fakeSecret = `sk-${'A'.repeat(24)}`;
  writeFileSync(fakeSecretFile, `export const demo = "${fakeSecret}";\n`);
  const cleanFile = path.join(tmp, 'dist', 'index.html');
  writeFileSync(cleanFile, '<!doctype html><html><body>ok</body></html>\n');

  const assert = (cond, message) => {
    if (!cond) throw new Error(`self-test failed: ${message}`);
  };
  const runChild = (extraArgs) => spawnSync(process.execPath, [scriptPath, ...extraArgs], { encoding: 'utf8' });

  try {
    // 1. dist factice avec faux secret -> le scan DOIT échouer (exit 1 attendu).
    const withSecret = runChild(['--root', tmp, '--dist', path.join(tmp, 'dist'), '--skip-config', '--skip-front']);
    assert(withSecret.status === 1, `scan du dist factice avec faux secret: exit 1 attendu, obtenu ${withSecret.status}`);
    assert((withSecret.stderr ?? '').includes('sk-'), 'le faux secret sk-… doit apparaître (masqué) dans la sortie');
    console.log('[anti-secret-bundle] self-test: dist factice + faux secret sk-… -> exit 1 (attendu), détecté');

    // 2. dist factice propre -> exit 0.
    rmSync(fakeSecretFile);
    const clean = runChild(['--root', tmp, '--dist', path.join(tmp, 'dist'), '--skip-config', '--skip-front']);
    assert(clean.status === 0, `scan du dist factice propre: exit 0 attendu, obtenu ${clean.status}`);
    console.log('[anti-secret-bundle] self-test: dist factice propre -> exit 0, OK');

    // 3. vite.config factice avec define de clé -> exit 1.
    const tmpCfg = mkdtempSync(path.join(tmpdir(), 'anti-secret-bundle-cfg-'));
    try {
      writeFileSync(
        path.join(tmpCfg, 'vite.config.ts'),
        "export default { define: { 'process.env.API_KEY': JSON.stringify(process.env.GEMINI_API_KEY) } };\n",
      );
      const badCfg = runChild(['--root', tmpCfg, '--skip-dist', '--skip-front']);
      assert(badCfg.status === 1, `vite.config factice avec define de clé: exit 1 attendu, obtenu ${badCfg.status}`);
      console.log('[anti-secret-bundle] self-test: vite.config factice avec define process.env.API_KEY -> exit 1 (attendu), détecté');
    } finally {
      rmSync(tmpCfg, { recursive: true, force: true });
    }

    // 3b. source front factice avec process.env.VITE_X (non supporté par Vite) -> exit 1.
    const tmpFront = mkdtempSync(path.join(tmpdir(), 'anti-secret-bundle-front-'));
    try {
      mkdirSync(path.join(tmpFront, 'services'));
      writeFileSync(path.join(tmpFront, 'services', 'fake.ts'), "export const u = process.env.VITE_API_URL ?? 'x';\n");
      const badFront = runChild(['--root', tmpFront, '--skip-dist', '--skip-config']);
      assert(badFront.status === 1, `front factice avec process.env.VITE_*: exit 1 attendu, obtenu ${badFront.status}`);
      console.log('[anti-secret-bundle] self-test: process.env.VITE_* côté front -> exit 1 (attendu), détecté');
    } finally {
      rmSync(tmpFront, { recursive: true, force: true });
    }

    // 4. contrôles sur le dépôt réel (config propre + front propre) -> exit 0.
    const real = runChild(['--root', process.cwd(), '--skip-dist']);
    assert(real.status === 0, `contrôles config+front sur le dépôt réel: exit 0 attendu, obtenu ${real.status}\n${real.stderr ?? ''}`);
    console.log('[anti-secret-bundle] self-test: vite.config.ts + .env.example + sources front réels -> exit 0, OK');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log('[anti-secret-bundle] self-test OK (faux secret nettoyé)');
}

function main() {
  const scriptPath = path.resolve(process.argv[1] ?? '');
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) {
    runSelfTest(scriptPath);
    return;
  }
  const findings = runChecks(args);
  const scannedDist = !args.skipDist;
  console.log(
    `[anti-secret-bundle] root=${path.relative(process.cwd(), args.root) || '.'} dist=${scannedDist ? path.relative(process.cwd(), args.dist) || 'dist' : '(skipped)'}`,
  );
  if (hasFindings(findings)) {
    console.error('[anti-secret-bundle] FAIL: secret ou define de clé détecté :');
    if (findings.dist.length) {
      console.error(`[anti-secret-bundle] dist/ (${findings.dist.length} hit(s)) :`);
      printFindings('[anti-secret-bundle]', findings.dist);
    }
    if (findings.viteConfig.length) {
      console.error('[anti-secret-bundle] vite.config.ts :');
      printFindings('[anti-secret-bundle]', findings.viteConfig);
    }
    if (findings.envExample.length) {
      console.error('[anti-secret-bundle] .env.example :');
      printFindings('[anti-secret-bundle]', findings.envExample);
    }
    if (findings.front.length) {
      console.error('[anti-secret-bundle] sources front (process.env.*KEY) :');
      printFindings('[anti-secret-bundle]', findings.front);
    }
    console.error(
      '[anti-secret-bundle] Aucun secret ne doit être présent dans le bundle, la config de build ou le code front (US-SEC-01).',
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    '[anti-secret-bundle] PASS: aucun secret dans dist/, aucun define de clé dans vite.config.ts, aucun process.env.*KEY ni process.env.* non supporté côté front',
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  try {
    main();
  } catch (error) {
    console.error(`[anti-secret-bundle] error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
