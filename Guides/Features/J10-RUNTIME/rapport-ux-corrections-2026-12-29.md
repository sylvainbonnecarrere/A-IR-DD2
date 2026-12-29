# Rapport — Corrections UX (carte workflow, Gérer ses workflows, COM/TIM) et Jalon 2 (2026-12-29)

**État final : les deux PR sont drafts et **CI vertes**. Rien n'a été mergé. Le livrable est prêt à être relu par @09.**

## 1. Livraisons

| PR | Branche | Head | Contenu | CI |
|---|---|---|---|---|
| **#172** (draft) | `vibe/jalon2-cycle-vie` | `fef82101` | **Jalon 2** : cycle de vie 6 états (US-J10-E01/E02/E05/E11), bouton `S` + `flushBeforePublish`, cartes Gestion, fix seuil Mongo local/prod, insights 41-43 | **verte** (run 52548912646, 35/36) |
| **#173** (draft) | `vibe/ux-corrections-carte-gestion` | `628c61ea` | **Lot UX complet** : C1-C9, G1-G3, T1-T3, reprise modèle confirmé (R1-R6), H1-H5, correctifs E2E | **verte** (35/36, nightly skippé) |

Référentiels : `Guides/Features/J10-RUNTIME/audit-etats-header-snapshots-monitoring-airdd2-v3.md` (Jalon 2) et `Guides/Features/J10-RUNTIME/backlog/ux-corrections-carte-gestion-com-tim-2026-12-29.md` (lot UX + modèle confirmé + H1-H6).

## 2. Modèle UX confirmé (reprise)

- **TIM triggers (CRON, webhooks, events)** : **deux états seulement — « armé » ou « désactivé »**. Armé = peut se lancer ; désactivé = coupé. **Aucun « Activer l'automatisation »** (concept inventé par transposition backend, supprimé de toute l'UI).
- **Carte workflow — header** : uniquement **Atelier | Publication | Historique**. **Bouton Tester/launch retiré du header** (remplacé par Snapshot dans Historique).
- **Atelier** : pas de sous-menu ; diode **verte si mode Atelier, grise sinon** ; un seul workflow en atelier à la fois (actif/par défaut) ; un workflow **publié ne passe en Atelier que s'il est inactif**.
- **Publication** : **ligne 1 = état du workflow** (diode + libellé = état de publication) ; **ligne 2 = UNE SEULE action** : **Publier** si non publié, **rendre inactif (Désactiver)** si publié. Diode : `workshop` → grise (À publier) ; `publishing` → orange ; `published` → verte ; `published_partial` → orange ; `publish_failed` → rouge ; `disabled` → grise (Inactif).
- **Historique** : dropdown avec **Snapshot en haut** (création de snapshot en mode Atelier via `flushSave` + `createRelease`, insight-44).
- **Gérer les workflows** : onglets **Mes workflows** (défaut) / **Supervision** (Usage LLM 30 jours, montage conditionnel) ; bloc **Triggers J10 retiré** ; bandeau **« Workflow Actuel » présent** (H1) ; chaque carte = **état du workflow (jamais « Atelier »)** + **Publier** ou **rendre inactif** selon l'état ; « Activer l'atelier » réservé aux cartes **Désactivé**.
- **COM** : pages simples de gestion de connexions, blocs avec **Modifier/Supprimer dans le header**, création/édition **en modales**, **en conservant tester/requêter** (`ApiConnectionFormModal` : test de requête + réponse ; `DatabaseConnectionFormModal` : test de connexion). Blocs en **état local** (POC) — persistance backend = **US séparée**.
- **TIM Scheduling** : CRON uniquement, formulaires **en modale**, blocs avec **Modifier/Supprimer en icônes header** (modèle ARCHI), **infos last run / next run en lecture seule rafraîchies par polling 15 s** (H2) — **aucun bouton Armer/Désarmer/Tester** sur les blocs (node-carte uniquement).
- **TIM Triggers & Webhooks** : webhooks uniquement, blocs avec **« Ajouter au workflow »**, création/modification/suppression **en modale sans CRON**, **bouton de création dans le header à gauche**, jargon supprimé (H3). Webhooks : nom + explication métier puis **URL publique copie/test après création, jamais de secret**.
- **Nodes TIM sur la carte** (H4) : nom = **nom utilisateur (obligatoire) + spécialité**, **diode rouge/verte armé/désarmé** (plus de badge « noeud actif » fond vert), **désarmé par défaut à l'ajout au workflow** + bouton « Armer ». **Persistance position corrigée** (H5 : appel `WorkflowNodeService.updateNode`, `PUT /v2/nodes/:nodeId`).

## 3. Correctifs E2E (causes racines, insight-45)

- **WF-13** : modale scheduler ouverte → overlay bloquait la navigation sidebar → **Échap + assertion de fermeture avant navigation** (`cf0ba290`).
- **Helpers Tim** : `page.goto()` sans injection auth → **auth_data_v1 injecté via addInitScript avant goto** ; `goto('/')` en cours de scénario → **store Zustand réinitialisé** (`currentWorkflowId` null) → goto supprimé ou réhydratation explicite (`36e43a25`, `f9c22104`).
- **Webhook 400** : `createTriggerBodySchema` webhook **`.strict()`** (kind + name seulement) → payload modale aligné.
- **Last run invisible** : blocs Scheduling figés au montage → **polling 15 s** (`628c61ea`).
- **Testid webhook** : aligné sur `j10-trigger-test-<key>` (`628c61ea`).

## 4. Vérifications

- **CI PR #172 : verte** (run 52548912646). **CI PR #173 : verte sur `628c61ea`** — Phase 3 E2E, Gate 1 Parcours, Gate 2 Preuve, Hygiene Gate, Backend Tests With Mongo, Semi-E2E anti-leak tous SUCCESS (35/36, nightly LLM Contract Live skippé).
- Local : `tsc` (2 configs), ESLint 0 warning, Prettier OK, **jest 186 suites / 1352 tests verts**.
- Insights §10 : **41/42/43** (Jalon 2), **44** (snapshot C5/C7), **45** (causes racines lot UX H + E2E).

## 5. Points reportés

- **C5** : affinage du contrat snapshots v3 (origines `published`/`manual`/`pre_restore`) au **Jalon 3**.
- **Persistance backend COM** : US séparée à planifier.
- **ComConnectionsPage** : hors périmètre (non montée par le routeur actif).
- **H6 — garde-fous web_fetch** : agents de test débloqués localement (`allowed_domains: ['example.com']` placeholder sur « Gemini Studio » — **à remplacer par les domaines réels**). **US à planifier pour les nouvelles installations** : (a) ne pas attribuer la capability 'Web Fetch Tool' sans `webSearchParams`, (b) erreur 422 `WEB_FETCH_GUARDRAILS_MISSING` **actionnable dans l'UI**, (c) scoper le garde-fou aux agents utilisant réellement web_fetch dans le graphe — **revue @02-sécurité requise** pour (c). Garde-fou **non affaibli**.

## 6. Prochaines étapes

1. **Revue @09** du livrable (ce rapport + PR #173) et **validation de la gate Jalon 2 par @09** (WF-02…WF-08 sur PR #172).
2. **Merge des PR #172 puis #173 sur autorisation utilisateur**.
3. **Jalon 3** (WF-10 snapshots) puis **Jalon 4** (WF-11/12 Monitoring Live), **replay global WF-01…WF-13** avant **J11-MEDIAS**.
4. US backend COM (persistance des connexions) et US H6 (web_fetch) à planifier séparément.

## 7. Prompt à envoyer à @09

```text
@09 — Revue du livrable UX/J10 (2026-12-29), deux PR drafts CI vertes, rien de mergé.

Contexte :
- PR #172 (vibe/jalon2-cycle-vie, head fef82101) : Jalon 2 — cycle de vie 6 états
  (workshop, publishing, published, published_partial, publish_failed, disabled),
  bouton S + flushBeforePublish, cartes Gestion. CI verte (run 52548912646).
  Peux-tu valider la gate Jalon 2 (WF-02…WF-08) ?
- PR #173 (vibe/ux-corrections-carte-gestion, head 628c61ea) : lot UX complet,
  CI verte (35/36). Rapport : Guides/Features/J10-RUNTIME/rapport-ux-corrections-2026-12-29.md,
  backlog : …/backlog/ux-corrections-carte-gestion-com-tim-2026-12-29.md.

Modèle UX appliqué (validé utilisateur — ne pas réinterpréter) :
- Triggers TIM = armé/désactivé uniquement, aucun « Activer l'automatisation ».
- Carte = Atelier | Publication | Historique ; Publication = ligne 1 état + ligne 2
  action unique (Publier ou Désactiver) ; diode = état de publication
  (workshop = grise À publier, published = verte, publish_failed = rouge).
- Atelier = pas de sous-menu, diode verte si mode Atelier ; un workflow publié ne
  passe en Atelier que s'il est inactif.
- Historique = dropdown avec Snapshot en haut.
- Gérer les workflows = onglets Mes workflows (défaut) / Supervision, cartes =
  état du workflow + Publier/rendre inactif, bandeau « Workflow Actuel » présent.
- COM = pages simples + modales avec test/requête conservé (POC local, backend = US séparée).
- TIM = Scheduling CRON-only (modales, infos last/next run en lecture seule),
  Triggers = webhooks-only (modales, URL publique copie/test, jamais de secret),
  nodes TIM = nom utilisateur + spécialité, diode armé/désarmé, désarmé par défaut.

Points soumis à ton arbitrage :
1. Validation gate Jalon 2 (PR #172) et revue UX du lot (PR #173).
2. H6 web_fetch : US nouvelles installations proposée (capability sans webSearchParams,
   erreur 422 actionnable, scoping du garde-fou) — revue @02-sécurité requise pour le scoping.
3. Affinage contrat snapshots v3 (origines published/manual/pre_restore) au Jalon 3 (WF-10).

Contraintes : zero-secret intact, non-régression WF-01…WF-08 / Gate 1 / Gate 2,
CI verte avant tout merge (merge sur autorisation utilisateur uniquement).
```
