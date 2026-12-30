---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — lot 3d (sujets indépendants), 2026-12-30

## Livré (cette PR)
Déplacements `git mv` (historique préservé) + références mises à jour **dans la même PR** (46 fichiers sed + edits manuels) :
- `Guides/Features/SECURITE/` → **`Guides/30-securite/`**
- `Guides/UX/` → **`Guides/40-ux/`**
- `Guides/TODO/` → **`Guides/60-suivi/`**
- `Guides/INSIGHTS/` (racine) → **`Guides/70-insights/`**
- `Guides/Features/INFRA-MONGOOSE-9/runbook-mongoose-9.md` → **`Guides/50-operations/runbook-mongoose-9.md`** (0 référence externe)

Références migrées : `AGENTS.md` (2), `.gitignore` (patterns `Guides/TODO/*` → `60-suivi/*` + exception `J10-*.md`), `.vibe/agents/14-designer-blur.agent.toml`, `.vibe/prompts/` (09, 12, 13, 14…), `backend/README.md`, `backend/documentation/architecture/ARCHITECTURE_BACKEND.md`, commentaires code (`utils/localEndpointValidation.ts`, `components/agent-tabs/TabIconNeon.tsx`, `components/modals/AgentConfigurationModal.tsx`, `index.css` — **commentaires uniquement, vérifié par diff**), docs J10/J9/REFONTE, index vivants (`Guides/README.md`, `SYNTHESE-HISTORIQUE-ET-DECISIONS.md`, `prompts-vibe/README.md`), titres de section (`RAPPORT-ARC-2`, `AUDIT-A`).

**Exclusions documentées** : tout `Guides/Features/J10-RUNTIME/` et `Guides/Features/J9-LLM/` (lots 3b/3c à l'étude, PR #194) ; preuves figées (`preuves/`) et `90-archive/` non touchés.

**Vérifications** : gate `doc-links` strict **vert** (398 .md / 200 liens / 0 cassé) ; 0 référence restante aux anciens chemins (hors archive/preuves) ; diffs code = commentaires uniquement.

## Interaction avec le lot 3a (PR #195, en review parallèle)
- Ce lot branche depuis main **sans** le lot 3a : `Guides/ARCHITECTURE_GUIDE.md` est encore à la racine ici. Au merge des deux PR, git suivra le renommage d'`UX_FEATURES_GUIDE.md` (3d) avec les modifications de liens (3a) — formes racine utilisées dans les deux lots pour limiter les conflits. À surveiller au merge.

## Reste à faire
- **Lots 3b/3c** : à l'étude (PR #194) — 3b après stabilisation use-cases triggers ; 3c après vérif migration 009 + arbitrage emplacement `capabilities-specifiques.md`.
- **Arbitrage** : `Guides/Features/REFONTE/` (référencé par `collect-ci-report.mjs`, chemin protégé n°2) — lot dédié ou rester en place ?
- **P6** : gouvernance AGENTS.md additive + dossier `adr/` + extension en-têtes de statut aux documents vivants restants.
- **P4** captures : en pause (arbitrage n°4). Parcours B / cas d'usage : exécution propriétaire/@08 en parallèle.

## Addendum — dette de format pré-existante (traitée sans la glisser dans cette PR)

`components/agent-tabs/TabIconNeon.tsx` et `index.css` étaient **déjà non conformes Prettier sur main** (dette pré-existante, vérifié par `prettier --check` sur les versions `origin/main`). Les mettre à jour ne serait-ce qu'en commentaire les rend « changés » donc contrôlés par `format:changed` → échec CI. **Décision** : versions `origin/main` restaurées dans cette PR (leurs commentaires gardent les anciens chemins `Guides/UX/ELEMENTS.md` / `Guides/Features/SECURITE/README.md` — dette de commentaire documentée ici), et **suivi dédié à ouvrir** : PR chore de reformatage Prettier complet de ces 2 fichiers + mise à jour de leurs commentaires de chemins, à faire délibérément (hors PR docs). Ne pas recaler de baseline, ne pas glisser de reformat code dans une PR docs.
