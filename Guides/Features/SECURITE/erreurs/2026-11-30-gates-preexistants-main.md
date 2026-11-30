# Erreur — gates `audit:workflow-architecture:strict` et `ci:node25:runtime` en échec (pré-existant sur `main`)

**Statut :** NON BLOQUANT pour US-SEC-01 — reproduit à l'identique sur `main` (worktree propre), donc non causé par cette US.
**Contexte :** branche `feat/j8-sec-01`, session US-SEC-01, sandbox Node 24.22.1 (binaire officiel, sans nvm/volta/fnm).

## 1. `npm run audit:workflow-architecture:strict` → exit 1 (aussi sur `main`)

- Sortie : `occurrences=528`, `UNKNOWN: 3`, puis `## UNKNOWN occurrences` :
  - `.vibe/prompts/12-planificateur.agent.md:26` (`Workflow.nodes`)
  - `AGENTS.md:38` (`Workflow.nodes`, `Workflow.edges`)
- Cause racine : le mode strict fait échouer le gate sur toute occurrence `UNKNOWN` (`scripts/audit-workflow-architecture.ts` : `if (unknownOccurrences.length > 0 || strictViolations.length > 0) exitCode = 1`). Ces 3 occurrences existent déjà sur `main` (lignes de prose dans `AGENTS.md` et le prompt du planificateur). Le gate n'est pas appelé dans `.github/workflows/ci.yml`.
- Résolution : hors périmètre US-SEC-01 (toucherait `AGENTS.md` / prompts d'agents). Tracé ici ; à traiter par le propriétaire du gate si souhaité (classification de ces lignes de doc).

## 2. `npm run ci:node25:runtime` → exit 1 (aussi sur `main`)

- Sortie : le rapport de readiness s'imprime (runtime v24.22.1 conforme aux ancres `.nvmrc` / `.node-version` / `engines`), puis le script plante avec `No version manager detected` (nvm-windows / Volta / fnm absents du sandbox) et exit 1.
- Cause racine : environnementale — le sandbox ne fournit aucun gestionnaire de version Node, alors que le script exige d'en détecter un pour la « passe manuelle ». Sur `main`, même résultat (vérifié en worktree).
- Résolution : aucune côté code ; en CI (`deploy.yml`, `runtime.yml`) le runner a un gestionnaire ou la vérification passe. Aucun changement effectué (ne jamais désactiver une protection pour faire passer un test).
