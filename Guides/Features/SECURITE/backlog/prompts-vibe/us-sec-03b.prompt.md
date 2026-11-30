# PROMPT VIBE — US-SEC-03b : canal `thinking` optionnel dans le contrat de stream (J8-SEC)

> Donne cette consigne **dans la session US-SEC-03 encore ouverte** (ou nouvelle session).
> Branche : `feat/j8-sec-03b` depuis `main` (PR #48 mergée, commit 24f7ce1). Un commit pour cette US.

Agent : `@03-backend`.

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-03b** (nouvelle US, insérée après US-SEC-03) + §10 (décisions : point 2a intégré ici, point 2b reporté J9-LLM)
3. `Guides/Features/SECURITE/insight/insight-03-backend.md` §2 (limite `thinking` constatée en US-SEC-03)
4. Code : `backend/src/domain/llm/unifiedStream.types.ts`, `backend/src/services/llm/adapters/anthropic.adapter.ts`

## Mission

1. Ajouter à `UnifiedStreamChunkSchema` une variante **optionnelle** : `z.object({ type: z.literal('thinking'), text: z.string() })`. Extension rétrocompatible de l'union discriminée — ne rien retirer ni renommer.
2. Dans `anthropic.adapter.ts`, émettre les `thinking_delta` (extended thinking) via ce chunk `thinking` (ils sont déjà parsés/accumulés mais non émis aujourd'hui).
3. Tests : contrat (parse `thinking` OK, secret toujours rejeté), golden fixture extended-thinking → chunks attendus incluant `thinking`.

## Règles strictes

- **Ne PAS** mettre le reasoning dans `delta` (corromprait le texte). Ne pas toucher aux autres variantes.
- **Hors scope :** `contentParts` multimodal (images/PDF) → J9-LLM, ne rien faire dessus.
- Contrat : aucune autre modification que cette variante. Aucun secret. Prettier (`npm run format:changed` vert). Un commit.
- Le front (US-SEC-05) ignorera ce chunk par défaut — ne pas toucher au front.

## Validation (à coller dans le rapport)

```bash
cd backend && ./node_modules/.bin/tsc --noEmit        # 0 erreur
cd backend && npx jest src/services/llm src/domain/llm --runInBand   # vertes (contrat + golden)
npm run format:changed
npm run audit:workflow-architecture:strict
node scripts/ci/anti-secret-bundle.mjs --skip-dist
```

## Livrables

1. Code + tests commités sur `feat/j8-sec-03b`, PR vers `main`.
2. Backlog : `État d'avancement` **US-SEC-03b** + handoff vers US-SEC-04 (`feat/j8-sec-04` depuis `main` après merge, prompt `us-sec-04.prompt.md`).
3. Insight/erreurs si besoin dans `Guides/Features/SECURITE/`.
