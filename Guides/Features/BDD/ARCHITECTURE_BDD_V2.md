---
statut: vivant
jalon: V2 (cutover) — J10
dernière-revue: 2026-12-30
propriétaire: @01
---

# Architecture Base de Données — V2 (document vivant)

> **Remplace la relique V1** `Guides/90-archive/Features/BDD/ARCHITECTURE_BASE_DONNEES.md` (mars 2026), qui décrivait une architecture frontend-centric (state local/localStorage) **en contradiction avec les invariants V2** — ne pas l'utiliser comme référence. Présente synthèse : `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` (§2, ligne 6).
>
> Faits vérifiés dans le code le **2026-12-30** (`backend/src/models/`, `backend/src/repositories/`, `backend/src/migrations/`, `AGENTS.md`).

## 1. Invariants architecturaux (non négociables)

1. **MongoDB = seule source de vérité persistante.** Pas de Redis. Aucune `Map` en mémoire ne porte l'état métier de production.
2. **Zéro reliquat V1** : ne jamais lire/écrire les champs embarqués legacy `nodes` / `edges` du modèle `Workflow`. Graphe V2 : `useDesignStore` (front, source unique en édition) + **`WorkflowNodeV2`** (collection `workflow_nodes_v2`) / **`WorkflowEdge`** (back).
3. **Robots** : chaque prototype appartient à un robot (`creator_id` — Archi, Bos, Com, Phil, Tim) avec gouvernance (`robot-governance.middleware.ts`).
4. **Zero-secret** : clés chiffrées AES-256-GCM au repos, coffre en écriture seule (`CredentialVaultService` seul déchiffreur) ; jamais de secret dans une réponse API, un log, un événement WS, le `localStorage` invité ou le bundle `dist/`.
5. **Sandbox** : code utilisateur uniquement via conteneur Docker éphémère (`ExecutionOrchestrator`), timeouts + AbortController, garde-fou SSRF (`urlValidator.ts`).

## 2. Modèles (collections) — inventaire vérifié `backend/src/models/` au 2026-12-30

| Domaine | Modèles |
|---|---|
| Identité & settings | `User`, `UserSettings`, `SecretMetadata`, `CredentialAccessAudit` |
| Agents | `AgentPrototype`, `AgentTemplate`, `AgentInstance`, `AgentJournal`, `AgentTurnTrace` |
| Workflow & graphe V2 | `Workflow`, `WorkflowNodeV2` (collection `workflow_nodes_v2`), `WorkflowEdge`, `WorkflowNode` (legacy, lecture seule de migration) |
| Cycle de vie J10 | `WorkflowRelease`, `WorkflowDeployment`, `WorkflowDeploymentAudit`, `WorkflowQueueJob`, `WebhookSecret` |
| Runs & artefacts | `RunArtifact`, `UserToolRun`, `UserTool`, `ArtifactPublication`, `MediaReference` |
| LLM | `LLMConfig`, `LlmUsageMetric`, `LocalLLMProfile`, `LegacyModelAlias`, `CloudConnectionProfile` |

> Les noms de collections exacts se lisent dans chaque fichier `*.model.ts` (ex. `workflow_nodes_v2` dans `WorkflowNodeV2.model.ts:144`).

## 3. Repositories (accès aux données)

`backend/src/repositories/` : `WorkflowRepository` (+ `IWorkflowRepository`), `AgentInstanceRepository` (+ `IAgentInstanceRepository`), `UserRepository` (+ `IUserRepository`), `MediaReferenceRepository`, `artifactRepository`, et leurs `__tests__/`. Les routes sont **minces** : la logique métier vit dans `application/` (use cases) et `domain/` (contrats purs, state machines).

## 4. Migrations (001 → 015, vérifié au 2026-12-30)

| Migration | Objet |
|---|---|
| `001_add_localEndpoint` | endpoint local (modèles locaux) |
| `005_user_functions_eol` | fin de vie des fonctions utilisateur legacy |
| `006_media_reference_catalog_backfill` | backfill du catalogue média |
| `007_security_ownership_indexes` | index de sécurité/ownership |
| `008_workflow_v1_to_v2_migration` | **migration V1 → V2** du graphe |
| `009_agent_capabilities_backfill` | backfill capabilities agents |
| `010_j10_runtime_persistence` | persistance runtime J10 |
| `011_workflow_v2_edges_draft` | edges V2 en brouillon |
| `012_j10_triggers_persistence` | persistance des triggers |
| `013_artifact_publication_indexes` | index publication d'artefacts |
| `014_j10_webhook_secrets` | secrets de signature webhook |
| `015_agent_instance_orphaned_marker` | marqueur d'instance orpheline |

## 5. Runs durables & files

File de runs **durable sur MongoDB** (`WorkflowQueueJob`) avec **baux** (leases), renouvellement et **fencing** : un run incertain est quarantainé, jamais rejoué automatiquement depuis un état mutable ; réconciliation exclusivement via `fence-and-retry` (preuve de quiescence). Readiness `/api/health/ready` = HTTP 200 seulement si MongoDB connecté **et** worker actif (`backend/src/server.ts:246`).

## 6. Sécurité des données

- Credentials LLM : chiffrés AES-256-GCM, coffre write-only ; audit d'accès sans valeur de clé (`CredentialAccessAudit`).
- Secrets webhook : `WebhookSecret` (migration 014), jamais exposés.
- Ownership : index de sécurité (migration 007) ; les routes vérifient le propriétaire (403/404 anti-oracle d'énumération).
- Aperçus JSON I/O : caviardage/troncature **backend avant sérialisation HTTP** (contrat zero-secret figé, `Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md`).

## 7. Pour aller plus loin

- `AGENTS.md` §Stack / §Invariants / §Layout — référence projet prioritaire.
- `Guides/Features/INFRA-MONGOOSE-9/` — migration driver Mongoose 9 (GHSA résolues).
- `Guides/Features/J10-RUNTIME/` — persistance runtime, triggers, releases.
- `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` — historique des décisions BDD (V1 → V2).
