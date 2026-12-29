# Insight-43 — US-J10-E11 : cartes Gérer ses workflows — vN, Activer l'atelier, note invité

## Contexte

US-J10-E11 (Jalon 2) met à jour les cartes de la page *Gérer ses workflows*
(`WorkflowPilotageControls`) :

1. **Badge d'état de cycle de vie** avec diode + libellé (§3 audit v3) en remplace-
   ment du badge « automatisation » legacy.
2. **`vN` en vue principale** (arbitrage I acté) : la version publiée active
   remplace le hash tronqué 8 car. ; le hash reste en `title` (detail technique).
3. **Carte `Désactivé`** : deux actions explicites — `Activer l'atelier`
   (`POST /deployments/atelier` → `disabled → workshop` SANS réactiver les
   triggers) et `Publier` (transition `publishing` serveur).
4. **Mode invité (P6b)** : ligne « Connectez-vous pour publier ou piloter ce
   workflow » au lieu d'un vide silencieux.

## Règles notées (réutilisables)

1. **Sélection ≠ activation (invariant EZIM).** Le bouton de sélection de la carte
   (`WorkflowCard`) gère `Workflow.isActive` (sélection). Le poste de pilotage
   (`WorkflowPilotageControls`) gère l'état de cycle de vie / deployment
   (activation). Deux états indépendants, jamais confondus.
2. **Badge legacy avec fallback.** Quand `lifecycleState` est absent de la réponse
   deployment (déploiements persistés avant US-J10-E01), le badge retombe sur la
   logique legacy avec hash court dans le libellé
   (`Automatisation active ({hash})`). Non-régression des tests US-EZIM-G2-04
   préservée.
3. **`Activer l'atelier` ≠ `Activer l'automatisation`.** Deux transitions
   distinctes :
   - `Activer l'atelier` → `POST /deployments/atelier` : `disabled → workshop`,
     **SANS réactiver les triggers** (le statut de deployment reste `inactive`).
     Réservé aux workflows `disabled` (409 `LIFECYCLE_NOT_DISABLED` sinon).
   - `Activer l'automatisation` → `POST /deployments/activate` : active le
     deployment (`status → active`, `lifecycleState → published`), reactive les
     triggers. Étape distincte de Publier (G1-02).
4. **Mode invité : zéro requête j10.** Le gating `readStoredAuthDataForSession()`
   empêche tout appel j10 en invité. La note P6b explique l'absence de boutons au
   lieu de les masquer silencieusement.
5. **`vN` vs hash (arbitrage I).** Vue principale = `vN` (lisible) ; hash complet
   en `title` (detail technique pour debug). Ne pas afficher les deux à égalité
   dans la vue principale — confusion garantie.
6. **Testids cartes (partagé entre specs)** :
   - `j10-activate-atelier-<workflowId>` — bouton Activer l'atelier
   - `j10-publish-<workflowId>` — bouton Publier depuis la carte
   - `workflow-version-<workflowId>` — badge `vN`
   - `j10-guest-note-<workflowId>` — note mode invité
   - `j10-pilotage-<workflowId>-badge-<state>` — badge d'état

## Fichiers (US-J10-E11)

- `components/workflow/WorkflowPilotageControls.tsx` — badge cycle de vie + vN +
  actions carte (Activer l'atelier / Publier) + note invité
- `services/j10RuntimeService.ts` — `activateAtelier()` (POST
  `/deployments/atelier`) + `lifecycleState` dans `J10DeploymentState`
- i18n : clés `j10_activate_atelier`, `j10_guest_note`, etc. (fr + en)
