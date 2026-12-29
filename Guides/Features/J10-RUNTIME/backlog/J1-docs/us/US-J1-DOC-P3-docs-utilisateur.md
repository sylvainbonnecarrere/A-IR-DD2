---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @10
---

# US-J1-DOC-P3 — Documentation utilisateur `docs/` (phase P3)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P3 + « Conseils pour la documentation utilisateur ».
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** P1 (inventaire + accord propriétaire).

## 1. Décision et objectif

Créer `docs/` (documentation publique, français d'abord) :

- `docs/index.md`, `docs/installation.md` (3 parcours : A « une commande » en section « bientôt » tant que l'US `docker compose up` n'existe pas ; B poste de développement pas à pas — prérequis avec versions et commande de vérification (Node 24.22.1 exact, Docker, Python 3.11+), sections Windows (PowerShell, `Enter-NodeVersionShell.ps1`) et macOS/Linux, génération des secrets, MongoDB, backend, frontend, vérification finale `/api/health` + `/api/health/ready`, premier compte ; C production → renvoi vers `Guides/50-operations/`), `docs/premier-workflow.md` (tutoriel 10 min), `docs/fonctionnalites/` (10 sujets listés par l'audit, format : à quoi ça sert / comment faire / ce qu'il faut savoir / voir aussi), `docs/cas-usage/` (3 scénarios reproductibles < 15 min), `docs/glossaire.md`, `docs/depannage.md`, `docs/assets/`.
- Page à part : les **trois modes d'exécution** (Démonstration / Local réel / Production) en langage utilisateur + badge « Simulation / Runtime prêt / Runtime bloqué ».
- Erreurs réelles à documenter avec correction : `EADDRINUSE` port 3001 ; `Cannot find module` après `git pull` (refaire `npm ci`) ; ancien `dist` servi après changement de config ; MongoDB trop ancien ; `RUNTIME_NOT_WIRED` si `J10_EFFECT_HANDLERS` ≠ `wired`.
- Fonctionnalité 8 (API/BDD) : indiquer clairement **POC en état local** tant que la persistance backend n'existe pas.
- Glossaire en vocabulaire d'écran (libellés i18n), avec la règle « sélectionner un workflow ne le déploie pas ».
- Chaque cas d'usage est exécuté avant publication, sinon marqué « À VÉRIFIER ».

## 2. Agents

- **Owner principal :** `@10-documentaliste`.
- **Contributeurs :** `@07-designer-ux` (captures par page, vocabulaire d'écran), `@08-testeur-e2e` (exécution du parcours B sur installation propre + durée notée, vérification des cas d'usage), `@03-backend`/`@16-runtime-engine-specialist` (vérification des messages d'erreur et des 3 modes), `@09-architecte-applicatif` (revue de vérité, arbitrage « À VÉRIFIER »).
- **Fichiers :** arbre `docs/` (nouveau).

## 3. Analyse d'impact

- Aucun impact fonctionnel ; `docs/` n'est référencé par aucun chemin protégé (à confirmer en P5).
- Risque : installation non reproductible → le parcours B doit être exécuté pour de vrai par @08 ou le propriétaire, durée notée.

## 4. DoD

- [ ] Arborescence `docs/` complète (index, installation, premier-workflow, 10 pages fonctionnalites, 3 cas-usage, glossaire, dépannage, assets).
- [ ] Parcours B exécuté sur installation propre, résultat `/api/health/ready` 200, durée notée dans le document.
- [ ] Chaque cas d'usage exécuté ou marqué « À VÉRIFIER » ; aucune affirmation non vérifiée.
- [ ] PR dédiée, CI verte.

## 5. Plan

1. Squelette `docs/` + glossaire (vocabulaire i18n vérifié dans `i18n/`).
2. `installation.md` parcours B exécuté pas à pas + erreurs documentées ; parcours A « bientôt ».
3. Pages fonctionnalites (10 sujets) + cas-usage exécutés ; `premier-workflow.md`.
4. Revue @09/@08 ; PR.
