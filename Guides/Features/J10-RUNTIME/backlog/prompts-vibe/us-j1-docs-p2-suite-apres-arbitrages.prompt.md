# Prompt Vibe — Agent documentation J1-docs : suite P2–P6 APRÈS arbitrages propriétaire

> **PRÊT — à lancer quand le propriétaire a mergé PR #179 (P0) et #180 (P1) et arbitré les 5 questions de PR #180.**
> **Référentiels** : `backlog/J1-docs/j1-backlog-docs-readme.md` + 7 US `backlog/J1-docs/us/US-J1-DOC-P0…P6` + `backlog/J1-docs/RECOMMANDATIONS-AGENT-DOC-2026-12-30.md` (état des lieux, risques, validations en attente) + `Guides/90-archive/INVENTAIRE.md` (P1) + note d'impact Jalon 4 `backlog/jalon4-docs-impact-preparation.md`.
> **Contraintes (rappelées par le propriétaire)** : aucune modification applicative ; rien supprimé (`git mv` vers `Guides/90-archive/` uniquement) ; toute affirmation vérifiée dans le code ou marquée « À VÉRIFIER » ; **une PR par phase, CI verte avant merge** ; accord explicite du propriétaire avant chaque modification ; 7 chemins protégés mis à jour dans la même PR si déplacés ; règle P6 n°3 ; **re-vérifier les faits dans le code à la reprise** (ils datent du 29–30/12/2026) ; worktree séparé pour ne pas perturber les autres agents.

## 0. Lecture préalable obligatoire

1. Lire `RECOMMANDATIONS-AGENT-DOC-2026-12-30.md` (risques + validations en attente) et re-vérifier les faits datés.
2. Résoudre le **décompte providers cloud** laissé « À VÉRIFIER » en P0 (11 providerIds au catalogue curé vs « 9 » historique) — trancher la définition avec @13 avant P2.
3. Vérifier que PR #179/#180 sont mergées et que les 5 arbitrages propriétaire sont actés (les recopier en tête de session).

## 1. Séquencement (une PR par phase, CI verte)

P2 (README EN/FR + CONTRIBUTING, @10) → P3 (`docs/` utilisateur dont `monitoring-live.md`, @10+@07+@08, parcours B exécuté sur installation propre) → P4 (captures + `npm run docs:screenshots`, @08+@07 ; intégrer les 6 captures déjà faites par le propriétaire) → P5 (rangement `Guides/` en 2 étapes : (a) index+archivage des 22 historiques validés, (b) déplacements par sujet + références mortes `Guides/WIP/*` + 7 chemins protégés + contrôle des liens CI, @09+@10+@04) → P6 (gouvernance `AGENTS.md` additive, @09+@10).

## 2. Fin de livraison — OBLIGATOIRE (instruction propriétaire)

À la fin de chaque session/phase, créer et pousser : (1) fichier de recommandations ; (2) insights §10 de `backlog/j10-backlog.md` (≥1 par phase livrée) ; (3) prompt de handoff dans `backlog/prompts-vibe/` + ligne README, avec état des validations en attente.

## 3. Hors scope

Tout chantier applicatif (Jalon 4/5 côté autre agent) ; sécurité L1–L4 (chantier @02 séparé) ; H6 web_fetch ; COM backend/MCP (bloqués tant que L1–L4 non soldés).

## 4. Branche

Nouvelle branche `vibe/j1-docs-p<phase>-<suffix>` depuis `main` à chaque phase, dans un worktree séparé.
