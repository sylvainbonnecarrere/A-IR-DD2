# 2026-12-08 — Catalogue de modèles LLM vide dans les formulaires (prototype/agent), sans erreur console

## Symptôme (QA, sur main)

Les listes de modèles des formulaires prototype / instance d'agent sont vides, **sans
aucune erreur console** ni requête en échec visible.

## Diagnostic (revue Vibe 2026-12-08)

Ce n'est **pas une régression de code sur main** : le dernier changement du chemin catalogue
est `7a38842` (PR #103, vague 6), déjà validé conforme par la QA. Le comportement observé est
le **repli silencieux volontaire** de `services/llm/modelCatalogClient.ts`
(`fetchModelCatalog`) : si pas de session (`auth_data_v1` absent) **ou `isBackendDown()`**,
alors **zéro requête** vers `/api/llm/models` et catalogue vide retourné — conçu pour éviter
les 401 bruyants en console (décision vague 6).

Donc « selects vides + aucune requête réseau vers `/api/llm/models` + aucune erreur » =
**backend injoignable** côté navigateur (flag `backendReachability` down), pas un bug front.

## Cause racine la plus probable sur l'env QA

L'incident `J10-RUNTIME/erreurs/erreurs-j10-02.md` : `npm ci` en backend a échoué sous
**npm 10** (lockfile écrit sous npm 11) et **npm 10 a wipé `backend/node_modules`** → backend
non redémarré / en panne → reachability down → catalogue vide silencieux.

## Résolution

1. `git pull` (main ≥ `69bee5a`) : les lockfiles sont régénérés **dual-npm** — `npm ci` passe
   sous npm 10 ET npm 11 (gate CI `lockfile-dual-npm-ci`).
2. `cd backend && npm ci` (npm 10 ou 11, les deux OK) puis rebuild + restart du backend ;
   vérifier `GET /api/health/ready` → 200.
3. Rafraîchir le front : les modèles réapparaissent (une requête `/api/llm/models` 200 est
   de nouveau émise).

## Vérification QA rapide

Onglet Network : si aucune requête `/api/llm/models` n'est émise et les selects sont vides →
backend down (voir `/api/health/ready`). Si une requête est émise et renvoie 200 mais que
les selects restent vides → remonter un vrai bug (filtrage par provider désactivé, US-J9-21).

## Résolution (2026-12-08, retour QA)

Confirmé par re-test QA : le déploiement était trop rapide (pull + restart sans `npm ci`).
Après `npm ci` puis restart back+front, les modèles/capacités réapparaissent. Cohérent avec
le diagnostic (backend down ou build front périmé → repli silencieux du catalogue, zéro
requête, zéro erreur). Aucun changement de code nécessaire côté catalogue.
