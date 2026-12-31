# Prompt Vibe — Handoff US-QA-TIM : suite (point 5 sécurité L1-L4/H6 débloqué)

> **PRÊT — à lancer après merge de la PR #203** (US-QA-TIM, branche
> `vibe/j10-qa-tim-nodes-independance`, 6 points livrés, insight-53).
> **Agents :** @02-sécurité (owner du chantier sécurité), @03-backend, @06-frontend,
> @10-securite-audit (revue), @04-cicd-installation (L4 ops), @09 (verdict/merge).

## 0. État de départ

- **US-QA-TIM livrée** : indépendance trigger/node (suppression carte = `DELETE
  /v2/nodes/:nodeId` uniquement, jamais `deleteTrigger`), modale nom d'instance,
  page Scheduling (Déployé sur la carte : N / Armés : N / lifecycle en header),
  dimensions + header full-bleed + plein écran du node TIM, Tester masqué sur
  cron + toasts arm/test. Voir `insight-53-qa-tim-nodes-independance.md` et
  `backlog/recommandations-qa-tim-nodes-2026-12-31.md`.
- **Conséquence directe :** le **point 5 de la priorisation @09 est DÉBLOQUÉ** —
  lancer le chantier sécurité `us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`
  (lots L1 → H6(a,b) → L3 → L2 → L4, une PR par lot, revue @02 + verdict @09).

## 1. Mission

1. relire l'état post-QA-TIM : `git fetch && git checkout main && git pull`,
   vérifier que la PR US-QA-TIM est mergée ;
2. lancer le chantier sécurité L1-L4/H6 selon son prompt (condition non
   négociable §4.3 : aucune US persistance COM/MCP avant soldage) ;
3. en parallèle des lots, solder les suivis en attente listés dans
   `us-j10-qa-suite-apres-429-save.prompt.md` (amendement contrat P8 §1 +
   `perEntryBytes` @02/#191, arbitrage L Jalon 3/@16, annexe A transcript/@03).

## 2. Points d'attention hérités de QA-TIM

- **E2E à surveiller au merge** : `EZIM.G1.triggers`, `EZIM.UX.j10-23`,
  `EZIM.Jalon5.replay-global` (WF-07/08/13) — la modale de nom d'instance ajoute
  une étape dans « Ajouter au workflow », le Testeur node est webhook-only.
- **Armement par instance** : non implémenté (armement = état du trigger
  backend). Si un besoin @09 émerge, c'est un contrat additif backend séparé.
- **QA manuelle DoD §8** de QA-TIM à faire avec codes HTTP si pas encore fait.

## 3. Livrables attendus

- Une PR par lot sécurité, CI verte au head, revue @02 + verdict @09.
- Mise à jour du TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` (cases
  cochées avec n° de PR) + ligne §10 du backlog + insight §10 par lot.
