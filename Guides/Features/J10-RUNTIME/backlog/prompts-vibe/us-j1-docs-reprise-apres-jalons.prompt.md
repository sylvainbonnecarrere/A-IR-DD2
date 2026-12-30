# Prompt Vibe — Agent 2 (documentation J1-docs) : reprise APRÈS les jalons — phases P0–P6, une PR par phase, AUCUNE modif applicative

> **PRÊT — à lancer quand le propriétaire reprend l'étape 1 documentation** (actuellement en pause jusqu'à la fin des jalons Jalon 4 / E5). Branche de travail : `vibe/j10-docs-readme-7d377b2a` (PR #175 mergée `3acaccd` ; contrat figé `ae0e55a` et revue @02 `aca01a3` sur main).
> **Référentiels** : `backlog/J1-docs/j1-backlog-docs-readme.md` (backlog maître + tableau §4 des **7 chemins protégés**) + 7 US `backlog/J1-docs/us/US-J1-DOC-P0…P6` + analyse des gains `backlog/j10-backlog-cloture-gains-faisabilite-partie1.md` + note d'impact Jalon 4 `backlog/jalon4-docs-impact-preparation.md`.
> **Contraintes (rappelées par le propriétaire)** : aucune modification applicative ; rien supprimé (`git mv` vers `Guides/90-archive/` uniquement) ; toute affirmation vérifiée dans le code ou marquée « À VÉRIFIER » ; **une PR par phase, CI verte avant merge** ; accord explicite du propriétaire avant chaque modification ; les 7 chemins protégés mis à jour dans la même PR si déplacés (règle §4) ; règle P6 n°3 (toute US changeant un écran → page `docs/` + capture signalée).

## 0. Lecture préalable obligatoire

1. Lire le backlog J1-docs en entier, les 7 US, l'analyse des gains partie 1, et re-vérifier les faits dans le code (date de vérification à mettre à jour).
2. **Incohérence connue à résoudre en P5** : `backend/src/controllers/workflow.controller.ts:9-10` référence `@see Guides/WIP/…` mais `Guides/WIP/` n'existe pas → mettre à jour les références ou archiver proprement (jamais de suppression).
3. `docs/` n'existe pas encore → P3 crée les pages (dont `docs/monitoring-live.md` listée dans la note d'impact Jalon 4).

## 1. Séquencement (une PR par phase, CI verte)

P0 (LICENSE + hotfix README, @10) et P1 (inventaire `Guides/90-archive/INVENTAIRE.md`, @12+@10) en parallèle → P2 (README EN/FR + CONTRIBUTING, @10) → P3 (docs utilisateur `docs/`, @10+@07+@08) → P4 (captures + `npm run docs:screenshots`, @08+@07) → P5 (rangement `Guides/` + contrôle des liens en CI + 7 chemins protégés, @09+@10+@04, éventuellement en 2 étapes) → P6 (gouvernance `AGENTS.md`, additive uniquement, @09+@10).

## 2. Fin de livraison — OBLIGATOIRE (instruction propriétaire)

À la fin de chaque session/phase, créer et pousser :
1. **Le fichier de recommandations** de l'agent (ce qui reste, risques, ordres de reprise proposés) ;
2. **Les insights** au §10 du backlog J10 (`backlog/j10-backlog.md`) — ≥1 par phase livrée ;
3. **Le prompt de handoff** que l'agent suivant doit recevoir (fichier `backlog/prompts-vibe/` + ligne README) — avec état des validations en attente.

## 3. Règles de prudence (instruction propriétaire : exhaustif et prudent)

- Ne jamais dépasser le périmètre de la phase ; ne jamais toucher au code applicatif ; marquer « À VÉRIFIER » plutôt qu'affirmer ; relire chaque US avant de l'exécuter (les faits datent du 29/12/2026).
- CI verte au head de chaque PR avant merge ; PR ready-for-review dès le 1er push.

## 4. Hors scope

- Tout chantier applicatif (Jalon 4/E5 en cours côté autre agent) ; sécurité L1–L4 (chantier @02 séparé) ; H6 web_fetch ; COM backend/MCP (bloqués tant que L1–L4 non soldés).
