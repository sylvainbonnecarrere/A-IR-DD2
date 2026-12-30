#!/usr/bin/env node
/**
 * check-doc-links.mjs — Contrôle des liens relatifs dans la documentation Markdown.
 *
 * Usage :
 *   node scripts/ci/check-doc-links.mjs            # mode rapport (exit 0, liste les liens cassés)
 *   node scripts/ci/check-doc-links.mjs --strict   # mode bloquant (exit 1 si des liens cassés)
 *   node scripts/ci/check-doc-links.mjs --strict --scope docs,Guides,README.md,README.fr.md,CONTRIBUTING.md
 *
 * Périmètre par défaut : tous les .md suivis par git (racine, docs/, Guides/), hors node_modules
 * et hors `Guides/90-archive/` (documents figés : leurs liens relatifs internes reflètent leur
 * emplacement d'origine antérieur à l'archivage — les éditer falsifierait des snapshots ;
 * la synthèse vivante `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` porte les pointeurs à jour).
 * Exclure l'archive se fait par défaut ; `--include-archive` pour l'inclure (mode diagnostic).
 * Liens vérifiés : liens markdown inline `[texte](cible.md)` et images `![alt](cible.png)`,
 * relatifs uniquement (http(s), mailto, ancres pures et chemins absolus ignorés).
 * Les ancres (#section) ne sont pas validées (v1) — seul le fichier cible est vérifié.
 *
 * Gouvernance : rule P6 n°5 (contrôle des liens relatifs en CI). Lot 1 de P5-b.
 * Mode CI initial : rapport (artifact) tant que l'existant n'est pas assaini — passage en
 * --strict prévu après le lot de nettoyage des liens (voir recommandations P5-b).
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// Sortie via process.stdout.write : no-console est une règle 'warn' ratchetée
// (hygiene-ratchet) — ne pas augmenter la dette de warnings eslint.
const out = (line = '') => process.stdout.write(line + '\n');

const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const args = process.argv.slice(2);
const STRICT = args.includes('--strict');
const scopeArg = args.find((a) => a.startsWith('--scope='));
const SCOPES = scopeArg ? scopeArg.slice('--scope='.length).split(',') : null;

function listMarkdownFiles() {
  const out = execSync('git ls-files "*.md"', { cwd: ROOT, encoding: 'utf-8' });
  let files = out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (SCOPES) {
    files = files.filter((f) => SCOPES.some((s) => f === s || f.startsWith(s.replace(/\/$/, '') + '/')));
  }
  return files
    .filter((f) => !f.includes('node_modules'))
    .filter((f) => args.includes('--include-archive') || !f.startsWith('Guides/90-archive/'));
}

const LINK_RE = /!?\[[^\]]*\]\(([^)\s]+?)(?:\s+"[^"]*")?\)/g;

function extractTargets(md) {
  const targets = [];
  let m;
  while ((m = LINK_RE.exec(md)) !== null) {
    let raw = m[1].trim();
    // retire un éventuel titre "..." après l'URL
    raw = raw.replace(/\s+"[^"]*"$/, '');
    if (!raw || raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('mailto:') || raw.startsWith('#')) continue;
    if (raw.startsWith('/')) continue; // chemin absolu : hors périmètre relatif
    const [pathPart] = raw.split('#');
    if (!pathPart) continue; // ancre pure dans le même fichier
    targets.push(decodeURIComponent(pathPart));
  }
  return targets;
}

const files = listMarkdownFiles();
const broken = [];
let checked = 0;

for (const rel of files) {
  const abs = join(ROOT, rel);
  let md;
  try {
    md = readFileSync(abs, 'utf-8');
  } catch {
    continue;
  }
  // ignore les blocs de code fenced (les exemples de liens y sont souvent fictifs)
  const withoutCode = md.replace(/```[\s\S]*?```/g, '');
  for (const target of extractTargets(withoutCode)) {
    checked++;
    const resolved = normalize(join(dirname(abs), target));
    if (!existsSync(resolved)) {
      broken.push({ file: rel, target });
    }
  }
}

out(`# Contrôle des liens documentaires — ${files.length} fichiers .md, ${checked} liens relatifs vérifiés`);
out(`# Mode : ${STRICT ? 'STRICT (bloquant)' : 'rapport (non bloquant)'}`);
if (broken.length === 0) {
  out('OK — aucun lien relatif cassé.');
  process.exit(0);
}
out(`\n${broken.length} lien(s) cassé(s) :`);
for (const b of broken) {
  out(`- ${b.file} -> ${b.target}`);
}
process.exit(STRICT ? 1 : 0);
