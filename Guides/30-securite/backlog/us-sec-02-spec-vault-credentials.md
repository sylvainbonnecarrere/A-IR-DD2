# US-SEC-02 — Spec : CredentialVaultService + API credentials write-only + 410 sur get-api-key

**US source :** `sec-zero-secret-browser-backlog.md` §6 `US-SEC-02`
**Agents :** `03-backend` (implémente), `02-securite` (revue), `@10-securite-audit` (revue read-only fin d'US)
**Branche :** `feat/j8-sec-02` — **partir de `main` APRÈS merge des PR #45 (US-SEC-00) et #46 (US-SEC-01)** ; si pas encore mergées, partir de `origin/feat/j8-sec-00-01` et merger `main`.
**Dépendances :** US-SEC-00 (contrats `backend/src/domain/llm/credentials.contract.ts`, `llmProxyErrors.ts` à respecter tels quels).

---

## 1. Fichiers à créer/modifier

```
backend/src/services/llm/credentialVault.service.ts     # SRP : seul à déchiffrer
backend/src/models/CredentialAccessAudit.model.ts        # audit des accès, JAMAIS la valeur
backend/src/routes/llm-credentials.routes.ts             # POST/DELETE /credentials, POST /test, GET /status
backend/src/routes/llm-proxy.routes.ts                   # get-api-key* -> 410 CREDENTIALS_ENDPOINT_REMOVED
backend/src/server.ts                                    # mount /api/llm/credentials
backend/src/services/llm/keyValidator.port.ts             # port DIP pour /test (défaut: format check)
backend/src/__tests__/credential-vault.service.test.ts
backend/src/__tests__/llm-credentials.routes.test.ts     # inclut les tests anti-leak
contexts/AuthContext.tsx                                 # fix minimal: /status au lieu de get-all-api-keys (voir §5)
```

## 2. CredentialVaultService (respecte le contrat US-SEC-00)

- `vaultCacheKey(userId, provider)` = `` `${userId}:${provider}` `` ; `VAULT_CACHE_TTL_MS = 60_000`.
- `getDecryptedApiKeyForRequest(userId, provider)` : cache hit valide → retourne ; sinon `LLMConfig.findOne({ userId, provider })` + `getDecryptedApiKey()` → mise en cache avec `expiresAt` → retourne. Jamais de log de la valeur.
- `invalidate(userId, provider)` appelé à chaque create/update/delete de credential.
- `recordAccess(userId, provider, meta?)` → append dans `credential_access_audit` (`CredentialAccessAuditEntrySchema` du contrat : userId, provider, at, tokensIn/Out?, **aucun champ de valeur de clé**).
- Scoping strict : test cross-user obligatoire (user A ne voit jamais la clé de B).

## 3. Routes (toutes `requireAuth` + `validateRequest` Zod + rateLimiter)

| Route | Body/params | Réponse | Règles |
|---|---|---|---|
| `POST /api/llm/credentials` | `CreateCredentialSchema` | `201 { provider, hasKey: true, maskedHint, updatedAt }` | chiffre AES-256-GCM (utils/encryption existant) avant stockage, upsert `LLMConfig`, purge cache, audit. **Jamais de `apiKey` dans la réponse.** |
| `DELETE /api/llm/credentials/:provider` | — | `204` | supprime + purge cache + audit. |
| `POST /api/llm/credentials/test` | `TestCredentialSchema` (`apiKey` optionnel) | `200 { valid, provider, maskedHint?, capabilities? }` | si `apiKey` fourni → teste cette clé ; sinon → clé stockée via vault. Passe par le port `KeyValidator` (§4). |
| `GET /api/llm/credentials/status` | — | `200 [{ provider, hasKey, maskedHint, isValid, capabilities, updatedAt }]` | `maskedHint` via `buildMaskedHint` (contrat US-SEC-00, 4 derniers chars max). |
| `POST /api/llm/get-api-key`, `POST /api/llm/get-all-api-keys` | — | **410** `{ code: 'CREDENTIALS_ENDPOINT_REMOVED', migration: 'USE /api/llm/credentials/status + /api/llm/completions' }` | payload exact du contrat `llmProxyErrors.ts`. |

## 4. Port KeyValidator (DIP)

```ts
export interface KeyValidatorPort {
  validate(provider: string, apiKey: string): Promise<{ valid: boolean; capabilities?: string[] }>;
}
// Implémentation par défaut US-SEC-02 : format check par provider (regex préfixes sk-/AIza/…), valid: true si format OK, capabilities: []
// Remplacée par l'adapter réel du provider en US-SEC-03 (registry).
```

## 5. Fix minimal front (obligatoire pour ne pas casser le login)

`contexts/AuthContext.tsx` `refreshRuntimeConfigState` appelle aujourd'hui `get-all-api-keys` (qui deviendra 410) → le remplacer par `GET /api/llm/credentials/status` et stocker uniquement `{ provider, hasKey, maskedHint, isValid, capabilities }` (plus de clé en mémoire front). **Ne pas toucher au flux de chat** (US-SEC-05). Test d'intégration auth existant à adapter explicitement.

## 6. Tests anti-leak (obligatoires)

- Scan de **toutes** les réponses des routes credentials + proxy sur des fixtures avec une fausse clé connue (`sk-test-…`) : aucune réponse ne doit la contenir (hors `POST /credentials` en entrée).
- 401 sans JWT ; scoping cache cross-user ; TTL expiré → re-dé chiffrement ; purge on update/delete ; audit écrit sans valeur ; 410 sur get-api-key.

## 7. Critères d'acceptation

- [ ] `tsc --noEmit` backend 0 erreur ; `npx jest src/__tests__/credential-vault.service.test.ts src/__tests__/llm-credentials.routes.test.ts` + suites auth vertes.
- [ ] Aucune réponse HTTP ne contient de clé (test anti-leak vert) ; 410 stable ; status masqué.
- [ ] `npm run audit:workflow-architecture:strict`, `npm run ci:node25:runtime`, `npm run audit:all` OK ; `npm run format:changed` vert (Prettier !) ; hook anti-secret OK.
- [ ] Revue `02-securite` + `@10-securite-audit` (rapport dans `insight/insight-10-securite-audit.md` si la revue est faite ici).
- [ ] Backlog : `État d'avancement` US-SEC-02 renseigné + `Handoff US-SEC-03` (branche `feat/j8-sec-03` part de celle-ci).
