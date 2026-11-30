# PROMPT VIBE — US-SEC-00 : contrats purs du proxy LLM (J8-SEC)

> Colle ce prompt dans une **nouvelle session Vibe** sur le projet A-IR-DD2.
> Branche de travail : `feat/j8-sec-00-01` (PR vers `main`). Un commit pour cette US.

Tu es l'orchestrateur de l'US-SEC-00. Délègue l'implémentation à `@09-architecte-applicatif` et fais relire les contrats/persistance par `@01-architecte-bdd` avant commit.

## Contexte à lire AVANT tout code

1. `AGENTS.md` (règles projet, stack, gates, invariants zero-secret)
2. `Guides/Features/SECURITE/README.md` (feature J8-SEC, archi cible, méthodologie)
3. `Guides/Features/SECURITE/backlog/sec-zero-secret-browser-backlog.md` — lire **US-SEC-00** (et §2 règles, §5 archi, §8 DoD)
4. `Guides/Features/SECURITE/backlog/us-sec-00-spec-contrats-llm-proxy.md` — **la spec à implémenter telle quelle** (schémas Zod fournis)

## Mission

Livrer les contrats purs du proxy LLM dans `backend/src/domain/llm/` exactement comme spécifié :
`unifiedChat.types.ts`, `unifiedStream.types.ts`, `llmProxyErrors.ts`, `credentials.contract.ts`, `llmProviderRegistry.types.ts` + tests de contrat dans `__tests__/`.

## Règles strictes

- **Aucun adapter provider, aucune route HTTP** dans cette US (ce sera US-SEC-02/03/04).
- **Aucun secret** dans les schémas : le champ `apiKey` est INTERDIT dans `UnifiedChatRequest`.
- Ne pas modifier `llm-proxy.routes.ts` (c'est US-SEC-02). Ne pas toucher au front (US-SEC-05+).
- Ne jamais désactiver une protection pour faire passer un test. Ne pas committer de secret (hook `.vibe/hooks/anti-secret-scan.sh` + `sensitive_patterns` actifs).
- Français dans les commentaires/commits ; commits conventionnels (`feat(llm-proxy): …`).

## Validation (à exécuter et à coller dans le rapport)

```bash
cd backend && npx tsc --noEmit          # 0 erreur
cd backend && npx jest src/domain/llm   # suites de contrat vertes
cd /workspace/github__sylvainbonnecarrere__A-IR-DD2 2>/dev/null || cd "$(git rev-parse --show-toplevel)"
npm run audit:workflow-architecture:strict
npm run ci:node25:runtime
```

## Livrables à la clôture de l'US

1. Code + tests commités sur `feat/j8-sec-00-01`, PR ouverte vers `main`.
2. Dans le backlog `sec-zero-secret-browser-backlog.md`, renseigner la section `État d'avancement` de **US-SEC-00** : résultat, preuves (commandes + sorties), validations, revue `@01-architecte-bdd`, puis le bloc **`Handoff US-SEC-01 (04-cicd-installation)`** : périmètre de l'US suivante (purge `vite.config.ts` define + gate CI anti-secret bundle), pièges connus, commandes exactes.
3. Optionnel : `Guides/Features/SECURITE/insight/insight-09-architecte-applicatif.md` si tu as des pistes.
4. Toute erreur rencontrée → `Guides/Features/SECURITE/erreurs/`.
