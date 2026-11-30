# PROMPT VIBE — US-SEC-07 : CSP Report-Only + 100 % des surfaces LLM sanitizées (DOMPurify) (J8-SEC)

> Nouvelle session Vibe sur A-IR-DD2. **US indépendante de US-SEC-06** (peut tourner en parallèle).
> Branche : `feat/j8-sec-07` depuis `main` (PR #51 US-SEC-05 mergée). Un commit. PR vers `main`.

Agents : `@02-securite` + `@07-designer-ux`.

## Contexte à lire

1. `AGENTS.md`
2. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — **US-SEC-07** + handoff US-SEC-07 déposé par US-SEC-05 (pièges : Monaco workers/wasm, durcissement hors Report-Only interdit dans cette US)
3. Surfaces de rendu LLM à auditer : `components/V2AgentNode.tsx`, `FullscreenChatModal.tsx`, `JsonResultViewer.tsx`, `JsonTreeViewer.tsx`, `JsonSchemaViewer.tsx`, `JsonTableViewer.tsx`, `com/ResultViewer.tsx`, `com/ResultExtractor.tsx`, `workflow/ToolCallBlock.tsx`, `components/panels/*` (image/vidéo/maps/websearch), `components/modals/BosMediaModal.tsx`

## Mission

1. **CSP en `Content-Security-Policy-Report-Only`** : header via helmet côté backend pour le front servi en prod + `<meta http-equiv="Content-Security-Policy-Report-Only">` dans `index.html` en dev ; endpoint de rapport documenté. Ne PAS durcir (pas de suppression du Report-Only dans cette US).
2. **`utils/sanitizeHtml.ts`** : wrapper DOMPurify partagé, config stricte (pas de `on*`, pas de `javascript:`, SVG sanitizé).
3. **Audit 100 %** : chaque surface ci-dessus qui rend du contenu LLM (Markdown/HTML/`dangerouslySetInnerHTML`) passe par le wrapper ; grep CI allowlist (`scripts/ci/guard-sanitized-render.mjs` ou extension de `guard-no-provider-fetch`) bloquant tout `dangerouslySetInnerHTML` hors liste.
4. Tests : payloads XSS classiques rejetés par le wrapper.

## Règles strictes

- Report-Only uniquement. Ajuster la CSP pour Monaco (`worker-src blob:`, `wasm-unsafe-eval`) selon le rapport, sans la rendre bloquante.
- Ne pas toucher à `backend/src/` hors config helmet CSP. Prettier vert. Un commit. Pas de secret.

## Validation (à coller dans le rapport)

```bash
npx tsc --noEmit
npx jest tests/utils --runInBand                    # sanitizeHtml + XSS
npm run build && node scripts/ci/anti-secret-bundle.mjs
npm run format:changed
npm run audit:workflow-architecture:strict
```

## Livrables

1. Code + tests sur `feat/j8-sec-07`, PR vers `main`.
2. Backlog : `État d'avancement` **US-SEC-07** + handoff US-SEC-08. Insight/erreurs si besoin.
