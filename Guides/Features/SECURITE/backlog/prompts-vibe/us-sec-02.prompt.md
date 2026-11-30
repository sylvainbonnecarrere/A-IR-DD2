# PROMPT VIBE — US-SEC-02 : CredentialVaultService + API credentials write-only + 410 get-api-key (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2.
> **Prérequis :** PR #45 (US-SEC-00) et #46 (US-SEC-01) mergées sur `main` — sinon partir de `origin/feat/j8-sec-00-01`.
> Branche de travail : `feat/j8-sec-02` (PR vers `main`). Un commit pour cette US.

Tu es l'orchestrateur de l'US-SEC-02. Délègue l'implémentation à `@03-backend`, revue à `@02-securite`, revue read-only finale par le subagent `@10-securite-audit`.

## Contexte à lire AVANT tout code

1. `AGENTS.md`
2. `Guides/Features/SECURITE/README.md`
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-02** (§2 règles, §8 DoD)
4. `Guides/Features/SECURITE/backlog/us-sec-00-spec-contrats-llm-proxy.md` — contrats à respecter tels quels
5. `Guides/Features/SECURITE/backlog/us-sec-02-spec-vault-credentials.md` — **la spec de cette US**

## Mission (résumé)

Livrer le vault + les routes credentials + le 410 : `CredentialVaultService` (cache scopé `userId:provider` TTL 60 s, purge on update, audit sans valeur), `POST/DELETE /api/llm/credentials`, `POST /api/llm/credentials/test` (port `KeyValidator`, défaut = format check), `GET /api/llm/credentials/status` (maskedHint), `get-api-key*` → **410 CREDENTIALS_ENDPOINT_REMOVED**, mount dans `server.ts`, fix minimal `AuthContext.refreshRuntimeConfigState` → `/status` (PAS de clé en mémoire front), tests anti-leak.

## Règles strictes

- Le contrat US-SEC-00 est figé : ne pas le modifier (si besoin, ouvrir une issue dans le backlog, pas de modif sauvage).
- Aucune réponse HTTP ne doit contenir de clé (test anti-leak obligatoire).
- Ne pas toucher au flux de chat front (US-SEC-05) ni aux adapters provider (US-SEC-03).
- Jamais de secret committé (hook anti-secret + sensitive_patterns). Jamais de log de valeur de clé.
- **Prettier obligatoire** : `npm run format:changed` doit être vert (le Hygiene Gate bloque sinon — voir erreur déposée dans `erreurs/` pour US-SEC-01).
- Un commit pour l'US, branche `feat/j8-sec-02`, PR vers `main`.

## Validation (à exécuter et coller dans le rapport)

```bash
cd backend && npx tsc --noEmit                       # 0 erreur
cd backend && npx jest src/__tests__/credential-vault.service.test.ts src/__tests__/llm-credentials.routes.test.ts src/__tests__/auth-workflows.routes.test.ts   # vertes
npx tsc --noEmit                                    # front 0 erreur (fix AuthContext)
npm run format:changed                              # vert (Prettier)
npm run audit:workflow-architecture:strict
npm run ci:node25:runtime
npm run audit:all
node scripts/ci/anti-secret-bundle.mjs --skip-dist  # contrôles config/front
```

## Livrables à la clôture

1. Code + tests commités, PR ouverte.
2. Backlog : `État d'avancement` **US-SEC-02** (preuves, validations, revues) + bloc **`Handoff US-SEC-03 (03-backend)`** : branche `feat/j8-sec-03` part de `feat/j8-sec-02`, périmètre (registry + proxy SSE + adapter Anthropic pilote), pièges, commandes.
3. Optionnel : `Guides/Features/SECURITE/insight/insight-03-backend.md`.
4. Toute erreur → `Guides/Features/SECURITE/erreurs/`.
