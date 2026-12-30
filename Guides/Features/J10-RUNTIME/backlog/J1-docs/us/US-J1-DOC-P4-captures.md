---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @08
---

# US-J1-DOC-P4 — Captures d'écran + `npm run docs:screenshots` (phase P4)

**Référentiel obligatoire :** audit régulier v3 (29/12/2026), Partie 2 phase P4 « Captures et démonstrations » (14 cibles listées).
**Branche :** `vibe/j10-docs-readme-7d377b2a`. **Prérequis :** P2 (README cible du GIF) et P3 (pages `docs/` cibles des captures).

## 1. Décision et objectif

- **Capturer** (dans l'ordre de valeur de l'audit) : 1) GIF du parcours complet ≈45 s (README) ; 2) carte Atelier, 2 agents liés + node trigger ; 3) menu Publication, un exemple par état (6 états) ; 4) menu Historique avec Snapshot en tête ; 5) modale CRON + bloc dernier/prochain run ; 6) webhook créé (URL copiable, bouton test) ; 7) node trigger armé (vert) / désarmé (rouge) ; 8) supervision d'un run (état par node, tokens, coût) ; 9) attente humaine (Approuver/Refuser) ; 10) page Gérer ses workflows (onglets, cartes par état, bandeau Workflow Actuel) ; 11) badge runtime ×3 + panneau « Préparer le runtime » ; 12) terminal `runtime:check` + `/api/health/ready` 200 ; 13) toast « runtime bloqué » avec cause ; 14) modales COM API et BDD.
- **Réutiliser** les 5 captures E2E existantes dans `Guides/Features/J10-RUNTIME/preuves/EZIM-G1-03/` (CRON armé/désarmé, URL webhook, test webhook).
- **Règles :** viseur fixe 1440×900, thème sombre, données de démonstration propres et identiques ; noms minuscules sans accent (`04-historique-snapshot.png`) ; un dossier par page de `docs/` ; PNG < 300 Ko (ou WebP) ; GIF < 8 Mo (ou MP4 lié) ; aucune clé/e-mail/donnée réelle visible ; chaque capture a un texte alternatif.
- **Automatisation :** créer `npm run docs:screenshots` (script Playwright, appuie sur `tests/fonctionnels` et `playwright.j10e2e.config.ts`) qui rejoue le parcours Gate 1 sur données de démo et enregistre les captures numérotées. Job **manuel**, hors CI bloquante.
- **État actuel à traiter :** 21 fichiers dans `screenshots/` (3,8 Mo, extensions `.PNG` majuscules, nom avec accent `Synthese_Mémoire.PNG`), tous antérieurs à J10 ; `Workflow_Map`, `Workflow_Manage`, `API_Node`, `BDD_Node`, `BDD_Node_test` probablement à refaire, les autres à contrôler visuellement.

## 2. Agents

- **Owner principal :** `@08-testeur-e2e`.
- **Contributeurs :** `@07-designer-ux` (règles visuelles, textes alternatifs, cohérence avec `Guides/40-ux/APP_DESIGN.md`), `@10-documentaliste` (intégration des captures dans README/`docs/` avec noms et alt), `@06-frontend` (testids si manquants pour le script de captures), `@09-architecte-applicatif` (validation du périmètre : aucune donnée réelle).
- **Fichiers :** `screenshots/` (remplacement/renommage), `docs/assets/` (copies référencées), script `docs:screenshots` + entrée `package.json`.

## 3. Analyse d'impact

- Aucun impact fonctionnel. Le script de captures est un job manuel ; il ne doit pas entrer dans la CI bloquante.
- Risque : captures avec données réelles ou secrets → revue @09 systématique avant intégration.

## 4. DoD

- [ ] Les 14 captures produites (ou réutilisées depuis `preuves/EZIM-G1-03/`), nommées selon la règle, avec textes alternatifs, intégrées dans README/`docs/`.
- [ ] `npm run docs:screenshots` fonctionne et régénère les captures numérotées.
- [ ] Anciens `screenshots/*.PNG` traités : remplacés, renommés, ou archivés — rien de périmé laissé en place sans signalement.
- [ ] Revue @09 : aucune donnée sensible visible ; PR dédiée, CI verte.

## 5. Plan

1. Inventaire visuel des 21 captures existantes (à refaire vs à garder).
2. Script Playwright `docs:screenshots` (données de démo, parcours Gate 1).
3. Production des 14 captures ; revue @07/@09.
4. Intégration README + `docs/` par @10 ; PR.
