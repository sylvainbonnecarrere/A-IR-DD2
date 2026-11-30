# Insight `06-frontend` — clôture US-SEC-08 (secrets guest en `sessionStorage` + wipe `pagehide`)

Pistes non bloquantes, à voter en revue de jalon J8-SEC.

## 1. Un seul point d'entrée pour les secrets guest (déjà posé, à propager)

Tous les accès aux clés secrètes guest passent désormais par `utils/guestDataUtils.ts`
(`readGuestSecret` / `writeGuestSecret` / `removeGuestSecret` / `wipeGuestSecrets`).
Propager ce pattern : interdire par grep CI (US-SEC-10, garde-fou
`guard-no-secret-localstorage.mjs` prévu) tout `localStorage.*Item` avec un nom de clé
secret-like hors de `guestDataUtils` — la migration one-shot y reste le seul endroit où
`localStorage` peut encore contenir un secret, et elle le supprime immédiatement.

## 2. `sessionStorage` scopé à l'onglet : UX plutôt que contournement

Ne PAS « réparer » la perte cross-onglet en recopiant les secrets dans `localStorage`
(ce serait annuler l'US). L'avertissement `GuestSessionWarning` (« rouvrir dans le même
onglet / resaisir la clé ») est la bonne réponse produit. Piste : en US-SEC-09, le test
e2e anti-leak doit vider **les deux** stockages avant le scénario (une ancienne version
de l'app peut avoir réécrit `localStorage` entre-temps, et la migration one-shot
réapparaîtrait alors).

## 3. `pagehide` non fiable à 100 % : ne pas s'y fier seul

Le handler `pagehide`/`beforeunload` (`installGuestSecretsWipeOnPageHide`) est un plus ;
la garantie principale reste le vidage natif de `sessionStorage` à la fermeture de
l'onglet (kill process compris). Ne pas ajouter de logique « restauration » au
redémarrage : un secret absent de `sessionStorage` doit rester absent.

## 4. Double stockage au login : déjà couvert, à tester en e2e

`wipeGuestData()` nettoie les clés secrètes dans les deux stockages (défense en
profondeur). Le test e2e US-SEC-09 peut le vérifier : login après une session guest avec
secrets en `sessionStorage` ET copie legacy en `localStorage` → les deux vides après.

## 5. Reliquat Arc-LLM en mode authentifié (US-SEC-10)

En guest, `arc_llm_api_key` est lue via `readGuestSecret` (sessionStorage). En mode
authentifié, Arc-LLM ne doit lire **aucune** clé du stockage navigateur : faire passer
Arc-LLM par `POST /api/llm/credentials` write-only comme les autres providers (cutover
US-SEC-10) — ne pas le casser avant.
