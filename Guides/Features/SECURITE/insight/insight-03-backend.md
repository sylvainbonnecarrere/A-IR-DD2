# Insight 03-backend — US-SEC-02 (vault + credentials write-only + 410)

Pistes d'amélioration déposées à la clôture de l'US-SEC-02 (branche `feat/j8-sec-02`).

1. **Le vault est le seul decrypt, mais `llm-configs.routes.ts` déchiffre encore** (GET liste, pour masquer la longueur de la clé avec des `•`). Piste US-SEC-05/10 : faire passer ces lectures par `credentialVaultService` (ou ne plus déchiffrer du tout — `hasApiKey` suffit) pour tenir le SRP à 100 %.
2. **Cache vault = `Map` process** : conforme à l'invariant "aucune Map ne porte l'état métier de prod" (la clé est un secret de session, TTL 60 s, purgé on update), mais en multi-instance le cache n'est pas partagé — acceptable (re-déchiffrement par instance), à documenter si scale-out.
3. **`listStatus` déchiffre chaque clé** (via le cache) pour calculer `maskedHint` + `isValid`. Alternative future : stocker un `maskedHint` dérivé au moment du `setCredential` pour éviter tout déchiffrement sur `/status` — à arbitrer (le hint ne révoque pas la clé, donc un hint stocké reste valide après rotation externe de la clé chez le provider).
4. **Normalisation provider** (`normalizeCredentialProvider`) : le registre US-SEC-03 utilisera des ids logiques (`anthropic`) tandis que `LLMConfig` stocke les noms affichés (`Anthropic`) — le pont est posé ici ; prévoir un mapping explicite registre ↔ persistance plutôt que de reposer sur la casse.
5. **410 sans `requireAuth`** : choisi pour la stabilité du code (vieux clients sans token valide voient aussi 410). Si un jour on veut auditer les appels legacy, ajouter un logging middleware devant ces routes (sans jamais lire le body).

---

# Insight 03-backend — US-SEC-03 (registre + proxy SSE + pilote Anthropic, branche `feat/j8-sec-03`)

1. **Abort client : utiliser `res.on('close')` + `!res.writableEnded`, jamais `req.on('close')`** sur Node ≥ 16 (`req` 'close' = fin du body, pas fermeture socket) — détaillé dans `erreurs/2026-11-30-us-sec-03-req-close-node.md`. Conséquence pour US-SEC-05 (client SSE front) : le bouton Stop doit fermer/abandonner le `ReadableStream` (`reader.cancel()` / `AbortController`) pour que le serveur coupe le flux amont (stop facturation).
2. **Contrat unifié sans canal `thinking`** : les `thinking_delta` Anthropic sont parsés mais non émis (union figée US-SEC-00). Le front US-SEC-05 perdra l'affichage « Extended Thinking » tant que le contrat n'évolue pas — arbitrer en J9-LLM (ajout d'un chunk `thinking` ou réutilisation de `delta` avec un flag) plutôt que de surcharger `delta` (corromprait le texte de réponse).
3. **Tools natifs Anthropic via `tools` nommés** : `web_search` / `web_fetch` en entrée du proxy → définitions natives (`computer_2025_01`) identiques au front. L'adapter front US-SEC-05 fera le pont `nativeToolsConfig { webFetch, webSearch }` → entrées `tools`.
4. **Images/documents non représentables dans `UnifiedChatMessage.content` (string)** : le mapping PDF/image du front `anthropicService.formatMessages` n'a pas d'équivalent dans le contrat figé — à arbitrer (champ `parts` multimodal) en US-SEC-05/J9 avant migration du chat vision.
5. **Registry ↔ persistance** : le registre utilise des ids logiques (`anthropic`) avec alias, le vault persiste les noms affichés (`Anthropic`) via `normalizeCredentialProvider` — le pont fonctionne (testé `Anthropic`/`claude`/`anthropic`), mais un mapping explicite registre ↔ `LLMConfig` serait plus robuste que la casse (même piste que l'insight US-SEC-02 #4).
6. **Rate-limit par user** : clé `user:<id>` JWT (repli `ipKeyGenerator(req.ip)`) — express-rate-limit v8 exige le helper `ipKeyGenerator` pour le repli IP (validation `keyGeneratorIpFallback`), sinon console error.
