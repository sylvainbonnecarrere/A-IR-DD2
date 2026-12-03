# Incident 2026-12-03 — Campagne QA : la clé LLM enregistrée était effacée (vault vidé) + provider « non activé »

Détecté par la campagne de tests manuels QA (2 jeux : nouveau compte / compte existant
`testATtest.fr` + guest ajouté). Symptômes : enregistrement LLM « ne fonctionne pas », LLMs
renseignés dans les paramètres affichés non activés, `validate-provider` → `valid:false`.

## Cause racine (reproduite localement, backend réel + Mongo + vrai flux front)

Flux front J8 (write-only) : `POST /api/llm/credentials` (vault) PUIS `POST /api/llm-configs`
**sans** `apiKey`. Côté backend, l'upsert faisait :

```ts
if (!isMaskedKey) { config.setApiKey(apiKey || ''); }
```

`apiKey` étant `undefined`, `setApiKey('')` **effaçait `apiKeyEncrypted`** → la credential
vault disparaissait. Conséquences en chaîne :

- `GET /api/llm/credentials/status` → `hasKey:false` après le save (la clé venait d'être effacée)
- `GET /api/llm-configs` → `hasApiKey:false` → le provider apparaît non configuré dans les paramètres
- `POST /api/llm/validate-provider` → `valid:false` → provider « non activé »
- `POST /api/llm/validate-provider` avec l'id minuscule (`anthropic`, ce que le front envoie)
  → recherche case-sensitive sur `'Anthropic'` → « Provider non configuré »

Reproduction : backend local (Mongo memory) + sonde API + test jest front appelant les vrais
services (`upsertLLMConfig`) — avant fix : `STATUS AFTER SAVE hasKey:false` ; après fix : `hasKey:true`.

## Correctifs (branche `fix/qa-2026-12-03-credential-wipe`)

1. `backend/src/routes/llm-configs.routes.ts` — update : `setApiKey`/`setLocalEndpoint` appelés
   **uniquement si le champ est présent** (`!== undefined`) et non masqué. Champ absent = on ne
   touche pas à la credential (la suppression passe par `DELETE /api/llm/credentials/:provider`).
2. `backend/src/routes/llm-proxy.routes.ts` — `validate-provider` normalise le provider via
   `normalizeCredentialProvider` (id minuscule ou nom d'affichage) et lit `hasApiKey()` (vault).
3. Parité 10e provider GLM (US-J9-07) : `'GLM'` ajouté à l'enum Zod `upsertConfigSchema`, à
   l'enum Mongoose `LLMConfig.provider`, à l'enum front `LLMProvider`, à `INITIAL_RUNTIME_LLM_CONFIGS`,
   `defaultCapabilities`/`fallbackMap` (`data/agentTemplates.ts`) et `LLM_MODELS_DETAILED`
   (`glm-4.6`, `glm-4-plus`). Mapping capacités serveur `reasoning`/`prompt_caching` ajouté.

## Tests de régression (verts en local contre Mongo réel)

- `llm-configs-no-decrypt.test.ts` : « update SANS apiKey conserve la credential vault »
  (vérifie `apiKeyEncrypted` inchangé + `getDecryptedApiKey()` == canary) + « GLM accepté ».
- `llm-proxy.validate-provider.test.ts` (nouveau) : credential vault + upsert sans apiKey →
  `valid:true` pour `'anthropic'` ET `'Anthropic'` ; provider sans credential → `valid:false`.

## Non résolu ici (besoin des logs QA navigateur)

Erreur JS affichée dès le chargement de la page (tous comptes, y compris guest) : non
reproduite en jsdom (boot `loadAuthenticatedRuntimeBootstrap` OK, 0 erreur) ni au niveau API.
Pistes : déploiement (CORS prod si `FRONTEND_URL` non réglé → tous les appels API bloqués en
console), ou erreur de chunk. **Demander à la QA les 2-3 premières lignes exactes de la console.**

## Note sur « anciens modèles proposés » dans la modale agent

Non régression : la liste déroulante utilise encore le catalogue statique `llmModels.ts` —
c'est précisément le périmètre de **US-J9-10** (migration écrans depuis le catalogue hybride),
pas encore mergée (volontairement, cf. décision de gel).
