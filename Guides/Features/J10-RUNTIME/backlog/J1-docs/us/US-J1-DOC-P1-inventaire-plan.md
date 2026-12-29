---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @12
---

# US-J1-DOC-P1 — Inventaire de `Guides/` + plan de phases + questions au propriétaire (phase P1, premier livrable)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 « Premier livrable (avant toute modification) ».
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** aucun — **aucune modification de fichier avant accord explicite du propriétaire**.

## 1. Décision et objectif

Produire, sans rien déplacer :

1. **Inventaire** `Guides/90-archive/INVENTAIRE.md` : tableau de tous les fichiers `.md` de `Guides/` avec `chemin | sujet | date de dernière modification Git | statut (vivant / historique / doublon) | action (garder, fusionner dans X, archiver) | références entrantes`.
2. **Plan de phases** avec estimation et risques (P3–P5).
3. **Liste de ≤ 5 questions** pour le propriétaire (incluant le type de licence pour P0).

Contexte chiffré à vérifier en direct (ne pas reprendre les chiffres de l'audit sans recalcul) : ~351 fichiers `.md` au total dont ~280 sous `Guides/`, 51 insights, 28 fichiers US-AGENTS, comptes rendus de février 2025 encore à la racine de `Guides/`.

## 2. Agents

- **Owner principal :** `@12-planificateur`.
- **Contributeurs :** `@10-documentaliste` (statuts vivant/historique), `@09-architecte-applicatif` (validation de l'inventaire et des questions), `@04-cicd-installation` (recensement des références entrantes dans `scripts/`, `tests/`, `components/`, `AGENTS.md`, `.vibe/`).
- **Fichiers :** `Guides/90-archive/INVENTAIRE.md` (nouveau), plan de phases (dans ce dossier J1-docs), questions au propriétaire.

## 3. Analyse d'impact

- Création d'un seul fichier sous `Guides/90-archive/` (dossier à créer) ; aucun déplacement, aucune référence cassée.
- Le recensement des références entrantes prépare la table des 7 chemins protégés du backlog §4.

## 4. DoD

- [ ] `INVENTAIRE.md` couvre 100 % des `.md` de `Guides/` (généré par script + revu humainement), avec statut et action proposés.
- [ ] Chaque action « archiver/fusionner » cite la référence entrante trouvée (ou « aucune »).
- [ ] Plan de phases P3–P5 avec estimation et risques ; ≤ 5 questions au propriétaire.
- [ ] Accord explicite du propriétaire consigné avant passage à P3–P5.

## 5. Plan

1. Script de génération de l'inventaire (chemin, sujet, `git log -1 --format=%ci`, taille) → `INVENTAIRE.md`.
2. `grep` des références entrantes sur l'ensemble de `Guides/` (code, scripts, tests, AGENTS.md, .vibe).
3. Rédaction du plan + questions ; revue @09 ; envoi au propriétaire.
