---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — agent documentation J1-docs (fin de session P0/P1, 2026-12-30)

**Conformément au prompt de reprise** (`backlog/prompts-vibe/us-j1-docs-reprise-apres-jalons.prompt.md` §2) : fichier de recommandations + insights §10 + prompt de handoff.

## 1. Livré dans cette session

| Phase | PR | Contenu | CI au push |
|---|---|---|---|
| P0 | **#179** (`vibe/j1-docs-p0-license-readme`) | `LICENSE` MIT + hotfix README (COM/API/BDD marqués POC local, MCP retiré, 8→6 langues vérifié, providers À VÉRIFIER, capture pré-J10 retirée, note de statut) | verte (0 fail constatée, 3 jobs en cours au dernier check) |
| P1 | **#180** (`vibe/j1-docs-p1-inventaire`) | `Guides/90-archive/INVENTAIRE.md` (299 fichiers, script + heuristique documentée) + plan P3–P5 + 5 questions propriétaire | en cours au push |

Lecture préalable §0 faite sur `origin/main` le 2026-12-30 : LICENSE absent, README 459 lignes inchangé depuis le 02/12, `docs/` absent, références mortes `Guides/WIP/*` confirmées, 299 `.md` sous `Guides/`, gap contrat zero-secret **déjà soldé** (PR #177 mergée).

## 2. Ce qui reste (P2–P6) et ordre de reprise proposé

1. **Arbitrage propriétaire des 5 questions P1** (dans PR #180) — **bloquant pour P3–P5**.
2. **P2** — README EN/FR + CONTRIBUTING (réécriture complète ; recalculer le décompte providers laissé « À VÉRIFIER » en P0).
3. **P3** — `docs/` utilisateur (dont `docs/monitoring-live.md` de la note d'impact Jalon 4) ; parcours B à exécuter sur installation propre.
4. **P4** — captures (14 cibles ; 6 déjà faites localement par le propriétaire : capture-1…4, 7, 8) + `npm run docs:screenshots`.
5. **P5** — rangement `Guides/` en 2 étapes (a) index+archivage (b) déplacements ; résoudre les références mortes `Guides/WIP/*` ; 7 chemins protégés mis à jour dans la même PR ; contrôle des liens en CI.
6. **P6** — gouvernance `AGENTS.md` (additive).

## 3. Risques signalés

- **Décompte providers cloud** : README dit « 9 », catalogue curé compte **11 providerIds** — trancher en P2 (définition : providerId catalogue vs provider réellement câblé avec adaptateur).
- **Inventaire P1 = heuristique** : ~217 fichiers « récents non référencés » exigent une revue humaine avant tout archivage en P5 — ne pas archiver en masse sur la seule heuristique.
- **Captures** : les 6 captures locales du propriétaire ne sont pas encore versionnées (non suivies dans git) — à intégrer en P4 avec la convention de nommage (minuscules sans accent).
- **Dépendance Jalon 4** : les pages `docs/` P3 décrivent des écrans en cours de livraison (Monitoring Live) — re-vérifier les faits à la reprise.

## 4. Validations en attente (état au 2026-12-30)

- Merge PR #179 (P0) et #180 (P1) — CI verte requise avant merge.
- 5 arbitrages propriétaire (PR #180 §« Questions »).
- Licence MIT : **actée** (P0 livrée).
