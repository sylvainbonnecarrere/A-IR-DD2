# Erreur / leçon — 2026-12-01 — US-SEC-08 : faux positif CodeQL `js/cleartext-storage` sur boucle de test (PR #54)

## Symptôme

Le check de code scanning « CodeQL » (résumé « New alerts in code changed by this pull request ») a fail la PR #54 avec **2 alertes HIGH** :

> This stores sensitive data returned by a call to `getGuestSecretKeys` / an access to `GUEST_SECRET_KEYS` as clear text — `tests/utils/guestDataUtils.test.ts:98-99`

## Diagnostic (3 itérations, commits `f5dd6bb`, `c9b1a76`, `d79a845`)

La règle `cleartext-storage` **suit la VALEUR stockée**, pas la clé :

1. `localStorage.setItem(key, `session-${key}`)` avec `key` issu de `getGuestSecretKeys()` → la valeur template propage la taint → **flagué**.
2. Remplacer par un tableau de **littéraux de chaînes** (`'arc_llm_api_key'`, …) → toujours flagué : les littéraux contenant `api_key`/`secret` sont eux-mêmes des sources sensibles.
3. Accès membres `GUEST_SECRET_KEYS.LLM_CONFIGS` dans la boucle → toujours flagué si la **valeur** contient la clé (`legacy-${key}`).
4. ✅ **Fix retenu** : itérer sur `getGuestSecretKeys()` mais stocker des **valeurs littérales** (`setItem(key, 'test-value')`) → plus aucun flux teinté dans la valeur → « No new alerts ».

Corollaire observé : `localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, 'b')` (valeur littérale) n'a **jamais** été flagué, même avec la clé teintée en premier argument.

## Leçon

Dans les **tests** qui simulent du stockage de secrets (clés factices) :

- ne jamais interpoler une clé/nom « secret-like » dans la **valeur** stockée (template `${key}`) ;
- garder les valeurs stockées en littéraux simples (`'test-value'`) ;
- les accès `CONSTANTE.X` en premier argument de `setItem` sont sans risque tant que la valeur n'est pas teintée.

C'est un faux positif inévitable dès qu'un test manipule des noms de clés réalistes — ne pas chercher à « négocier » avec CodeQL par commentaire de suppression ici, le fix par valeur littérale est plus propre.

## Validation

- `npx jest tests/utils/guestDataUtils.test.ts --runInBand` → 23/23 OK après chaque fix.
- CI PR #54 sur `d79a845` : **17/17 pass**, check CodeQL : « No new alerts in code changed by this pull request ».
