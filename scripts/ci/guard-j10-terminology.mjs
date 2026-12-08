#!/usr/bin/env node
/**
 * guard-j10-terminology — gate CI US-J10-00 (J10-RUNTIME, Phase 0) :
 * NON-RÉGRESSION « `isActive` comme flag de déploiement » dans les nouveaux contrats.
 *
 * Règle (terminologie.md §3, ARC-1 risque critique n°1) : `Workflow.isActive` =
 * SÉLECTION d'espace de travail, JAMAIS déploiement. Le flag de déploiement est
 * `WorkflowDeployment.status` + `activeReleaseId`. Tout nouveau contrat
 * (fichiers `*.contract.ts` sous `backend/src/`) doit respecter ce vocabulaire.
 *
 * Contrôle : scan des fichiers `*.contract.ts` sous `backend/src/` (hors tests) :
 *   - toute occurrence de `isActive` HORS sémantique de sélection (ligne sans
 *     vocabulaire `select`/`sélection`/`current`) = FAIL ;
 *   - tout alias de flag de déploiement (`isDeployed`) = FAIL ;
 *   - `isActive` sur une même ligne que `activeRelease`/`deploy` = FAIL (les deux
 *     premières règles le couvrent déjà, listé pour le message).
 *
 * Allowlist documentée : `backend/src/domain/workflow/workspaceSnapshot.contract.ts`
 * (miroir du document legacy Workflow — `isActive` y est le champ de sélection).
 *
 * Exclusions : fichiers tests (__tests__, .test/.spec), node_modules, dist.
 *
 * Usage :
 *   node scripts/ci/guard-j10-terminology.mjs                # scan -> exit 0 PASS / 1 FAIL
 *   node scripts/ci/guard-j10-terminology.mjs --root .       # racine explicite
 *   node scripts/ci/guard-j10-terminology.mjs --self-test    # dérive contrôlée -> exit 1 attendu
 *
 * Codes de sortie : 0 = PASS, 1 = occurrence interdite détectée (FAIL), 2 = erreur d'usage.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

/** `isActive` est toléré uniquement avec une sémantique de sélection explicite sur la ligne. */
const IS_ACTIVE_RE = /\bisActive\b/;
const SELECTION_VOCAB_RE = /select|s[ée]lection|current/i;
/** Alias interdits de flag de déploiement. */
const DEPLOYED_FLAG_RES = [{ name: 'isDeployed', re: /\bisDeployed\b/i }];
/** Co-occurrence isActive + vocabulaire déploiement sur une même ligne (message explicite). */
const DEPLOY_VOCAB_RE = /deploy|activeRelease|release|production|trigger/i;

/**
 * Allowlist documentée : `workspaceSnapshot.contract.ts` reflète le document legacy
 * `Workflow` dont `isActive` est le champ de SÉLECTION (jamais de déploiement).
 */
const ALLOWED_FILES = new Set(['backend/src/domain/workflow/workspaceSnapshot.contract.ts']);

const SCAN_DIR = 'backend/src';

function isExcludedPath(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (/(^|\/)(node_modules|dist)(\/|$)/.test(normalized)) return true;
  if (/(^|\/)__tests__(\/|$)/.test(normalized)) return true;
  if (/\.(test|spec)\.ts$/.test(normalized)) return true;
  return false;
}

function walkFiles(dir, base, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry);
    const rel = path.relative(base, full);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      walkFiles(full, base, acc);
    } else if (entry.endsWith('.contract.ts')) {
      acc.push({ full, rel });
    }
  }
  return acc;
}

function scanRoot(root) {
  const hits = [];
  for (const { full, rel } of walkFiles(path.join(root, SCAN_DIR), root)) {
    const normalized = rel.split(path.sep).join('/');
    if (isExcludedPath(normalized) || ALLOWED_FILES.has(normalized)) continue;
    let content;
    try {
      content = readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const lines = content.split('\n');
    lines.forEach((line, index) => {
      if (IS_ACTIVE_RE.test(line) && !SELECTION_VOCAB_RE.test(line)) {
        hits.push({
          file: normalized,
          line: index + 1,
          pattern: DEPLOY_VOCAB_RE.test(line) ? 'isActive + vocabulaire déploiement' : 'isActive hors sémantique sélection',
          excerpt: line.trim().slice(0, 100),
        });
      }
      for (const { name, re } of DEPLOYED_FLAG_RES) {
        re.lastIndex = 0;
        if (re.test(line)) {
          hits.push({ file: normalized, line: index + 1, pattern: name, excerpt: line.trim().slice(0, 100) });
        }
      }
    });
  }
  return hits;
}

function main() {
  const args = process.argv.slice(2);
  const selfTest = args.includes('--self-test');
  const rootFlagIndex = args.indexOf('--root');
  const root = rootFlagIndex >= 0 ? path.resolve(args[rootFlagIndex + 1]) : path.resolve(process.cwd());

  if (selfTest) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'guard-j10-terminology-'));
    try {
      const domain = path.join(tmp, 'backend', 'src', 'domain');
      const workflow = path.join(domain, 'workflow');
      const release = path.join(domain, 'release');
      mkdirSync(workflow, { recursive: true });
      mkdirSync(release, { recursive: true });
      // Cas OK : isActive avec sémantique de sélection explicite -> pas de hit.
      writeFileSync(
        path.join(workflow, 'selection.contract.ts'),
        [
          '// isActive = sélection du workflow courant (OK, terminologie.md §2)',
          'export interface SelectionLike { isActive: boolean }',
          '',
        ].join('\n'),
      );
      // Allowlist : miroir legacy, isActive de sélection -> pas de hit.
      writeFileSync(
        path.join(workflow, 'workspaceSnapshot.contract.ts'),
        ['export interface SnapshotWorkflowDoc {', '  isActive: boolean;', '}', ''].join('\n'),
      );
      // Fuites contrôlées : isActive comme flag de déploiement -> hits attendus.
      writeFileSync(
        path.join(release, 'deployment.contract.ts'),
        ['export interface BadDeployment {', '  isActive: boolean; // flag de déploiement', '  isDeployed: boolean;', '}', ''].join('\n'),
      );
      writeFileSync(
        path.join(release, 'activeRelease.contract.ts'),
        ["export const activate = (w: { isActive: boolean }) => ({ activeReleaseId: w.isActive ? 'r1' : null });", ''].join('\n'),
      );
      // Contrat propre -> pas de hit.
      writeFileSync(
        path.join(release, 'release.contract.ts'),
        ['export interface WorkflowRelease { version: number; contentHash: string }', ''].join('\n'),
      );
      const hits = scanRoot(tmp);
      const files = new Set(hits.map((h) => h.file));
      const hasDeployment = hits.some((h) => h.file.endsWith('deployment.contract.ts') && h.line === 2);
      const hasIsDeployed = hits.some((h) => h.file.endsWith('deployment.contract.ts') && h.pattern === 'isDeployed');
      const hasActiveRelease = hits.some((h) => h.file.endsWith('activeRelease.contract.ts'));
      const leakedAllowlist = hits.some((h) => h.file.endsWith('workspaceSnapshot.contract.ts'));
      const leakedSelection = hits.some((h) => h.file.endsWith('selection.contract.ts'));
      if (hasDeployment && hasIsDeployed && hasActiveRelease && !leakedAllowlist && !leakedSelection && files.size === 2) {
        console.log(
          `[guard-j10-terminology] SELF-TEST OK: dérives contrôlées détectées (${hits.map((h) => `${h.pattern} dans ${h.file}:${h.line}`).join(' | ')}) -> exit 1 attendu`,
        );
        process.exit(1);
      }
      console.error(
        `[guard-j10-terminology] SELF-TEST FAILED: hits=${JSON.stringify(hits)} (attendu: hits sur deployment.contract.ts lignes 2-3 + activeRelease.contract.ts, aucun sur selection/workspaceSnapshot/release propres)`,
      );
      process.exit(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  const hits = scanRoot(root);
  if (hits.length > 0) {
    console.error(
      `[guard-j10-terminology] FAIL: ${hits.length} occurrence(s) interdite(s) « isActive comme déploiement » dans les contrats :`,
    );
    for (const hit of hits) {
      console.error(`  - ${hit.file}:${hit.line}: pattern '${hit.pattern}' — ${hit.excerpt}`);
    }
    console.error(
      "[guard-j10-terminology] Règle US-J10-00 (terminologie.md §3, ARC-1 risque critique n°1) : `isActive` = sélection d'espace de travail, JAMAIS déploiement. Flag de déploiement = `WorkflowDeployment.status` + `activeReleaseId`. Allowlist documentée : backend/src/domain/workflow/workspaceSnapshot.contract.ts (miroir legacy, champ de sélection).",
    );
    process.exit(1);
  }
  console.log(
    '[guard-j10-terminology] PASS: aucun `isActive` hors sémantique de sélection dans les contrats backend/src/**/*.contract.ts (hors allowlist workspaceSnapshot.contract.ts).',
  );
  process.exit(0);
}

main();
