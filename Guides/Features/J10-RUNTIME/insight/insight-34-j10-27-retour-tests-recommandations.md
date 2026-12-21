# Insight-34 — US-J10-27 : retour d'expérience tests Mongo/Jest + recommandations @09

Complément d'insight-35. Anomalies d'infrastructure de test rencontrées pendant US-J10-27
(solubilisées dans la PR #158) et recommandations produit pour la suite.

## Anomalies d'infrastructure de test (backend Jest)

1. **Le cleanup global `afterEach` de `backend/src/__tests__/setup.ts` ne couvre pas les
   collections accédées en driver raw.** Il itère `mongoose.connection.collections`, qui ne
   contient que les collections ENREGISTRÉES PAR MONGOOSE (modèles compilés). Une collection
   seedée via `mongoose.connection.db.collection('agent_instances')` n'y figure pas → les
   documents persistent entre les tests du même fichier (pollution inter-tests, summaries faussés).
   - **Workaround appliqué** : `deleteMany({})` explicite en `beforeEach` des suites qui seedent
     en raw.
   - **Recommandation** : soit enregistrer une collection via un modèle Mongoose minimal dans le
     setup des suites raw, soit documenter la règle « seed raw ⇒ cleanup raw explicite ».
2. **Index unique `executionId` d'`AgentInstance` vs seeds raw legacy.** Les documents legacy
   n'ont pas d'`executionId` ; les insérer en raw alors que le modèle est importé (index unique
   construit par autoIndex) provoque `E11000 duplicate key` (tous les docs sans `executionId`
   valent `null`). Il faut des `executionId` explicites et uniques dans les seeds raw.
3. **Pas d'`await import()` dynamique sous Jest CJS** : `TypeError: A dynamic import callback was
   invoked without --experimental-vm-modules`. Utiliser des imports statiques dans les tests
   backend (même famille que le contournement driver mongo ≥ 7.6 documenté NODE-7832 dans
   `setup.ts`).

## Recommandation produit pour @09 (suite possible)

- **Le CTA « rattacher un prototype » ne débloque pas le graphe à lui seul.** Il crée une NOUVELLE
  instance via le flow from-prototype ; l'instance orpheline (et son nœud) reste en place, donc
  les runs/releases restent en 422 `RUN_GRAPH_INVALID` / `RELEASE_GRAPH_INVALID` jusqu'à
  suppression EXPLICITE du nœud orphelin par l'utilisateur. C'est assumé (« jamais de suppression
  silencieuse », insight-35 §4), mais c'est une friction UX réelle.
- **Piste d-US ultérieure** : un endpoint « reattach in place » (`PUT /api/workflows/:id/instances/:instanceId/prototype`
  avec `prototypeId` + ownership, qui pose `prototypeId`, `prototypeVersion` résolu depuis le
  prototype et `snapshotStatus: 'ok'`) permettrait de réparer l'instance existante et de débloquer
  le graphe sans suppression — à cadrer après retour utilisateur sur #158.
  → **LIVRÉ PAR US-J10-28** (route `PUT /api/workflows/:id/v2/instances/:instanceId/prototype`, insight-36).

## Note CI

- Au push d'un commit docs suivant le push de code, les runs GitHub Actions précédents sont
  **automatiquement annulés** (concurrency `cancel-in-progress`) puis relancés : comportement
  normal, ne pas interpréter comme un échec.
- CI PR #158 verte au head de code `974322e` : runs `50830836206` (CI) et `50830836196`
  (Security) en `success` — Gate 1 Parcours 4m56s, Phase 3 4m3s, Backend Tests Mongo 4m20s,
  CodeQL OK ; `LLM Contract Live` = skipping (nightly, normal).
