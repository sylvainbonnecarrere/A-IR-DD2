# PROMPT VIBE — US-SEC-08 : Guest — secrets en `sessionStorage` + wipe on `pagehide` (J8-SEC)

> Nouvelle session Vibe sur A-IR-DD2. **US-SEC-08 est la prochaine US après US-SEC-07** (main = merge PR #53).
> Branche : `feat/j8-sec-08` depuis `main`. Un commit. PR vers `main`.

Agent : `@06-frontend` (revue `@02-securite`).

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md` (méthodologie + checklist revue §3)
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-08** + handoff US-SEC-08 déposé par US-SEC-07 (pièges connus : sessionStorage scopé à l'onglet, `pagehide` non fiable à 100 %)
4. Code concerné :
   - `utils/guestDataUtils.ts` — `GUEST_STORAGE_KEYS` (lignes ~40-77) : clés **secrètes** = `llm_configs_guest`, `llmAgentWorkflow_configs` (legacy), `arc_llm_api_key`, `local_llm_profiles_v1` (profils locaux pouvant contenir des tokens) ; `wipeGuestData()`, `checkGuestDataExists()` (ligne ~176)
   - `services/llmConfigService.ts` (ligne 35 `STORAGE_KEY = GUEST_STORAGE_KEYS.LLM_CONFIGS`, commentaire ligne ~199 « mode guest non-sécurisé »)
   - `services/arcLLMService.ts:120,132` — lit encore `localStorage.getItem('arc_llm_api_key')` en clair (relevé en revue PR #51)
   - `services/persistenceService.ts` — clés guest non secrètes (workflow, agents) qui **restent en localStorage** (règle produit : seules les données secrètes sont effacées à la fermeture)
   - `utils/SettingsStorage.ts` (`user_settings_guest` — non secret, reste en localStorage)
   - `contexts/AuthContext.tsx` (lignes ~310, ~361 : `checkGuestDataExists()` ; `wipeGuestData()` au login/logout)
   - `App.tsx` — poser le handler `pagehide`/`beforeunload`

## Mission

En mode **guest** (pas de compte), déplacer les secrets de `localStorage` vers `sessionStorage` et les wipe à la fermeture de l'onglet. Règle produit : **secrets** (`llm_configs_guest`, legacy `llmAgentWorkflow_configs`, `arc_llm_api_key`, `local_llm_profiles_v1`) → `sessionStorage` + wipe `pagehide` ; **données non secrètes du workflow** (workflow, instances d'agents, settings, locale) → restent en `localStorage` pour la reprise de session.

1. **Abstraction de stockage** dans `utils/guestDataUtils.ts` : ajouter `GUEST_SECRET_KEYS` + helpers `readGuestSecret(key)` / `writeGuestSecret(key, value)` / `removeGuestSecret(key)` / `wipeGuestSecrets()` qui utilisent `sessionStorage`, avec **migration one-shot** : si la clé existe encore en `localStorage`, la lire, l'écrire en `sessionStorage`, puis la supprimer de `localStorage`. `wipeGuestData()` (login/logout, défense en profondeur) doit nettoyer les clés secrètes dans **les deux** stockages ; `checkGuestDataExists()` doit chercher les secrets dans `sessionStorage` et le reste dans `localStorage`.
2. **Handler `pagehide` + `beforeunload`** posé dans `App.tsx` : appelle `wipeGuestSecrets()` (sessionStorage vidée à la fermeture de l'onglet ; le handler couvre les cas où le navigateur notifie la fermeture).
3. **Migrer tous les lecteurs/écrivains** : `services/llmConfigService.ts`, `services/arcLLMService.ts:120,132` (remplacer le `localStorage.getItem('arc_llm_api_key')` par `readGuestSecret(...)`), `services/persistenceService.ts` et `contexts/AuthContext.tsx` pour rester cohérents avec `checkGuestDataExists`/`wipeGuestData`. En mode **authentifié**, Arc-LLM ne doit lire aucune clé du stockage navigateur (vault côté proxy) — si un chemin existe encore, le signaler dans le rapport (cutover US-SEC-10), ne pas le casser ici.
4. **Avertissement UI** : si des données guest non secrètes existent en `localStorage` mais que les secrets sont absents de `sessionStorage` (ex. onglet rouvert dans un nouvel onglet), afficher un avertissement clair (« session fermée : rouvrir dans le même onglet / resaisir la clé »).
5. **Tests** : unitaires (jsdom) — helpers lisent/écrivent `sessionStorage`, migration depuis `localStorage` puis suppression, `wipeGuestSecrets()` sur événement `pagehide`, `checkGuestDataExists` cohérent ; tests existants de `llmConfigService`/`arcLLMService` mis à jour ; test d'intégration : aucune clé secrète présente en `localStorage` en mode guest.

## Règles strictes

- Ne PAS toucher à `backend/src/` ni aux contrats `backend/src/domain/llm/` (figés). CSP reste en Report-Only (US-SEC-07) — ne pas la durcir.
- Ne pas déplacer les données non secrètes du workflow hors de `localStorage` (reprise de session guest voulue).
- Ne jamais commiter de secret (hook `.vibe/hooks/anti-secret-scan.sh`). Prettier vert. Un commit. PR vers `main`.
- Ne désactiver aucune protection pour faire passer un test.

## Validation (à coller dans le rapport)

```bash
npx tsc --noEmit
npx jest tests/utils tests/services --runInBand     # dont guestDataUtils / llmConfigService / arcLLMService
npx jest --runInBand                                # suite front complète (0 régression)
npm run format:changed
npm run audit:workflow-architecture:strict
node scripts/ci/guard-sanitized-render.mjs --self-test
node scripts/ci/guard-no-provider-fetch.mjs --self-test
node scripts/ci/anti-secret-bundle.mjs --skip-dist
bash .vibe/hooks/anti-secret-scan.sh
```

## Livrables

1. Code + tests sur `feat/j8-sec-08`, PR vers `main`.
2. Backlog : `État d'avancement` **US-SEC-08** + **Handoff US-SEC-09** (pièges : sessionStorage scopé à l'onglet, migration legacy, double stockage à nettoyer au login). `insight/insight-06-frontend.md` et/ou `erreurs/` si pertinent.
