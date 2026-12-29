# Rapport — Corrections UX (carte workflow, Gérer ses workflows, COM/TIM) et Jalon 2 (2026-12-29)

**Reprise après revue utilisateur : le lot UX a été repris sur le modèle confirmé (section « Modèle confirmé & reprise » du backlog). Les deux PR sont drafts, CI verte. Rien n'a été transmis à l'architecte (@09), rien n'a été mergé.**

## 1. Livraisons

| PR | Branche | Contenu | CI |
|---|---|---|---|
| **#172** (draft) | `vibe/jalon2-cycle-vie` | **Jalon 2** : cycle de vie 6 états (US-J10-E01/E02/E05/E11), bouton `S` + `flushBeforePublish`, cartes Gestion, fix seuil Mongo local/prod, insights §10 | **CI verte** |
| **#173** (draft) | `vibe/ux-corrections-carte-gestion` | **Lot UX repris** : C1-C9, G1-G3, T1-T3 selon le modèle utilisateur confirmé | **CI verte** |

Référentiels : `Guides/Features/J10-RUNTIME/audit-etats-header-snapshots-monitoring-airdd2-v3.md` (Jalon 2) et `Guides/Features/J10-RUNTIME/backlog/ux-corrections-carte-gestion-com-tim-2026-12-29.md` (lot UX + modèle confirmé).

## 2. Modèle UX confirmé (reprise)

- **TIM triggers (CRON, webhooks, events)** : **deux états seulement — « armé » ou « désactivé »**. Armé = peut se lancer ; désactivé = coupé. **Aucun « Activer l'automatisation »** (concept inventé par transposition backend, supprimé de toute l'UI).
- **Carte workflow — header** : uniquement **Atelier | Publication | Historique**. **Bouton Tester/launch retiré du header** (remplacé par Snapshot dans Historique).
- **Atelier** : pas de sous-menu ; diode **verte si mode Atelier, grise sinon** ; un seul workflow en atelier à la fois (actif/par défaut) ; un workflow **publié ne passe en Atelier que s'il est inactif**.
- **Publication** : **ligne 1 = état du workflow** (diode + libellé = état de publication) ; **ligne 2 = UNE SEULE action** : **Publier** si non publié, **rendre inactif (Désactiver)** si publié. Diode : `workshop` → grise (À publier) ; `publishing` → orange ; `published` → verte ; `published_partial` → orange ; `publish_failed` → rouge ; `disabled` → grise (Inactif).
- **Historique** : dropdown avec **Snapshot en haut** (création de snapshot en mode Atelier via `flushSave` + `createRelease`, insight-44).
- **Gérer les workflows** : onglets **Mes workflows** (défaut) / **Supervision** (Usage LLM 30 jours, montage conditionnel) ; bloc **Triggers J10 retiré** ; chaque carte = **état du workflow (jamais « Atelier »)** + **Publier** ou **rendre inactif** selon l'état ; « Activer l'atelier » réservé aux cartes **Désactivé**.
- **COM** : pages simples de gestion de connexions, blocs avec **Modifier/Supprimer dans le header**, création/édition **en modales**, **en conservant tester/requêter** (`ApiConnectionFormModal` : test de requête + réponse ; `DatabaseConnectionFormModal` : test de connexion). Blocs en **état local** (POC) — persistance backend = **US séparée**.
- **TIM** : formulaires **en modale** (`TimSchedulingPage` CRON : presets/timezone/missedRuns/prochaine exécution ; triggers/webhooks : création/modification en modale, webhooks : nom + explication métier puis **URL publique copie/test après création, jamais de secret**). `/tim/scheduling` = CRON uniquement, acquis Jalon 1 préservés.

## 3. Conséquences specs E2E

- **Gate 1 Parcours** : **armer le trigger dans TIM** (plus de bouton Activer) et **lancer les runs via l'API** (`request`) puisque le bouton Tester/launch est retiré du header — intention du parcours complet préservée.
- Specs Gate 2 / Phase 3 / Jalon 1 / Jalon 2 adaptées aux libellés/testids (diode workshop = grise « À publier »), sans casser WF-01…WF-08.

## 4. Vérifications

- **CI PR #172 et PR #173 : vertes** (Phase 3 E2E, Gate 1 Parcours, Gate 2 Preuve, Hygiene Gate, Backend Tests With Mongo, Semi-E2E anti-leak).
- Local : `tsc` (2 configs), ESLint 0 warning, Prettier OK, **jest 186 suites / 1354 tests verts**.
- Insights §10 : insight-41/42/43 (Jalon 2), insight-44 (snapshot).

## 5. Points reportés

- **C5** : affinage du contrat snapshots v3 (origines `published`/`manual`/`pre_restore`) au **Jalon 3**.
- **Persistance backend COM** : US séparée à planifier.
- **ComConnectionsPage** : hors périmètre (non montée par le routeur actif).

## 6. Prochaines étapes

1. **Validation de la gate Jalon 2 par @09**, puis **merge des PR #172 et #173 sur autorisation utilisateur**.
2. **Jalon 3** (WF-10 snapshots) puis **Jalon 4** (WF-11/12 Monitoring Live), **replay global WF-01…WF-13** avant **J11-MEDIAS**.
3. US backend COM (persistance des connexions) à planifier séparément.

## 7. Prompt mis à jour (reprise)

```text
Reprise A-IR-DD2 — Jalon 2 + lot UX selon modèle utilisateur confirmé (2026-12-29).

État : PR #172 (Jalon 2) et PR #173 (lot UX) sont drafts, CI vertes.
Modèle UX confirmé : triggers TIM = armé/désactivé uniquement ; carte Publication =
état + action unique Publier/Désactiver ; diode Publication = état de publication
(workshop = grise À publier) ; header = Atelier | Publication | Historique sans
bouton Tester ; cartes Gestion = état du workflow + Publier/rendre inactif ;
COM = pages simples + modales avec test/requête ; TIM = formulaires en modale.
Rapport : Guides/Features/J10-RUNTIME/rapport-ux-corrections-2026-12-29.md.

Demandes :
1. @09 : valider la gate Jalon 2 (WF-02…WF-08).
2. Utilisateur : autoriser le merge des PR #172 puis #173, puis Jalon 3 (WF-10)
   et Jalon 4 (WF-11/12), replay WF-01…WF-13 avant J11-MEDIAS.
3. Planifier l'US backend COM et l'affinement snapshots v3 au Jalon 3.

Contraintes : zero-secret intact, aucun concept inventé hors modèle utilisateur,
non-régression des gates, CI verte avant merge.
```
