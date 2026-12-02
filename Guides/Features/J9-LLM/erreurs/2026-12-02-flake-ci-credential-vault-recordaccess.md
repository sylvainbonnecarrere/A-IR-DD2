# Incident CI 2026-12-02 — flake `credential-vault.service.test.ts` « recordAccess écrit un audit sans valeur de clé » (job « Backend Tests With Mongo », PR US-J9-01)

## Symptôme

Job CI `Backend Tests With Mongo` (run 46977295491, job 143808260521) en FAIL sur la PR
`feat/j9-llm-01` : 1 test en échec sur 1047 — `src/__tests__/credential-vault.service.test.ts:127`
`expect(audit!.tokens).toBe(42)` → reçu `undefined` (l'audit trouvé existe, `at` est une `Date`,
mais sans `tokens`).

Le même test passe en local : `cd backend && npx jest src/__tests__/credential-vault.service.test.ts --runInBand`
→ 8/8 PASS (rejoué 3×), et la suite backend complète locale → 149 suites / 1018 tests PASS, 0 échec.
Les CI récentes de `main` (ex. run 46970042258 sur `fc0ddd2`) sont vertes.

## Cause racine (avec preuve)

`CredentialVaultService.setCredential` appelle `recordAccess(userId, provider)` **sans** `tokens`
(`backend/src/services/llm/credentialVault.service.ts:125`), puis le test appelle
`recordAccess(userId, 'OpenAI', { tokens: 42 })` (ligne ~122 du test) : **deux documents d'audit**
sont insérés pour le même `(userId, provider)`.

Le modèle indexe `{ userId: 1, provider: 1, at: -1 }`
(`backend/src/models/CredentialAccessAudit.model.ts:49`) et le test fait
`CredentialAccessAudit.findOne({ userId, provider })` **sans tri explicite** : l'index est utilisé,
l'ordre dépend de `at` à **précision milliseconde**. Si les deux écritures tombent dans la même
milliseconde (machine CI rapide), l'ordre entre les deux docs est indéfini et `findOne` peut
retourner celui de `setCredential` (sans `tokens`) → assertion en échec. En local, les deux
`new Date()` diffèrent de ≥ 1 ms → le doc avec `tokens` (le plus récent) est retourné → PASS.

**Ce flake est pré-existant sur `main`** (aucun fichier J8-SEC modifié par US-J9-01 :
`git diff origin/main..HEAD -- backend/src/services backend/src/models` = vide) ; la PR J9-01
l'a simplement révélé par hasard de timing.

## Correctif appliqué dans cette PR

Aucun (hors périmètre US-J9-01 : ne pas toucher au code J8-SEC). Incident consigné ici ;
re-run du job CI pour repartir d'un run vert.

## Leçon retenue / piste pour le propriétaire J8-SEC (`02-securite`)

Rendre le test déterministe, par ex. :
- `findOne(...).sort({ at: -1, _id: -1 })` dans le test, ou
- requête sur le doc avec `tokens` (`findOne({ userId, provider, tokens: { $exists: true } })`), ou
- côté service : audit en **upsert** par `(userId, provider)` si un seul doc d'audit courant est voulu,
  ou index unique partiel.
Ne pas compter sur la granularité milliseconde de `at` pour ordonner des écritures concurrentes.
