# Insight-38 — Gate 2 / G2-04 : page Gestion = poste de pilotage (sélection ≠ activation)

## Ce qui a été décidé

- **Composant `WorkflowPilotageControls`** (`components/workflow/WorkflowPilotageControls.tsx`) :
  poste de pilotage par workflow dans la page Gestion. Distingue deux états INDÉPENDANTS :
  - « sélectionné » : géré par le bouton de la card (`WorkflowCard`), badge neutre ;
  - « automatisation » : badge coloré avec `deployment.status`, hash court de la release
    active, et kill switch libellé **« Arrêt d'urgence »** (#150).
- **Actions depuis la card** (sans aller sur l'atelier) : Activer / Désactiver
  l'automatisation, déclencher / lever l'**Arrêt d'urgence** (raison obligatoire, auditée) —
  appels existants `j10RuntimeService` (G1-02 #140 / #150), mapping d'erreurs i18n.
- **Règles entérinées** :
  - Sélection ≠ activation : deux badges séparés, jamais confondus ;
  - Kill switch = « Arrêt d'urgence », DISTINCT de « Arrêter l'automatisation » (deactivate) ;
  - Jamais de kill switch implicite : la désactivation n'active JAMAIS l'arrêt d'urgence ;
  - Workflow sans déploiement → « Automatisation inactive » (pas d'erreur) ;
  - Invité / backend down → AUCUN badge, zéro requête j10 (pattern existant).
- **Intégration** : `WorkflowCard` utilise désormais `WorkflowPilotageControls` à la place
  du badge basique `WorkflowAutomationBadge` (un seul chargement par card :
  `getDeployment` + `listReleases` conditionnel pour le hash).
- **i18n ×6** : 3 nouvelles clés `j10_pilotage_*` (`inactive`, `active` avec `{hash}`,
  `emergency_stop`), réutilisation des clés `j10_deploy_*` existantes.

## Simplifications assumées (hors scope)

- **Pas de route summary** `GET /api/j10/workflows/deployments/summary` : N appels
  `getDeployment` par card acceptés (pattern existant de `WorkflowAutomationBadge`).
  Si la page Gestion grossit (pagination), créer la route summary en US dédiée.
- **Pas de swap de release** depuis la card : réservé à `J10DeploymentControls`
  (barre atelier, workflow courant). La card expose activate/deactivate/kill-switch.

## Tests

- Composant `WorkflowPilotageControls.test.tsx` : 12 tests (badges ×4, actions ×6,
  erreurs, invité/backend-down). Non-régression : 58 suites / 297 tests front verts.

## Anomalies rencontrées & recommandations (retour d'expérience G2-04)

### Dette créée : `WorkflowAutomationBadge` orphelin — ✅ SOLDÉE (cleanup livrée dans cette PR)

Le composant `components/workflow/WorkflowAutomationBadge.tsx` était orphelin après
G2-04 (remplacé par `WorkflowPilotageControls` dans `WorkflowCard`). **Cleanup livrée
dans la PR #161** : fichier supprimé, commentaires résiduels nettoyés
(`useJ10RuntimeStatusStore`, `J10RuntimeStatusBadge`, `WorkflowPilotageControls`).
Non-régression : 58 suites / 297 tests front verts, tsc + eslint OK.

### Recommandation : route summary deployments (N×2 appels)

Chaque card fait `getDeployment` + conditionnellement `listReleases` (hash) →
N×2 appels sur la page Gestion. Si la page grossit (pagination), créer
`GET /api/j10/workflows/deployments/summary` (liste bornée, whitelist) pour
réduire à 1 appel global. Reporté — voir « Simplifications assumées » ci-dessus.

### Leçon i18n : les fallbacks de `t()` doivent porter les placeholders

Bug rencontré : `t('j10_pilotage_active', 'Automatisation active', { hash })` —
le fallback sans `{hash}` fait que l'interpolation ne produit rien (badge affiché
sans hash). **Règle** : tout fallback string passé à `t()` doit contenir les
mêmes placeholders `{...}` que la clé i18n correspondante.

### Leçon Hygiene ratchet R2 : eslint avant push

Le warning `react-hooks/exhaustive-deps` (dep `t` manquante dans un `useCallback`)
a fait échouer le Hygiene Gate en CI. **Règle** : lancer `npx eslint` sur les
nouveaux fichiers modifiés avant chaque push (en plus de `format:staged`).

### Anomalie hors périmètre : Root Audit en échec (vulnérabilités npm jsdom) — ✅ CORRIGÉE

Le check `Root Audit` échouait sur `@types/jsdom`, `jest-environment-jsdom`,
`jsdom`, `parse5` (advisories high) + `semver` (moderate ReDoS) — advisories npm
publiées récemment, présentes aussi sur `main`. **Correction livrée dans cette PR** :
- Root `package.json` : overrides `jsdom@^27.4.0`, `parse5@^8.1.1`,
  `@types/jsdom@^28.0.3`, `semver@6→6.3.2`, `semver@7→7.8.6` ;
- Backend `package.json` : override `semver@6→6.3.2` (le `semver@7.8.5→7.8.6`
  existait déjà).
- `npm audit` : **0 vulnerability** sur root ET backend ; Root Audit gate PASS
  (level=high) ; non-régression 297 tests front verts avec jsdom 27.

