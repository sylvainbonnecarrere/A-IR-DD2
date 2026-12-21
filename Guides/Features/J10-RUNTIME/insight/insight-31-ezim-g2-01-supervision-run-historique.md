# Insight-31 — Gate 2 / G2-01 : supervision fidèle d'un run historique (release figée + I/O par nœud)

## Ce qui a été décidé

- **Release figée exposée sur `GET /api/j10/runs/:runId`** (additif) : la réponse porte
  désormais un champ `release` — `{ releaseId, workflowId, version, contentHash, createdAt, snapshot }`
  — avec le snapshot **whitelisté** : `webhookSecretRef` (`vault://…`) est retiré de chaque nœud
  par le sanitizer (même logique que `serializeRelease` des routes deployments). Pour un run
  interactif sans release, `release: null` est explicite (champ toujours présent, jamais absent).
  Le front ne refait plus un `listReleases` + `find` pour retrouver la release du run — elle vient
  directement du run.
- **Agrégation par nœud sur `GET /api/j10/runs/:runId/trace`** (additif, champ `nodes[]`) :
  les events typés (`step:started/completed/failed`, `llm:turn`, `tool:*`) avec `nodeId` top-level
  sont agrégés côté serveur en un résumé par nœud : `status`, `durationMs` (somme),
  `tokensIn`/`tokensOut`/`costUsd` (sommes), `error` ({message, errorClass}), `lastSeq`.
  Whitelist métrique uniquement — jamais de payload complet. Tri deterministe par `nodeId`.
- **Badge release active vs historique** : le panneau de supervision compare
  `run.releaseId` à `deployment.activeReleaseId` (déjà exposé par `GET /deployments`).
  Trois états : `release active` (cyan), `release <hash8> (historique)` (ambre),
  `Run interactif (brouillon)` (slate). Jamais de confusion sélection/activation.
- **Section « Détail par nœud » repliable DANS LE FLUX** (règle A2 insight-29) : pas d'overlay
  absolu — le panneau `J10RunSupervisionPanel` est monté dans le flux du panneau historique
  (`J10AtelierRunControls`), replié par défaut, lazy au dépli. Les artefacts `ArtifactRef` sont
  rattachés au nœud par heuristique de chemin (`output/nodes/<nodeId>/…`) et affichés avec
  chemin relatif + hash court — le téléchargement passe par le resolver existant.
- **i18n ×6** : clés `workflow.j10.supervisionLoading`, `releaseBadgeActive/Historical/Draft`,
  `releaseVersion`, `nodesTitle`, `nodesEmpty`, `nodeStatus_*`, `nodeDuration`, `nodeErrorGeneric`
  ajoutées dans fr/en/de/es/pt/ua.

## Risques levés

- **2e source de vérité** : la release figée vient du run (`run.releaseId` → `WorkflowRelease`),
  pas d'un cache front. MongoDB reste l'unique source.
- **Payloads complets dans les logs** : l'agrégation `nodes[]` ne transporte que des métriques
  whitelistées (durée, tokens, coût, message d'erreur borné par le contrat d'event).
- **Logique runtime dans `V2AgentNode`** : aucune — le panneau est un composant de présentation
  pur, la logique d'agrégation vit côté serveur (route trace).
