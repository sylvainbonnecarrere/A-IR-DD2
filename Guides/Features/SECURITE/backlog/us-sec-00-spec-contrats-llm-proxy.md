# US-SEC-00 — Spec détaillée des contrats du proxy LLM (Zero-Secret Browser)

**US source :** `sec-zero-secret-browser-backlog.md` §6 `US-SEC-00`
**Agents :** `09-architecte-applicatif` (implémente) + `01-architecte-bdd` (revue contrats/persistance)
**Date :** 2026-11-27 · **Branche :** `feat/j8-sec-00-01` (PR vers `main`)
**Périmètre strict :** contrats purs uniquement (`backend/src/domain/llm/` + tests). **Aucun adapter provider, aucune route HTTP** dans cette US.

---

## 1. Emplacement et philosophie

Nouveaux fichiers dans `backend/src/domain/llm/` (domaine pur, Zod, zéro dépendance Express/Mongoose) :

```
backend/src/domain/llm/
├── unifiedChat.types.ts        # UnifiedChatRequest, UnifiedChatMessage, UnifiedTool, OutputConfig
├── unifiedStream.types.ts      # UnifiedStreamChunk (union discriminée) + wire SSE
├── llmProxyErrors.ts           # codes d'erreur stables + mapping HTTP
├── credentials.contract.ts     # contrats des endpoints /api/llm/credentials*
├── llmProviderRegistry.types.ts# contrat du registre + contrat ILLMProviderAdapter
└── __tests__/
    ├── unifiedChat.schema.test.ts
    ├── unifiedStream.schema.test.ts
    ├── llmProxyErrors.test.ts
    └── credentials.contract.test.ts
```

Règles : contrats = schémas Zod + types TS dérivés (`z.infer`). Aucune logique métier. Aucun secret dans les schémas (champ `apiKey` **interdit** dans `UnifiedChatRequest` — la clé n'y entre jamais).

## 2. `unifiedChat.types.ts` — requête unifiée

```ts
// Rôles normalisés (alignés sur types.ts ChatMessage existant côté front)
export const UnifiedRoleSchema = z.enum(['system', 'user', 'assistant', 'tool']);

export const UnifiedToolCallSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()), // déjà parsés
});

export const UnifiedChatMessageSchema = z.object({
  role: UnifiedRoleSchema,
  content: z.string().default(''),
  toolCalls: z.array(UnifiedToolCallSchema).optional(),      // role assistant
  toolCallId: z.string().optional(),                          // role tool
  name: z.string().optional(),                                // role tool (nom de la fonction)
});

export const UnifiedToolSchema = z.object({
  name: z.string().min(1),
  description: z.string().default(''),
  inputSchema: z.record(z.string(), z.unknown()),             // JSON Schema
});

export const UnifiedOutputConfigSchema = z.object({
  format: z.enum(['text', 'json', 'xml', 'yaml', 'markdown', 'html', 'code']).optional(),
  jsonSchema: z.record(z.string(), z.unknown()).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  stopSequences: z.array(z.string()).optional(),
}).partial().optional();

export const UnifiedChatRequestSchema = z.object({
  provider: z.string().min(1),                                // ex. 'anthropic' — résolu côté registry, pas de clé ici
  model: z.string().min(1),
  messages: z.array(UnifiedChatMessageSchema).min(1),
  tools: z.array(UnifiedToolSchema).optional(),
  systemPrompt: z.string().optional(),
  outputConfig: UnifiedOutputConfigSchema,
  stream: z.boolean().default(true),
  // métadonnées de routage/traçage (jamais de secret) :
  requestId: z.string().uuid().optional(),                   // idempotence côté proxy si rejoué
  runId: z.string().optional(),                               // pour rattacher les métriques usage à un run (Bos)
  workspaceId: z.string().optional(),
  agentInstanceId: z.string().optional(),
});
export type UnifiedChatRequest = z.infer<typeof UnifiedChatRequestSchema>;
```

**Note de non-régression :** le mapping depuis le `ChatMessage[]` existant du front (`types.ts:643+`) sera fait dans l'adapter front (US-SEC-05), pas ici.

## 3. `unifiedStream.types.ts` — chunks unifiés + wire SSE

Union discriminée (le `type` est le discriminant) :

```ts
export const UnifiedStreamChunkSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('tool_call_start'), id: z.string(), name: z.string() }),
  z.object({ type: z.literal('tool_call_delta'), id: z.string(), argumentsDelta: z.string() }),
  z.object({ type: z.literal('tool_call_end'), id: z.string(), arguments: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('usage'), provider: z.string(), model: z.string(),
             tokensIn: z.number().int().nonnegative(), tokensOut: z.number().int().nonnegative() }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string(), retryable: z.boolean().default(false) }),
  z.object({ type: z.literal('done'), finishReason: z.enum(['stop', 'tool_calls', 'length', 'error', 'aborted']) }),
]);
export type UnifiedStreamChunk = z.infer<typeof UnifiedStreamChunkSchema>;
```

**Wire SSE (contrat réseau)** — chaque chunk = un événement SSE nommé :

```
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache
X-Accel-Buffering: no

event: delta
data: {"type":"delta","text":"Hello"}

event: usage
data: {"type":"usage","provider":"anthropic","model":"claude-…","tokensIn":123,"tokensOut":45}

event: done
data: {"type":"done","finishReason":"stop"}
```

Règles : un chunk JSON par frame `data:` ; `event:` = `chunk.type` ; flux terminé par un chunk `done` (ou `error` puis fermeture) ; abort client → chunk `{"type":"done","finishReason":"aborted"}` envoyé si possible puis fermeture propre.

## 4. `llmProxyErrors.ts` — codes stables + mapping HTTP

| Code | HTTP | Quand | retryable |
|---|---|---|---|
| `INVALID_REQUEST` | 400 | Zod fail sur la requête | non |
| `UNAUTHENTICATED` / `FORBIDDEN` | 401 / 403 | JWT manquant/invalide, provider non possédé | non |
| `PROVIDER_NOT_CONFIGURED` | 403 | aucune clé pour ce provider (status hasKey=false) | non |
| `PROVIDER_KEY_INVALID` | 403 | `validateKey` ou upstream 401 | non |
| `RATE_LIMITED` | 429 (+`Retry-After`) | rate-limit par user dépassé | oui |
| `PROVIDER_UPSTREAM_ERROR` | 502 | erreur/timeout du fournisseur (5xx, réseau) | oui |
| `STREAM_ABORTED` | — (chunk `done/aborted`) | client a coupé (`req.on('close')`) | — |
| `CREDENTIALS_ENDPOINT_REMOVED` | 410 | appel à `/api/llm/get-api-key*` | non |

Forme d'erreur JSON stable : `{ "code": "…", "message": "…", "retryable": bool, "details?": … }` (détails jamais de secret).

## 5. `credentials.contract.ts` — endpoints credentials (write-only)

```ts
// POST /api/llm/credentials  (body) — la clé n'est JAMAIS renvoyée
export const CreateCredentialSchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(8).max(512),   // reçue sur TLS, chiffrée AES-256-GCM avant stockage
  label: z.string().max(120).optional(),
});
// → 201 { provider, hasKey: true, maskedHint: "sk-…4f2a", updatedAt }

// DELETE /api/llm/credentials/:provider → 204 (purge aussi le cache vault)

// POST /api/llm/credentials/test  (body) — teste une clé (sauvée ou non)
export const TestCredentialSchema = z.object({
  provider: z.string().min(1),
  apiKey: z.string().min(8).max(512).optional(), // si absent → teste la clé déjà stockée
});
// → 200 { valid: boolean, provider, maskedHint?, capabilities?: string[] }

// GET /api/llm/credentials/status → 200 array
// [{ provider, hasKey, maskedHint, isValid, capabilities, updatedAt }]
```

Règles : `maskedHint` = 4 derniers caractères max, préfixe du provider (`sk-…`, `AIza…`), jamais plus. Aucune route ne renvoie `apiKey`. Audit : chaque lecture/déchiffrement (vault) loggue `{ userId, provider, at, tokens? }` dans `credential_access_audit`, **jamais la valeur**.

## 6. `llmProviderRegistry.types.ts` — contrat registre + adapter (DIP/OCP)

```ts
export interface ILLMProviderAdapter {
  readonly provider: string;                 // 'anthropic', 'openai', …
  readonly capabilities: string[];           // ex. ['chat','stream','tools','vision','web_search']
  // La clé n'est passée que ici, pour la durée de l'appel. Jamais stockée dans l'adapter.
  streamChat(req: UnifiedChatRequest, apiKey: string, signal: AbortSignal):
    AsyncIterable<UnifiedStreamChunk>;
  validateKey(apiKey: string): Promise<{ valid: boolean; capabilities?: string[] }>;
}

export interface LLMProviderRegistry {
  get(provider: string): ILLMProviderAdapter | undefined;   // OCP : ajouter un provider = nouvelle classe, zéro modif du proxy
}
```

## 7. Règles du CredentialVaultService (contrat, implémentation en US-SEC-02)

- Seul service habilité à appeler `LLMConfig.getDecryptedApiKey()`.
- Cache mémoire `Map<`${userId}:${provider}`, { apiKey, expiresAt }>`, TTL 60 000 ms ; purge à chaque update/delete de credential ; scoping par `userId` **obligatoire** (test de cross-user).
- Jamais de `console.log`/erreur contenant la valeur ; audit des accès sans valeur.

## 8. Table de mapping providers (pour US-SEC-03/04, lift & shift des constantes front)

| provider | baseURL (depuis `services/*Service.ts`) | famille |
|---|---|---|
| anthropic | `https://api.anthropic.com/v1` (`ANTHROPIC_API_URL`) | dédié (tools natifs web_search/web_fetch) |
| openai | `https://api.openai.com/v1` | SDK officiel `openai` (pilote) |
| gemini | SDK `@google/genai` (clé en header/env serveur) | dédié |
| mistral | `https://api.mistral.ai/v1` | OpenAI-compatible |
| grok | `https://api.x.ai/v1` (`GROK_API_URL`) | OpenAI-compatible |
| qwen | endpoint **natif** DashScope `https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation` (code front retenu — divergence spec corrigée 2026-11-30, insight-03 US-SEC-04 §2 ; quirks natifs : `X-DashScope-SSE`, enveloppe `input`/`parameters`, `data:` sans espace, pas de `[DONE]`) | OpenAI-compatible (quirks) |
| perplexity | `https://api.perplexity.ai` (`PERPLEXITY_API_URL`) | OpenAI-compatible (`jsonMode: 'system_prompt'`) |
| kimi | `https://kimi-k2.ai/api/v1` (code front retenu — divergence spec corrigée 2026-11-30, insight-03 US-SEC-04 §2) | OpenAI-compatible |
| deepseek | `https://api.deepseek.com` (`DEEPSEEK_API_URL`) | OpenAI-compatible |

## 9. Critères d'acceptation (rappel backlog US-SEC-00)

- [ ] Schémas Zod ci-dessus livrés dans `backend/src/domain/llm/`, `tsc --noEmit` backend = 0 erreur.
- [ ] Tests de contrat verts (parse OK/KO pour chaque schéma, mapping d'erreurs, wire SSE exemple).
- [ ] Revue `01-architecte-bdd` OK (cohérence avec `backend/docker/init-collections.js` si collection d'audit ajoutée — sinon aucune).
- [ ] README SECURITE §2 à jour si divergence ; **rapport + handoff** rédigés dans le backlog (`État d'avancement` de US-SEC-00 + `Handoff US-SEC-01`).
- [ ] Aucun secret committé (hook anti-secret + `sensitive_patterns` actifs).
- [ ] Hors scope respecté : aucun adapter provider, aucune route HTTP dans cette US.
