# insight-23 — Provider désactivé : verrouillage cohérent prototype / instance / exécution (US-J9-21, 2026-12-07)

## §1 — Symptôme (grief QA vague 4, `erreurs/2026-12-07-j9-QA-wave.md` bloc 1)

Désactiver un LLM après création de prototypes/instances faisait afficher **un autre LLM par
défaut** dans les formulaires (substitution silencieuse incohérente), et un chat sur une
instance sans clé produisait une erreur générique au lieu d'un toast explicite.

## §2 — Leçons / règles appliquées

1. **Jamais de substitution de provider** : en édition, l'état initial du select provider
   part de `existingAgent.llmProvider` (et non du premier provider « utilisable »), et le
   provider verrouillé reste affiché via une option `disabled` — il n'est juste plus
   sélectionnable.
2. **Un seul critère de verrouillage partagé** : helper pur `utils/llm/providerAvailability.ts`
   (`isAgentProviderUnavailable`) = `enabled=false` ou (cloud && pas de clé vault). Sans config
   connue (ex. invité non hydraté) → on ne verrouille PAS : le comportement compte neuf / guest
   reste inchangé. Les providers locaux ne passent pas par le vault : seul `enabled` compte.
3. **Verrouillage backend au niveau du run, pas de l'UI seule** : `LLMOrchestrationProxy`
   vérifie, quand la requête porte un `agentInstanceId`, que le provider de l'instance est
   activé + avec clé vault (`llm_configs`), sinon `LlmProxyError(LLM_NOT_CONFIGURED)` →
   **422** (jamais 500, aucun appel amont). Hors instance, le 403 `PROVIDER_NOT_CONFIGURED`
   historique est inchangé. Fail-open + warn si la lecture de l'instance échoue (cohérent
   avec `loadBudget` US-J9-16).
4. **Réactivation = état dérivé, aucun flag persistant** : tout redevient actif dès que
   `enabled=true` + clé vault retrouvés — rien n'est stocké sur le prototype/l'instance.

## §3 — Où le développer / pièges

- Contrat `domain/llm/llmProxyErrors.ts` : l'ajout d'un code est rétrocompatible (enum Zod +
  records `LLM_PROXY_ERROR_HTTP_STATUS` / `LLM_PROXY_ERROR_RETRYABLE` à mettre à jour ensemble,
  le test de contrat liste les codes **exactement** — à bump 9→10).
- Le toast chat vit dans `useAgentChat.handleSendMessage` (partagé `V2AgentNode` +
  `FullscreenChatModal`) : le `return` anticipé pré-existant bloque déjà tout appel LLM ;
  on y ajoute juste le toast i18n.
- Piège : `SearchableSelect` n'affiche pas une valeur absente des options → toujours
  réinjecter la valeur courante comme option `disabled` quand le provider est verrouillé.
