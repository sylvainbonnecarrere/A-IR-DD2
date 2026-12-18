# Insight-28 — US-J10-25 : journal d'audit en lecture bornée + pages scopées multi-workflow

## Ce qui a été décidé

- **Journal d'audit en LECTURE, pas en écriture** : le journal append-only
  `WorkflowDeploymentAudit` existait déjà en écriture (déploiements, triggers,
  `run_deleted`) et était exposé NON borné via `GET /deployments`. US-J10-25 ajoute la
  lecture dédiée bornée `GET /api/j10/workflows/:workflowId/deployments/audit?limit=`
  (défaut 50, max 100, 400 si hors borne) avec une **whitelist de champs sérialisés**
  (`serializeAuditEntry`, partagée avec `GET /deployments` qui reste inchangé) —
  ownership 403/404 comme les autres routes j10, requireAuth + rateLimiter.
- **Panneau « Audit » en mode Historique, à côté de l'historique des runs**
  (`J10AuditPanel`, monté dans `WorkflowToolbar`) : lecture seule, liste
  `j10-audit-item-<auditId>`, filtre client par action (libellés i18n ×6 avec repli
  sur la valeur brute), tout payload passé par `sanitizeHtml`.
- **Pages scopées multi-workflow par état LOCAL** : `TimSchedulingPage` garde un
  `selectedWorkflowId` local (défaut = workflow courant du canvas, lu depuis
  `useDesignStore`) — la liste des workflows vient du store (chargée au boot par
  l'orchestrateur, JAMAIS rechargée depuis la page pour éviter l'auto-sélection
  d'`loadUserWorkflows` qui changerait le workflow du canvas sous l'utilisateur).
  Tous les appels API (triggers, runs) suivent le workflow scopé ; les contrats
  routes sont inchangés (`:workflowId` déjà présent).
- **Garde-fou canvas** : « ajouter au workflow » est désactivé quand le workflow
  scopé n'est PAS celui du canvas — les nœuds du store design appartiennent au
  workflow du canvas, les synchroniser depuis une page scopée sur un AUTRE workflow
  mélangerait les topologies.

## Règles notées (réutilisables)

- Une route de LECTURE d'un journal append-only : whitelist de champs sérialisés
  partagée entre les routes qui exposent le même journal + limit borné côté route
  (le store accepte un `limit` optionnel, les appels historiques sans limit
  conservent leur comportement).
- Un sélecteur de workflow sur une page secondaire : état LOCAL qui surcharge la
  valeur par défaut du store — ne JAMAIS appeler une action store qui a des effets
  de bord globaux (auto-sélection du workflow actif) pour simplement lire la liste.
- Une action qui mute le store design (nœuds du canvas) doit être gardée quand la
  page est scopée sur un workflow DIFFÉRENT de celui du canvas.
- i18n de libellés techniques (actions d'audit) : clé `j10_audit_action_<action>`
  avec repli sur la valeur brute — les actions inconnues futur-proof sans nouvelle
  clé.
- Mock de test : `t` de `useLocalization` DOIT être stable entre les renders (fonction
  définie hors du factory du mock) — une `t` recréée à chaque render fait boucler les
  `useCallback`/`useEffect` dépendants (vu en test du panneau d'audit).
- Panneaux en overlay absolu : ne JAMAIS en ajouter dans la bande droite de la carte —
  deux positionnements ont INTERCEPTÉ les pointer events des E2E (cause racines
  confirmées par le message Playwright « intercepts pointer events ») : d'abord
  `right-[416px] top-12` (recouvrait `j10-deactivate-button` → timeout Gate 1
  Parcours), puis `right-4 top-[368px]` (recouvrait un bouton d'artefact US-J10-19
  en mode run actif). Solution retenue : section **repliable DANS LE FLUX** du
  panneau historique des runs, **repliée par défaut** (chargement lazy au dépli) —
  zéro changement d'overlay tant qu'elle n'est pas ouverte.

## Propositions d'amélioration (à arbitrer)

1. Pagination réelle du journal d'audit (curseur `occurredAt` au-delà du `limit`).
2. Panneau d'audit aussi en mode « En direct » (Supervision live) si @09 le souhaite.
