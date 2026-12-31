# Prompt Vibe — Point 5 @09 : chantier sécurité L1–L4 + H6 (avant COM persistant / MCP)

> **PRÊT — à lancer depuis la main courante** (au 2026-12-31 : `6b68508`, post-#203 ; chantier TIM soldé → point 5 débloqué). Voir le script de lancement : `launch-point5-securite-l1-l4-h6.md`. Branche par lot : `vibe/sec-l1-<suffix>`, `vibe/sec-h6-<suffix>`, `vibe/sec-l3-<suffix>`, `vibe/sec-l2-<suffix>` (worktree séparé par lot).
> **Agents :** @02-sécurité (**owner**), @03-backend, @06-frontend, @10-securite-audit (revue), @04-cicd-installation (L4 ops), @09 (verdict/merge).
> **Source :** §4.3 du rapport `Guides/Features/J10-RUNTIME/backlog/j10-backlog-cloture-gains-faisabilite-partie1.md` (validé propriétaire 29/12) + TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` ligne « condition non négociable §4.3 ».

## 0. Contexte et règle non négociable

**Aucune US « persistance backend COM » ni MCP tant que L1–L4 ne sont pas soldés et revus** (audit §4.3, arbitrage propriétaire 29/12 : la sécurité passe avant les nouveautés COM/MCP ; mener la réflexion §4.3 + §4.4 + §4.9 en chantier commun « sécurité + registre d'outils/MCP »). La dette Prettier est soldée (#197) — le gate `format:changed` ne bloque plus.

Lots (un lot = **une PR**, CI verte au head avant merge, revue @02 + verdict @09) :

| Lot | Contenu (état constaté dans le code) | Fichiers repérés |
|---|---|---|
| **L1** | 3a : `POST /api/llm-configs` accepte encore `apiKey` → refuser (chemin canonique = vault credentials : `POST /api/llm/credentials`, legacy `get-api-key*` déjà 410). 3b : routes locales `optionalAuth` (IP privées littérales) → exiger l'auth ; variable `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` **obligatoire** en mode `dedicated` | `backend/src/routes/llm-configs.routes.ts`, `local-llm.routes.ts`, `lmstudio.routes.ts` |
| **L2** | 3c : JWT en `localStorage` (`auth_data_v1`) → **cookie HttpOnly** (point dur : impacte tout le front auth, les guests `sessionStorage`, les tests E2E) | `contexts/AuthContext.tsx`, `utils/authSessionStorage.ts`, `services/arcLLMService.ts` + tous les `localStorage.auth_data_v1` |
| **L3** | 3d : CSP `Report-Only` → **bloquante** (audit Monaco : `wasm-unsafe-eval` OK, **jamais** `'unsafe-eval'` ; si Monaco AMD bloque, fix = bundle ESM) | `backend/src/server.ts:123-142` (helmet CSP), `vite.config.ts`, `index.html` (hashes — ne jamais reformatter, .prettierignore) |
| **L4** | 3e : pare-feu egress **staging** — purement ops, 2 commandes séparées : `sudo backend/docker/gateway-egress-setup.sh` puis `--check`, restart gateway, rejouer QA L3 runbook §7 | `backend/docker/gateway-egress-setup.sh`, runbook (Guides/50-operations/) |
| **H6** | web_fetch « nouvelles installations » : (a) ne pas attribuer par défaut la capability 'Web Fetch Tool' sans `webSearchParams`, (b) rendre le 422 `WEB_FETCH_GUARDRAILS_MISSING` **actionnable dans l'UI** (explication + lien vers les paramètres de recherche web de l'agent), (c) scoper le garde-fou aux agents utilisant **réellement** web_fetch dans le graphe — **revue @02-sécurité obligatoire avant (c)** | `backend/src/validators/workflow-validator.ts` (`validateWebFetchGuardrails`), routes releases/deployments, UI publication |

## 1. Ordre proposé

1. **L1** (court, indépendant) → 2. **H6 (a)+(b)** (UI/backend, (c) après revue @02) → 3. **L3** → 4. **L2** (le plus gros, migration douce avec re-login, fallback guest) → 5. **L4** en parallèle (ops, poste staging, hors PR code).

## 2. Contraintes communes

- PR ready-for-review dès le 1er push ; **CI verte au head** (`gh pr checks`) avant merge ; merge uniquement sur autorisation @09 ; jamais de push direct sur main.
- **Zero-secret absolu** (`AGENTS.md` §4) : aucun secret côté navigateur (L2 renforce), CSP jamais affaiblie (`'unsafe-eval'` interdit), caviardage serveur uniquement.
- Contrats additifs uniquement, champs optionnels **sans défaut zod** (hash stable) ; `returnDocument:'after'` jamais `'new:'` ; locks non touchés (ou regen **npm 10 uniquement** + dual gate ×4 si inévitable).
- Revue **@02-sécurité** sur chaque lot L1–L4/H6 (owner) + revue @10-securite-audit en fin de chantier ; tout écart = signalé, arbitrage @09.
- DoD §8 : QA manuelle avec codes HTTP attendus (ex. `POST /api/llm-configs` avec `apiKey` → 422/400 attendu documenté) ; erreurs console bloquantes.
- Tests : unitaires + intégration backend (Mongo) + composants front + E2E impactés (auth E2E : `initAuth` via localStorage → à migrer vers cookie dans les specs si L2) ; non-régression gates CI existantes.
- `index.html` : ne JAMAIS modifier (hash CSP inline) — si un hash script change, commit dédié + rebuild dist.

## 3. Hors scope

COM backend persistant / MCP (bloqués par cette condition même), J11-MEDIAS, captures P4 (pause), lots 3b/3c doc, dette infra (majors, image docker), Gate 3 ops prod (L4 staging d'abord).

## 4. Fin de livraison — OBLIGATOIRE par lot

1. Recommandations `Guides/Features/J10-RUNTIME/backlog/recommandations-sec-l<n>-<date>.md`.
2. ≥1 insight `Guides/Features/J10-RUNTIME/insight/insight-<n>-sec-l<n>.md` + ligne §10 du backlog.
3. Prompt de handoff lot suivant `backlog/prompts-vibe/…` + ligne `prompts-vibe/README.md`.
4. TODO `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md` : cocher le lot soldé avec n° de PR.
5. En fin de chantier (L1–L4 + H6 soldés) : revue groupée @02/@03/@10 + synthèse pour débloquer le chantier COM/MCP (§4.3/§4.4/§4.9).
