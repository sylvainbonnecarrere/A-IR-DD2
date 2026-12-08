# insight-01 — US-J10-01 : hash de contenu 100 % pur et immuabilité vérifiable par le schéma (2026-12-08)

## §1 — Symptôme / risque adressé

US-J10-01 exige un `contentHash` stable sur `WorkflowRelease` dans un package **sans dépendance
DOM/Node** (le domaine sera rejoué côté front dans US-J10-02, arbitrage ARC-1 #8 : aucun import
croisé front↔back). `node:crypto` est donc interdit dans `backend/src/domain/` : réutiliser
`createHash` aurait cassé la portabilité navigateur du contrat. Le risque : un hash non
déterministe (ordre des clés JSON) produirait des releases « différentes » pour un même contenu,
cassant la règle « hash inchangé si contenu inchangé ».

## §2 — Ce qui a été livré

- `backend/src/domain/workflow/releaseHash.ts` : SHA-256 **en TypeScript pur** (encodage UTF-8
  manuel, aucun global DOM/Node), testé contre les vecteurs connus (`''`, `'abc'`, bloc 56
  octets) + `stableStringify` (clés triées récursivement) + `computeReleaseContentHash`.
- Immuabilité **vérifiée par le schéma** : `WorkflowReleaseSchema.superRefine` recalcule le hash
  du snapshot et rejette toute divergence — toute mutation = nouvelle release, sans confiance
  dans le producteur. `assertReleaseImmutable` impose `releaseId` distinct + `version` = +1.
- `executionLocus: 'server' | 'browser-loopback'` sur le run + règle ARC-1 #9 en deux points :
  un run autonome (`releaseId`) exige `executionLocus: 'server'` (refine du schéma), et
  `buildDeploymentActivation` refuse toute release contenant un modèle local
  (`releaseUsesLocalModel`) — les modèles locaux restent browser-only, jamais publiés en autonome.
- Création atomique idempotente purement déterministe côté domaine (`resolveRunCreation` sur
  `idempotencyKey`) ; le contrat documente l'index unique Mongo `(workflowId, idempotencyKey)`
  côté persistance (US-J10-03).

## §3 — Leçons / règles pour les prochaines US

- **Un hash pur + un test de vecteurs connus > une dépendance crypto** : le domaine reste
  rejouable des deux côtés (front/back) sans adaptation, et le golden test prouve la conformité
  SHA-256 sans `node:crypto`.
- **L'immuabilité se prouve par recalcul dans le schéma**, pas par convention : un snapshot muté
  après coup échoue au `safeParse` (test « tampered snapshot rejeté »).
- **ARC-1 #9 est encodé à deux niveaux** (run + activation du déploiement) : défendre la règle
  au niveau du contrat la rend testable sans infrastructure.
- Livraison conforme au process : PR #105 ouverte dès le premier push, CI à surveiller au head
  avant déclaration « livré ».

## §4 — Pour la prochaine US (US-J10-02)

`domain/agentTurn/` (state machine partagée) devra suivre le même principe : **pur, testé des
deux côtés avec les mêmes fixtures**, et réutiliser `releaseHash.ts` si un hash est nécessaire
côté front (ne jamais réimporter `node:crypto` dans un package partagé).
