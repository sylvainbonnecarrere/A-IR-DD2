# Prompt Vibe — Revue UX/QA page par page (session d'interview, PAS de code)

> **PRÊT — lancer depuis le dernier `origin/main`** (`996ff19`). **Ce n'est PAS une US de code** : aucun changement de code, aucune PR. La session produit un **rapport de findings** dans `Guides/40-ux/` (commit docs seul, en branche `vibe/ux-review-<suffix>`, PR ready au 1er push si commit).
> **Objectif** : les testeurs/QA valident aujourd'hui « sans erreur visible » sans forcément comprendre l'UI (ex. le bandeau « Runtime bloqué — Mongo < 7.0 (6.0.27) » sur l'env de test est un fail-closed CORRECT mais non expliqué → perçu comme un bug), ou critiquent des points UX précis (formulaire CRON de TIM, représentation du node CRON, toolbar de la carte au-delà des 3 boutons Atelier/En direct/Historique). Il manque des **use-cases pratiques**.
> **Rôle de l'agent** : interviewer @09 page par page, poser des questions ouvertes, noter fidèlement, classer. Ne PAS proposer de code.

## 0. Déroulement de la session

1. `git fetch origin main && git checkout -b vibe/ux-review-<suffix> origin/main` (branche docs-only).
2. L'agent ouvre l'app en local (ou guide @09) et passe en revue **chaque page/écran**, dans cet ordre : accueil/BOS → page Gestion (poste de pilotage G2-04) → carte workflow Atelier (toolbar complète, palette de nœuds, node agent, node CRON rouge) → modes Atelier/En direct/Historique → panneau Supervision d'un run (G2-01/02/03 : release figée, I/O par nœud, attente humaine, audit) → page TIM Scheduling (formulaire CRON, presets) → page TIM Triggers (V1) → gestion des prototypes/robots si pertinent.

## 1. Par page : questions à poser à @09 (exemples, à compléter)

- « Qu'est-ce que ce bandeau/bouton signifie pour toi ? Que ferais-tu maintenant ? » (ex. « Runtime bloqué — Mongo < 7.0 » : sait-on que c'est volontaire et quoi faire ?)
- « Quels sont les 2-3 parcours métier que tu essaies de faire et où bloques-tu ? » (use-cases pratiques manquants)
- Toolbar de la carte : au-delà d'Atelier/En direct/Historique, que signifient les autres boutons/indicateurs (diode, runtime badge, kill switch « Arrêt d'urgence », déploiement) ?
- Formulaire CRON (presets, nom obligatoire) : clair ? la limite « secondes = multiple de 60 » est-elle comprise ?
- Node CRON rouge : handles, badge armé, prochain lancement — compréhensible sans doc ?
- Différence « sélectionné » vs « automatisation active » vs « arrêt d'urgence » sur la page Gestion.

## 2. Rapport attendu (livrable)

`Guides/40-ux/revue-qa-page-par-page-2026-12-21.md` : par page — verbatim des réponses, findings classés (**bloquant / confus / manque de use-case / OK**), captures si possible, puis une **liste priorisée de propositions** (chaque proposition = candidat US avec lead suggéré). Aucun code modifié.

## 3. Règles

- Session en français avec @09 ; questions ouvertes, pas de jargon ; reformuler ce que l'utilisateur dit pour vérifier la compréhension.
- Ne jamais justifier un comportement par « c'est comme ça » — si ce n'est pas expliqué dans l'UI, c'est un finding.
- Commit docs uniquement ; PR ready au 1er push ; CI verte (docs-only) ; pas de merge de code.

## 4. Hors scope

- Toute modification de code/UI ; tout fix ; GATE 3 ; sécurité npm (déjà traité, voir `Guides/SECURITY_AUDIT.md` §2026-12-21).
