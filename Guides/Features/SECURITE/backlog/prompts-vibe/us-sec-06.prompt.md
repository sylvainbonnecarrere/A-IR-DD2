# PROMPT VIBE — US-SEC-06 : règle modèles locaux — direct navigateur, sans clé, URL loopback validée (J8-SEC)

> Nouvelle session Vibe sur A-IR-DD2. **US indépendante de US-SEC-07** (peut tourner en parallèle).
> Branche : `feat/j8-sec-06` depuis `main` (PR #51 US-SEC-05 mergée). Un commit. PR vers `main`.

Agents : `@02-securite` + `@06-frontend`.

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-06** + handoff US-SEC-06 déposé par US-SEC-05 (pièges connus)
3. `backend/src/services/urlValidator.ts` (pattern SSRF à réutiliser), `services/adapters/LocalLLMAdapter.ts`, `services/lmStudioService.ts`, `services/localLLMProfileService.ts`

## Mission

Formaliser l'exception **modèles locaux** (LMStudio/Ollama) : appels **directs depuis le navigateur, sans aucune clé**, URL validée strictement côté client.

1. `utils/localEndpointValidation.ts` (front) : schéma `http(s)` uniquement, hôte ∈ {`localhost`, `127.0.0.1`, `[::1]`} (pas de sous-domaine, pas de résolution DNS externe), port explicite. Tests positifs/négatifs : `http://evil.com` KO, `http://localhost.evil.com` KO, `http://[::1]:11434` OK, `file:///etc/passwd` KO, `http://127.0.0.1:1234` OK.
2. Marquage `isLocalEndpoint === true` sur les profils locaux (`localLLMProfileService.ts`, `LocalLLMProfileCard.tsx`) ; seuls ces profils peuvent passer en direct.
3. Garde-fou : aucun appel « local » ne transporte de credentials ; un provider **cloud** sans clé ne passe JAMAIS en direct (fuite de prompts) — le gate `scripts/ci/guard-no-provider-fetch.mjs` bloque toute dérive.
4. Doc : CORS Ollama (`OLLAMA_ORIGINS`) dans le README SECURITE.

## Règles strictes

- Ne pas toucher à `backend/src/` ni aux contrats `domain/llm/`. Ne pas toucher au chat cloud (proxy US-SEC-05 déjà en place).
- Locaux = pas de clé, jamais. Zero-secret inchangé pour le cloud.
- Prettier vert (`npm run format:changed`), un commit, pas de secret committé, jamais de protection désactivée pour un test.

## Validation (à coller dans le rapport)

```bash
npx tsc --noEmit
npx jest tests/utils tests/services --runInBand     # dont localEndpointValidation
npm run format:changed
npm run audit:workflow-architecture:strict
node scripts/ci/anti-secret-bundle.mjs --skip-dist
node scripts/ci/guard-no-provider-fetch.mjs --self-test
```

## Livrables

1. Code + tests sur `feat/j8-sec-06`, PR vers `main`.
2. Backlog : `État d'avancement` **US-SEC-06** + handoff suivant. Insight/erreurs dans `Guides/Features/SECURITE/` si besoin.
