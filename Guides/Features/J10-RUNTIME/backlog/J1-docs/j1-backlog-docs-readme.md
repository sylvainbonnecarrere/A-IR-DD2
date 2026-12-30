---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-29
propriétaire: @09
---

# J1-DOCS — Backlog documentation & README (volet « vitrine » de la clôture J10)

**Statut :** backlog actif — planification seule, aucune modification de fichier livrée dans ce lot
**Date :** 29 décembre 2026
**Décision source :** document de l'auditeur régulier « Analyse du cap et prompt documentation (v3, 29 décembre 2026) », **Partie 2** (prompt documentation) ; la Partie 1 (recommandations code/sécurité) relève de l'étape 2 « analyse des gains + plan de faisabilité », hors périmètre de ce backlog.
**Décideur :** Agent 09 — Architecte applicatif central
**Branche :** `vibe/j10-docs-readme-7d377b2a`
**Exécution :** agents 10 (documentaliste), 12 (planificateur), 07 (UX), 08 (E2E), 04 (CI/CD), 02/10-sécurité, avec arbitrage @09

## 1. Mission

Deux objectifs, dans cet ordre de priorité (source : Partie 2 de l'audit v3) :

1. **Documents d'entrée** : README court et honnête, `LICENSE`, documentation utilisateur (`docs/`) avec installation pas à pas et fonctionnalités.
2. **Rangement de `Guides/`** : documentation technique logique, navigable, sans perte d'historique (archive dans `Guides/90-archive/`, `git mv` uniquement).

Ce backlog ne :

- ne modifie **aucun comportement applicatif** (seuls des chemins de fichiers référencés dans le code peuvent changer, cf. §4) ;
- ne traite pas les dettes sécurité/qualité de la Partie 1 de l'audit (§4.2–§4.9) — elles feront l'objet d'un plan de faisabilité séparé ;
- ne démarre aucune phase avant l'accord explicite du propriétaire (règle de la Phase 0 de l'audit).

## 2. Règles de décision

1. L'agent 09 tranche les arbitrages (licence, déplacements de `Guides/`, priorités de phases).
2. L'agent 10-documentaliste produit les documents ; 12-planificateur tient l'inventaire et le plan ; 07 et 08 produisent/vérifient les captures ; 04 câble le contrôle de liens en CI.
3. **Rien n'est supprimé** : ce qui est périmé est archivé avec `git mv` dans `Guides/90-archive/` (historique conservé).
4. **Toute affirmation d'un document destiné aux utilisateurs est vérifiée** (code ou commande exécutée) ; sinon la mention « À VÉRIFIER » est écrite. Aucun chiffre repris sans recalcul.
5. **Une PR par phase**, CI verte avant la suivante.
6. Tout déplacement de fichier s'accompagne, **dans la même PR**, de la mise à jour des références codées (§4) et du contrôle automatique des liens.
7. Aucun nouveau fichier de documentation si une section existante convient (règle de gouvernance P6).

## 3. Phases et US

| Phase | US | Contenu | Owner principal | Priorité |
|---|---|---|---|---|
| P0 | `us/US-J1-DOC-P0-licence-vitrine-hotfix.md` | `LICENSE` + hotfix README (affirmations fausses/périmées, captures périmées signalées) | @10-documentaliste | P0 |
| P1 | `us/US-J1-DOC-P1-inventaire-plan.md` | Inventaire `Guides/90-archive/INVENTAIRE.md` + plan de phases + ≤5 questions au propriétaire | @12-planificateur + @10 | P0 (bloquante pour P3–P5) |
| P2 | `us/US-J1-DOC-P2-readme-doc-entree.md` | `README.md` (EN, ~150 lignes), `README.fr.md`, `CONTRIBUTING.md` | @10-documentaliste | P1 |
| P3 | `us/US-J1-DOC-P3-docs-utilisateur.md` | `docs/` : installation (3 parcours), premier workflow, fonctionnalites/, cas-usage/, glossaire, dépannage | @10-documentaliste + @07 | P1 |
| P4 | `us/US-J1-DOC-P4-captures.md` | Captures à refaire (14 cibles listées par l'audit) + `npm run docs:screenshots` (job manuel) | @08-testeur-e2e + @07 | P2 |
| P5 | `us/US-J1-DOC-P5-rangement-guides.md` | Index `Guides/README.md`, archivage, déplacements par sujet, mise à jour des 7 chemins protégés, script de contrôle des liens en CI | @09 + @10 + @04 | P2 |
| P6 | `us/US-J1-DOC-P6-gouvernance.md` | 6 règles de gouvernance ajoutées à `AGENTS.md` + en-tête de statut obligatoire sur les docs vivantes | @09 + @10 | P2 |

Séquencement : P0 et P1 peuvent tourner en parallèle (P0 ne touche pas à `Guides/`) ; P2 après P0 ; P3 après P1 ; P4 après P2/P3 (les pages `docs/` servent de cible aux captures) ; P5 en dernier (déplacements de `Guides/`), éventuellement en deux étapes (a) index + archivage, (b) déplacements par sujet si les chemins protégés rendent le tout trop risqué ; P6 peut être mené en parallèle de P5.

## 4. Chemins protégés (dépendances relevées dans le code — à ne pas casser)

| Fichier | Dépendance |
|---|---|
| `scripts/ci/guard-gateway-egress.mjs` | lit `Guides/Features/J10-RUNTIME/runbook-j10-12-egress.md` et `Guides/Features/J10-RUNTIME/insight/` (motif `insight-1x-*egress*.md`) |
| `scripts/ci/collect-ci-report.mjs` | cite `Guides/Features/REFONTE/README.md` |
| `tests/unitaires/descriptorCapabilities.test.ts` | **lit** `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` : le test échoue si le fichier bouge |
| `components/workflow/J10RuntimePreparePanel.tsx` | lien GitHub vers `Guides/Features/J10-RUNTIME/US-AGENTS/GATE-0-VALIDATION.md`, visible par l'utilisateur |
| `scripts/audit-workflow-architecture.ts` | exclut `Guides/` du périmètre d'audit |
| `AGENTS.md` (5 occurrences) et `.vibe/` (17 fichiers, 19 références) | les agents suivent ces chemins |
| `backend/src/controllers/workflow.controller.ts` | commentaires pointant `Guides/WIP/...` (dossier à vérifier) |

Règle : tout déplacement s'accompagne, dans la même PR, de la mise à jour de ces références et du passage au vert du script de contrôle des liens (US P5).

## 5. En-tête de statut obligatoire (tout document technique vivant de `Guides/`)

```markdown
---
statut: vivant | historique | remplacé-par: <chemin>
jalon: J10
dernière-revue: AAAA-MM-JJ
propriétaire: @NN
---
```

Un document `historique` ne reçoit plus de modification ; il est lié depuis le document qui le remplace.

## 6. Critères d'acceptation globaux (repris de l'audit v3)

- Un lecteur qui ne connaît pas le projet comprend en 30 secondes ce que c'est et ce qui fonctionne aujourd'hui.
- Une personne qui n'a jamais ouvert le dépôt suit `docs/installation.md` (parcours B) sans aide et obtient une application qui répond sur `/api/health/ready` ; le parcours a été exécuté sur une installation propre, durée notée.
- `LICENSE` existe et correspond au badge affiché.
- Aucun lien relatif cassé (contrôle automatique en CI) ; CI verte ; les 7 dépendances de chemins du §4 à jour.
- Tout document de `Guides/` a un en-tête de statut ; rien n'a été supprimé.
- Le rapport final liste ce qui a été déplacé, fusionné, archivé, et ce qui reste « À VÉRIFIER ».

## 7. Hors périmètre (renvoyé à l'étape 2 — analyse des gains Partie 1)

Ligne d'état dérivée « publié · triggers armés » (§4.2), sécurité JWT/CSP/`apiKey`/endpoints locaux (§4.3), tests des 11 fonctions natives du sandbox (§4.4), ADR relations entre nodes (§4.6), migration React Flow 12 (§4.7), bandeau d'indicateurs globaux (§4.8), registre d'outils unique (§4.9), libellés mineurs (§4.10). Ces points seront évalués dans le plan de faisabilité ajouté au backlog de clôture J10.

> **État 2026-12-30** : licence **MIT annoncée publiquement** (badge README + §licence) mais **pas de validation propriétaire explicite enregistrée** et pas de fichier `LICENSE` sur main → P0 **VALIDÉ (MIT confirmé par le propriétaire le 30/12/2026)** — PR #179 mergée `ddf6405`. Process launched : PR #179 (P0 LICENSE MIT + hotfix README, CI verte), #180 (P1), #181 (livraison + handoff).
