# Prompts Vibe — J9-LLM

Un prompt par US, prêt à copier-coller dans une session Vibe. Chaque prompt est autonome : contexte
(à lire), branche `feat/j9-llm-XX` depuis `main` à jour, un commit par US/wave, PR vers `main` (draft),
validations à rejouer, et **rapport obligatoire en fin d'US** : `État d'avancement` + bloc
`Handoff US-J9-XX` dans `backlog/j9-llm-backlog.md`, pistes dans `../insight/`, incidents dans
`../erreurs/`. Règle reprise de J8-SEC : avant chaque merge, les nouveaux `insight/*.md` sont évalués
et consignés au §10 du backlog. Chaque US livrant une fonctionnalité visible doit déclarer ses
**scénarios de recette manuelle** (compte neuf / existant / guest, parcours nominaux + erreurs
attendues) dans son `État d'avancement` — leçon campagne QA 2026-12-03 : une dette qui
n'apparaît qu'en recette manuelle est une dette non détectée (voir `../erreurs/Erreur-QA.md`).

## Prompts prêts

- `us-j9-00.prompt.md` — quick wins bloquants avant J10 (sandbox, limites HTTP, lease mémoire) —
  branche `feat/j9-llm-00`. ✅ **mergé (PR #62)**.
- `us-j9-01.prompt.md` — contrat pivot `ModelDescriptor` — branche `feat/j9-llm-01`. ✅ **mergé (PR #61)**.
- `us-j9-02.prompt.md` — catalogue hybride + `GET /api/llm/models` + alias + gate miroir — branche
  `feat/j9-llm-02`. ✅ **mergé (PR #63)**.
- `us-j9-03.prompt.md` — contrat étendu (`contentParts`/thinking signé/`tool_result`, round-trip,
  test live nocturne) — branche `feat/j9-llm-03`. ✅ **mergé (PR #64)**.
- `us-j9-04.prompt.md` — `normalizeRequest` jamais silencieuse + validateur brouillon/release — branche
  `feat/j9-llm-04`. ✅ **mergé (PR #65)**.
- `us-j9-05.prompt.md` — vague 1 Anthropic/OpenAI + E2E prioritaire + web_fetch — branche `feat/j9-llm-05`. ✅ **mergé (PR #66)** — cœur J9 terminé.
- `us-j9-06.prompt.md` — vague 2 Gemini 3 + Grok 4 — branche `feat/j9-llm-06`. ✅ **mergé (PR #67)**.
- `us-j9-07.prompt.md` — vague 3 GLM/Mistral/DeepSeek/Qwen/Kimi/Perplexity + locaux — branche `feat/j9-llm-07`. ✅ **mergé (PR #68)**.
- `us-j9-08.prompt.md` — UI polymorphe `<LLMConfigForm />` (anti-god-component) — branche `feat/j9-llm-08`. ✅ **mergé (PR #69)**.
- `us-j9-09.prompt.md` — detach-on-edit prototype/instance (**reportable**) — branche `feat/j9-llm-09`.
- `us-j9-10.prompt.md` — migration écrans depuis le catalogue + dépréciation/alias — branche `feat/j9-llm-10`.

## Organisation du parallélisme

- **Cœur séquentiel strict** : 00 → 01 → 02 → 03 → 04 → 05 — **TERMINÉ ✅ (PR #62, #61, #63, #64, #65, #66)**.
- **Vagues adapters en parallèle** : US-J9-06 ∥ US-J9-07 — **TERMINÉ ✅ (PR #67, #68 mergées, main = `462e64e`)**.
- **Suite** : US-J9-08 **seul** — **TERMINÉ ✅ (PR #69 mergée)** ; **maintenant** : US-J9-09 ∥ US-J9-10
  (mêmes écrans, branches `feat/j9-llm-09` / `feat/j9-llm-10` depuis `main` à jour = `a5ed1ed`).
- **Règle de conflit** : si deux US parallèles touchent le même fichier (ex. `package.json`,
  `AGENTS.md`, docs centrales), le premier PR mergé gagne ; l'autre rebase sur `main` et résout en
  gardant les deux contenus. Jamais de force-push sur une branche de PR partagée.
- **Merge** : un merge commit par PR (`--no-ff`), message « Merge PR #N: … » ; la revue (CI + diff +
  insights §10) est faite avant chaque merge.
