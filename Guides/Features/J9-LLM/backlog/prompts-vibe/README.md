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

## Livraison — règles automatiques (obligatoires, leçon 2026-12-07 vague W3)

1. **Ouvrir la PR systématiquement** (`gh pr create`, draft accepté) dès le premier push de la
   branche — une branche sans PR = livraison invisible pour la revue (cas US-J9-16 : branche
   poussée, aucune PR ouverte, CI non attendue).
2. **Attendre la CI verte au head de la PR avant de déclarer l'US livrée** : après chaque push,
   sonder `gh pr checks <N> --repo sylvainbonnecarrere/A-IR-DD2` jusqu'à ce que tous les checks
   soient `pass`/`skipping` (ou corriger et re-push). Ne JAMAIS écrire « CI verte » sans l'avoir
   constatée au head courant.
3. **Laisser au moins un fichier `../insight/<n>-<slug>.md` en fin de livraison** (obligatoire si
   une piste/piège a été rencontré, encouragé sinon). Le responsable évalue chaque nouvel insight
   au §10 avant merge.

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
- `us-j9-11.prompt.md` — **plan de correction QA validé (§11)** : Paramètres LLM sans capabilities — branche `feat/j9-llm-11`. ⏳ vague W1 (parallèle avec 18/19).
- `us-j9-18.prompt.md` — 401 `/api/runs` : anti-spam post-échec refresh + poll suspendu — branche `feat/j9-llm-18`. ⏳ vague W1.
- `us-j9-19.prompt.md` — LLM locaux LAN : IP privées littérales + allowlist `VITE_LOCAL_ENDPOINT_ALLOWED_HOSTS` (option A validée) — branche `feat/j9-llm-19`. ⏳ vague W1.
- `us-j9-12…17, 20.prompt.md` — à écrire après merge de #70/#71 et de la vague W1 (US-J9-12 fondation descripteur↔LLMCapability, 13 prototype, 14 instance, 15 boutons canvas, 16 plafond hard, 17 backfill, 20 Bedrock/Ergo).
- `us-j9-12.prompt.md` — fondation descripteur↔LLMCapability (schéma rétrocompatible + mapping exhaustif + registre) — branche `feat/j9-llm-12`. ⏳ vague W2 (lancer seule d'abord).
- `us-j9-13.prompt.md` — prototype : catalogue dynamique + capabilities descripteur-driven (QA tests 2/4) — branche `feat/j9-llm-13`. ⏳ W2 (parallèle avec 14, après 12 et #71).
- `us-j9-14.prompt.md` — instance : héritage prototype + surcharge tracée + catalogue dynamique (QA test 3) — branche `feat/j9-llm-14`. ⏳ W2 (après 12 et #70/#71).
- `us-j9-15.prompt.md` — boutons canvas pilotés par les capabilities effectives + formulaires par modèle (QA test 3) — branche `feat/j9-llm-15`. ⏳ W3 (parallèle avec 16, après 12/13/14).
- `us-j9-16.prompt.md` — plafond tokens/coût par instance, enforcement hard côté proxy (QA test h) — branche `feat/j9-llm-16`. ⏳ W3 (parallèle avec 15).
- `us-j9-17.prompt.md` (backfill anciens agents) et `us-j9-20.prompt.md` (Bedrock/Ergo) — à écrire après W2/W3 mergées.
- `us-j9-17.prompt.md` — backfill non destructif des prototypes/instances existants vers capabilities descripteur-driven (script idempotent + test round-trip Mongo) — branche `feat/j9-llm-17`. ⏳ W4 (après W3 mergée).
- `us-j9-20.prompt.md` — provider Amazon Bedrock (modèle « Ergo ») : adapter SigV4 vault-only + registre + enums + forms descripteur — branche `feat/j9-llm-20`. ⏳ W5 (∥ US-J9-17, fichiers disjoints).
- `us-j9-21.prompt.md` — provider désactivé : verrouillage prototype/instance + 422 LLM_NOT_CONFIGURED + toast chat — branche `feat/j9-llm-21`. ✅ **livré (PR #99)**. vague W6 (∥ us-j9-23). **QA-testable : OUI**.
- `us-j9-23.prompt.md` — registre curaté Mistral (Voxtral) + xAI (Grok image/vidéo/X) — branche `feat/j9-llm-23`. ✅ **mergé (PR #98)** — QA-testable OUI.
- `us-j9-22.prompt.md` — modales prototype élargies + bouton relancer désactivé si non-failed — branche `feat/j9-llm-22`. ⏳ W7 (21 mergée ✅). **QA-testable : OUI**.
- `us-j9-24.prompt.md` — matrice E2E échantillon + gate parité mapping back/front (insight-20 §1) + fraîcheur verifiedAt (insight-22) — branche `feat/j9-llm-24`. ✅ **livré (PR draft #100)** — 3 commits (gate / fraîcheur / matrice). **QA-testable : partiel**.
