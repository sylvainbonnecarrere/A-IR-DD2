# Plan & suivi — « Runtime bloqué — Mongo < 7.0 (6.0.27) » en local (2026-12-29)

Branche : `vibe/j10-fix-mongo-min-version-7c3e` (base `main` @ `ee670073`).

## 1. Symptôme constaté

- Toast persistant sur la carte workflow : **« Runtime bloqué — Problème runtime détecté — consultez BOS → Monitoring Live. — Mongo < 7.0 (6.0.27) »**.
- Log backend : `[J10 runtime status] runtime câblé mais prérequis manquants { causes: 'MONGO_VERSION_UNSUPPORTED' }`.
- Constaté par l'architecte et d'autres utilisateurs en **local**, avec le Mongo du `docker-compose` du projet.

## 2. Cause racine

`backend/src/services/j10/runtimeStatus.service.ts` appliquait le seuil
`J10_MONGO_MINIMUM_MAJOR = 7` **dans tous les modes** : dès que le runtime est
`wired`, un Mongo < 7.0 produisait `MONGO_VERSION_UNSUPPORTED` → statut
« Runtime bloqué ».

Or :

- la stack **locale** du projet est épinglée à **MongoDB 6.0**
  (`backend/docker/docker-compose.yml` → `image: mongo:6.0`, AGENTS.md « MongoDB 6 ») ;
- le CLI `runtime:check` (`backend/scripts/runtime/runtime-utils.cjs`) n'exige
  `Mongo >= 7.0` **qu'en mode prod** (`J10_WORKER_MODE=dedicated`) — en local
  (`embedded`) la version est seulement rapportée ;
- aucun code J10 n'utilise de fonctionnalité spécifique à Mongo ≥ 7
  (migration 010 = index standards + TTL, OK en 6.0 ; aucun `$vectorSearch`,
  search index, etc. dans `backend/src`) ;
- la CI tourne en `mongo:8.0` (`.github/workflows/ci.yml`), donc le bug n'y
  était pas visible.

→ **Incohérence contrat CLI vs service de statut** : le service de statut
bloquait en local là où le CLI ne bloque qu'en prod. Mongo 6.0.27 est un
prérequis valide en local ; le seuil 7.0 n'a de sens qu'en production.

## 3. Correction retenue (meilleure option)

**Rendre le seuil Mongo dépendant du mode de worker**, aligné sur le CLI :

| Mode | Seuil | Comportement |
|---|---|---|
| `embedded` (local/dev) | **≥ 6.0** (stack épinglée `mongo:6.0`) | 6.0.27 → « Runtime prêt » ; < 6.0 → `MONGO_VERSION_UNSUPPORTED` |
| `dedicated` (prod) | **≥ 7.0** (Gate 0, fail-closed inchangé) | 6.x en prod → toujours « Runtime bloqué » |

Le code cause `MONGO_VERSION_UNSUPPORTED` reste (contrat stable) ; le payload
ajoute `mongoMinimumMajor` (additif, sans secret) pour que l'UI affiche le
bon seuil (`Mongo < 6.0` en local, `Mongo < 7.0` en prod).

Options écartées :
- **Bonter le docker-compose local en mongo:7/8** : contredit la stack épinglée
  (AGENTS.md « MongoDB 6 »), ne corrige pas les postes déjà en 6.0, et aucun
  besoin fonctionnel ne le justifie (rien en code ne requiert ≥ 7 hors prod).
- **Supprimer purement le contrôle de version** : perte de sûreté — le
  fail-closed prod (Gate 0) doit rester.

## 4. Sécurité

- Prod inchangée et fail-closed : `dedicated` + Mongo < 7.0 → toujours bloqué
  (test dédié). Aucun secret ni chemin exposé (cause courte + version + seuil
  uniquement, contrat existant US-EZIM-G1-04 préservé).
- Aucun changement de comportement en mode `stub` (Simulation).

## 5. Plan d'implémentation

- [ ] 1. `backend/src/services/j10/runtimeStatus.service.ts` : constantes
      `J10_MONGO_MINIMUM_MAJOR_PROD = 7` / `J10_MONGO_MINIMUM_MAJOR_LOCAL = 6`,
      résolution selon `workerMode === 'dedicated'`, champ `mongoMinimumMajor`
      dans le statut, commentaires à jour.
- [ ] 2. Tests backend `runtimeStatus.service.test.ts` : local 6.0.14 → prêt ;
      local 5.x → bloqué ; dedicated 6.0.27 → bloqué (prod fail-closed) ;
      dedicated 8.0 → prêt ; surcharge `mongoMinimumMajor` conservée.
- [ ] 3. Front : type `J10RuntimeStatus.mongoMinimumMajor`, badge + toast
      affichent `Mongo < {seuil}.0` (i18n avec interpolation `{min}`),
      panneau « Préparer le runtime » (local ≥ 6.0, prod ≥ 7.0), i18n 6 locales.
- [ ] 4. Tests front composants (badge, toast) + e2e EZIM si référencé.
- [ ] 5. Docs : `GATE-0-VALIDATION.md` (mode local réel : Mongo ≥ 6.0 accepté,
      ≥ 7.0 en CI/prod) + ce fichier de suivi.
- [ ] 6. Vérifications : tests backend ciblés, tests front ciblés, `tsc`,
      commit sur la branche.

## 6. Suivi

| Date | Étape | Statut |
|---|---|---|
| 2026-12-29 | Diagnostic cause racine (incohérence seuil Mongo local vs prod) | ✅ fait |
| 2026-12-29 | Branche `vibe/j10-fix-mongo-min-version-7c3e` depuis main + ce plan | ✅ fait |
| 2026-12-29 | Fix backend `runtimeStatus.service.ts` (seuil 7 prod / 6 local + `mongoMinimumMajor`) — tests 13/13 PASS | ✅ fait |
| 2026-12-29 | Fix front (type + badge `Mongo < {min}.0` + panneau + i18n 6 locales) + test badge | ✅ fait |
| 2026-12-29 | Docs (GATE-0-VALIDATION, US-EZIM-G1-04, route) + vérification + commit | ⏳ en cours |

## 7. Note inter-branche

Le toast `RuntimeBlockedToast.tsx` signalé par les utilisateurs vit sur la
branche en cours `vibe/jalon2-cycle-vie` (non commité sur main à la base de
ce fix). Au merge de cette branche, passer au toast
`t('j10_runtime_cause_MONGO_VERSION_UNSUPPORTED', 'Mongo < {min}.0', { min: status.mongoMinimumMajor ?? 7 })`
pour afficher le bon seuil (sinon le `{min}` resterait littéral). Le badge
de main gère déjà le champ.
