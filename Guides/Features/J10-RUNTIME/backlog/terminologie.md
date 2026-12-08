# Terminologie produit J10-RUNTIME — contrats écrits (US-J10-00, Phase 0)

**Date :** 2026-12-08 · **Statut :** ✅ validé (glossaire de référence du jalon) · **QA-testable :** non
(doc + gate CI).

Cadrage : `../RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` (§1 verdict, §4 modèle, §5 modèle d'usage,
§7.2 CRON, §15 arbitrages) + décisions responsable 2026-12-08 (`j10-backlog.md` §10). Ce document est
la **source unique de vocabulaire** pour toutes les US du jalon (US-J10-01…12) : tout contrat, écran,
message d'erreur ou événement qui parle de sélection, publication, déploiement ou exécution **doit**
utiliser les termes ci-dessous.

> **Règle cardinale (ARC-1 risque critique n°1)** : `Workflow.isActive` = **sélection d'espace de
> travail**, PAS déploiement. Réinterpréter ce champ comme « déployé en production » est une
> régression grave. Aucun nouveau contrat ne peut utiliser `isActive` comme flag de déploiement
> (gate CI `scripts/ci/guard-j10-terminology.mjs`, §7 ci-dessous).

## 1. Glossaire produit validé

Cinq concepts, cinq objets, jamais confondus :

| Terme produit | Objet contrat | Définition | Mutabilité |
|---|---|---|---|
| **Workflow sélectionné** | `currentWorkflowId` (front) + champ legacy `Workflow.isActive` | Workflow que l'utilisateur a ouvert comme espace de travail courant. Un seul par utilisateur aujourd'hui. **Ce n'est pas un état de production.** | mutable (sélection) |
| **Brouillon (draft)** | `WorkflowDraft` + `draftRevision` | Graphe édité dans le canvas (nœuds, edges, configuration des instances). Source affichée par la vue Atelier. | mutable (édition) |
| **Release** | `WorkflowRelease` | Snapshot **immuable** et exécutable du brouillon : graphe figé, versions de prototypes/outils, capabilities, provider/modèle/descripteur, garde-fous, budgets, timeouts, politique réseau, références de secrets (jamais les secrets). Porte `version` monotone par workflow + `contentHash` stable + auteur + résultat de validation + `compatibilitySchemaVersion`. | **immuable (hash)** |
| **Déploiement** | `WorkflowDeployment` + `activeReleaseId` | État de l'automatisation d'un workflow : `not_configured` / `inactive` / `active` / `paused_error`. Seul `activeReleaseId` décide quelle release les nouveaux triggers utilisent. Plusieurs workflows peuvent être déployés simultanément pour un même utilisateur. | mutable (statut) |
| **Run** | `WorkflowRun` (+ `WorkflowRunStep`, `WorkflowRunEvent`) | Occurrence d'exécution d'un workflow, manuellement ou par trigger. Porte `workflowId`, `releaseId` (runs autonomes) ou `draftRevision` (tests interactifs), `origin` (`manual` / `interactive_test` / `cron` / `webhook` / `event` / `agent_delegation`), `triggerKey`, `idempotencyKey`, `mode: production \| interactive`. Statuts : `queued`, `running`, `waiting_human`, `blocked`, `completed`, `failed`, `cancelled`, `timed_out`, `worker_lost`, `quarantined`. | transitions guardées |

Règles dérivées :

- **Sélection ≠ déploiement ≠ release ≠ run.** Quatre axes distincts (ARC-1 §4.1) : édition (A),
  publication/déploiement (B), exécution (C) — la sélection est une variable d'UI, pas un état métier.
- Un run autonome exécute **toujours une release** (`releaseId`), jamais le brouillon courant.
- Un run interactif/test exécute le **brouillon** (`draftRevision`) et n'affecte aucun trigger.
- Un retry crée un **nouveau run** (`runId`) ; un run terminal n'est jamais remis en `queued`.
- Le terme « live » disparaît comme catégorie globale (il désignait à la fois interaction, temps réel
  et exécution autonome).

## 2. Mapping ancien concept → nouveau

| Ancien concept (code/UI actuel) | Terme nouveau | Contrat cible | Note |
|---|---|---|---|
| `Workflow.isActive = true` (« workflow actif ») | **Workflow sélectionné** | `currentWorkflowId` (front) ; `isActive` reste un champ legacy de sélection, jamais de déploiement | un seul `isActive=true` par user tant que la sélection est unique ; ne JAMAIS le lire comme statut de prod |
| « Workflow actif » affiché dans la gestion | badge **« Sélectionné »** séparé du statut **« Automatisation active »** | `WorkflowViewContext.automationStatus` | ARC-1 §14 critère 22 |
| Édition du graphe sur le canvas | **Brouillon (draft)** | `WorkflowDraft` + `draftRevision` | inchangé côté UX, renommé côté contrats |
| Sauvegarde/publish implicite du graphe | **Release** (immuable, hash) | `WorkflowRelease` (`version`, `contentHash`) | created par « Activer l'automatisation » |
| Aucun équivalent (isActive galvaudé) | **Déploiement** (`activeReleaseId`) | `WorkflowDeployment.status` + `activeReleaseId` | nouveau ; voir interdiction §3 |
| Exécution d'un outil (`UserToolRun`) | sous-agrégat d'un **run** | `WorkflowRun` → `UserToolRun` (activité enfant) | la queue outils reste l'infrastructure, pas le modèle métier du workflow |
| Boucle agentique navigateur (`runAgentLoop` front) | **run** côté serveur (mode interactif = contrat commun) | `WorkflowRun` `mode: interactive` | migration US-J10-05 |
| « Live » (bouton/état global) | **Atelier** (édition/test) ou **Supervision** (observation) | `WorkflowCanvasView` | §4 |

## 3. Interdiction : `isActive` comme flag de déploiement

- **Interdit dans tout nouveau contrat** (domaine `backend/src/domain/`, packages partagés, schémas
  Zod, types front de contrat) : utiliser `isActive` (ou tout alias `isDeployed`, `deployed`,
  `deploymentActive`) comme indicateur de déploiement, d'activation d'automatisation ou de
  production.
- Le flag de déploiement est **`WorkflowDeployment.status` + `activeReleaseId`** — rien d'autre.
- `Workflow.isActive` ne peut être lu/écrit que comme **sélection** d'espace de travail (usages
  historiques : `selectWorkflow.usecase.ts`, `WorkflowRepository.updateMany({ isActive: false })`).
- **Gate de non-régression** : `scripts/ci/guard-j10-terminology.mjs` (scan des contrats
  `backend/src/domain/**` + self-test + job CI `j10-terminology-gate`) bloque toute occurrence
  d'`isActive` hors sémantique de sélection dans les nouveaux contrats. Allowlist documentée :
  `backend/src/domain/workflow/workspaceSnapshot.contract.ts` (miroir du document legacy, champ de
  sélection). Voir §7.

## 4. Vues canvas : Atelier / Supervision (un seul canvas, deux vues)

Un seul canvas technique (React Flow), **deux vues nommées** (ARC-1 §5.1) :

```ts
type WorkflowCanvasView = 'atelier' | 'supervision';
```

| Vue | Source affichée | Édition | Interaction | Durabilité |
|---|---|---:|---|---|
| **Atelier** | `WorkflowDraft` (brouillon) | oui | oui — run manuel / test de nœud / chat | tant que le backend persiste le run ; le loopback dépend du navigateur |
| **Supervision** | `WorkflowRelease` active (ou `releaseId` du run observé) | non (« Version active — lecture seule ») | observation + approbations `waiting_human` uniquement | indépendante du navigateur |

**Règle de vue par défaut** (ARC-1 §5.1, tableau des 3 cas) :

| Cas | Vue par défaut à l'ouverture | Automatisation |
|---|---|---|
| Workflow manuel, sans trigger | **Atelier** | non configurée (`not_configured`) |
| Triggers préparés, workflow non déployé | **Atelier** (triggers visibles, badge « Inactif ») | configurée, inactive (`inactive`) |
| Workflow déployé | **Supervision** (release active, lecture seule) | active (`active`) |

`canvasView` est une préférence de navigation mémorisée par workflow dans le store d'UI — **jamais
stockée dans `WorkflowRelease`**. Exception : si le statut repasse `inactive`/`not_configured`, une
vue Supervision reste temporairement accessible pour les runs historiques, mais la destination
principale redevient Atelier. Libellés produit : « Activer l'automatisation », « Arrêter
l'automatisation », « Modifier & tester le brouillon », « Mettre à jour l'automatisation avec ces
modifications ».

## 5. Politique d'activation transactionnelle

**« Activer l'automatisation » = une seule action utilisateur = une transaction de haut niveau**
(ARC-1 §5.11, arbitrage 15.1) :

1. validation du brouillon (pas de cycle, clés dans le vault, outils autorisés, budgets présents,
   modèles loopback refusés en autonome — blocage, pas un warning) ;
2. création de la **release** (snapshot immuable + `contentHash`) ;
3. **bascule atomique** de `activeReleaseId` vers cette release + `WorkflowDeployment.status =
   'active'`.

La publication interne reste un détail d'architecture : aucun écran ne distingue « publier » puis
« activer ». Interdit tant qu'un run manuel modifie les mêmes ressources. La version active continue
de tourner jusqu'à la validation explicite d'une mise à jour (rollback/fix → `inactive` possible
depuis les détails experts).

**Arrêt des triggers** :

- **Arrêt gracieux (défaut)** — « Arrêter l'automatisation » : ferme immédiatement l'arrivée de
  nouveaux triggers, laisse les runs déjà créés se terminer, affiche leur nombre restant, propose
  l'action distincte « Arrêter les runs en cours ».
- **Arrêt forcé (explicite)** : envoie une demande d'annulation sur chaque run en cours, attend la
  preuve d'arrêt — ne prétend jamais que le système est arrêté avant confirmation.

**Politique `missedRuns` (CRON, ARC-1 §7.2)** : chaque schedule stocke expression, timezone,
`nextRunAt`, `lastRunAt`, `missedRuns: 'skip' | 'runOnce'` et la clé `(scheduleId, fireTime)`. Le
scheduler utilise un claim MongoDB atomique (`findOneAndUpdate` sur `nextRunAt`) : **une seule
instance crée le run attendu pour un `fireTime` donné**, même avec plusieurs workers.
`skip` = les exécutions manquées sont ignorées ; `runOnce` = au plus un run de rattrapage. Valeur
par défaut : `skip`.

## 6. Contrat écrit de rétention (décision responsable 2026-12-08, adoptée)

| Donnée | Politique de rétention | Justification |
|---|---|---|
| **Releases** (`WorkflowRelease`) | conservées **jusqu'à suppression explicite** de l'utilisateur | rejouabilité/rollback (ARC-1 §14 #14) ; immuables donc sans coût de dérive |
| **Events** (`WorkflowRunEvent`, contrat `runtime:event`) | **30 jours** puis purge | observabilité/replay par `seq` suffisante à court terme |
| **Transcripts** (tours LLM, blocs persistés par tour) | selon la **politique existante** (inchangée par J10) | reprise au grain du tour ; voir politique en vigueur |
| **Payloads webhook** | **effacés après traitement** (stockage minimal à la réception, cf. contrat webhook ARC-1 §7.1) | minimisation des données |
| **Médias éphémères** | **TTL 24 h** | éphémères par nature |

Valeurs configurables et visibles (ARC-1 arbitrage 15.6). Toute migration initialise
`not_configured` ou `inactive`, jamais `active`.

## 7. Isolation de périmètre + gate CI

- **Note d'isolation** : le chantier **médias/voix/providers** (médias cloud proxied, voix/Voxtral,
  matrice capabilities complète, thinking signé) = **J11-MEDIAS**, hors J10-RUNTIME (ARC-1
  arbitrage 15.7 ; specs prêtes dans `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md`).
  J10 ne traite que le runtime agentique. La rétention « médias éphémères TTL 24 h » ci-dessus est le
  seul point de contact, en contrat, sans code médias dans J10.
- **Gate CI léger** : `scripts/ci/guard-j10-terminology.mjs` — grep de non-régression « `isActive`
  comme déploiement » dans les nouveaux contrats (`backend/src/domain/**`) ; `--self-test` (dérive
  contrôlée → exit 1 attendu) ; job CI `j10-terminology-gate` (`.github/workflows/ci.yml`) + scripts
  `audit:gate:j10-terminology[:self-test]` dans `package.json`.

## 8. Handoff vers les US suivantes

- **US-J10-01** (contrats purs) : implémenter `WorkflowRelease` / `WorkflowDeployment` /
  `WorkflowRun` **avec ce vocabulaire exact** — `activeReleaseId` pour le déploiement, jamais
  `isActive` (gate CI bloque).
- **US-J10-09/10** (UX) : vues **Atelier** / **Supervision** + règle de vue par défaut du §4.
- **US-J10-07** (activation) : transaction du §5 (release + bascule atomique `activeReleaseId`).
- **US-J10-08** (Tim) : `missedRuns: skip|runOnce`, défaut `skip` (§5).
- Tout écart de vocabulaire dans un contrat = FAIL du gate + revue architecte.
