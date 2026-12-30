# Prompt Vibe — Agent documentation J1-docs : phase P3 — documentation utilisateur `docs/`

> **PRÊT — à lancer quand la PR P2 (README EN/FR + CONTRIBUTING) est mergée.**
> **Référentiels** : `backlog/J1-docs/us/US-J1-DOC-P3-docs-utilisateur.md` (US détaillée) + `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P2-2026-12-30.md` (risques, validations) + note d'impact Jalon 4 `backlog/jalon4-docs-impact-preparation.md` (§3 : pages à créer dont `docs/monitoring-live.md`) + audit v3 partie 2 « Conseils pour la documentation utilisateur ».
> **Arbitrages propriétaire actés (30/12/2026, commentaire PR #180)** : P5 en 2 étapes ✅ ; archivage 22 historiques ✅ ; README EN+FR ✅ (fait en P2) ; **captures P4 EN ATTENTE** (après validation du livrable, avant J11 — ne pas lancer P4) ; règle P6 n°2 ✅ application immédiate.
> **Contraintes** : aucune modification applicative ; toute affirmation vérifiée dans le code ou « À VÉRIFIER » ; une PR par phase CI verte ; accord explicite du propriétaire avant chaque modification ; re-vérifier les faits datés 29–30/12/2026 ; worktree séparé, branche `vibe/j1-docs-p3-<suffix>` depuis `main`.

## 0. Lecture préalable obligatoire

1. Lire l'US P3 en entier + les recommandations P2 ; re-vérifier les faits (écrans Jalon 4 en cours de livraison côté autre agent — ne pas documenter comme livré ce qui ne l'est pas ; marquer « À VÉRIFIER » sinon).
2. Vérifier l'état réel de `docs/` (créé ou non) et des libellés i18n réels (`i18n/fr.ts`) pour le glossaire — vocabulaire d'écran, pas vocabulaire de code.
3. Activation des liens « in preparation » du README P2 une fois les pages créées (même PR ou PR de suivi).

## 1. Livrables P3 (US-J1-DOC-P3)

- `docs/index.md`, `docs/installation.md` (**3 parcours** : A « une commande » en section « bientôt » tant que l'US n'existe pas ; B poste de dev pas à pas — prérequis versionnés + commande de vérification, sections Windows (PowerShell, `Enter-NodeVersionShell.ps1`) et macOS/Linux, secrets, MongoDB, backend, frontend, **vérification finale `/api/health` + `/api/health/ready` avec résultat attendu**, premier compte ; C production → renvoi vers les runbooks `Guides/`, sans recopier), `docs/premier-workflow.md` (tutoriel 10 min), `docs/fonctionnalites/` (10 sujets de l'audit, format : à quoi ça sert / comment faire / ce qu'il faut savoir / voir aussi), `docs/cas-usage/` (3 scénarios < 15 min, **exécutés avant publication sinon « À VÉRIFIER »**), `docs/glossaire.md` (vocabulaire i18n + règle « sélectionner un workflow ne le déploie pas »), `docs/depannage.md` (erreurs réelles : `EADDRINUSE` 3001, `Cannot find module` après pull → `npm ci`, ancien `dist` servi, MongoDB trop ancien, `RUNTIME_NOT_WIRED`), `docs/monitoring-live.md` (note impact Jalon 4), page à part sur les **3 modes d'exécution** (Démonstration / Local réel / Production + badge runtime), `docs/assets/`.
- Fonctionnalité 8 (API/BDD) : indiquer clairement **POC en état local**.
- **Parcours B exécuté sur installation propre** (@08 ou propriétaire), résultat `/api/health/ready` 200, **durée notée** dans le document.

## 2. Fin de livraison — OBLIGATOIRE

À la fin de la phase : (1) fichier de recommandations `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-P3-<date>.md` ; (2) insight §10 dans `backlog/j10-backlog.md` ; (3) prompt de handoff P5 dans `backlog/prompts-vibe/` + ligne README (P4 restant en pause selon arbitrage n°4 — le handoff doit viser P5 puis P6, avec P4 réactivable sur décision propriétaire).

## 3. Hors scope

Captures (P4 en pause, arbitrage n°4) ; rangement `Guides/` (P5) ; gouvernance `AGENTS.md` (P6) ; tout chantier applicatif ; sécurité L1–L4 ; COM backend/MCP.
