# Insight 03-backend — US-SEC-02 (vault + credentials write-only + 410)

Pistes d'amélioration déposées à la clôture de l'US-SEC-02 (branche `feat/j8-sec-02`).

1. **Le vault est le seul decrypt, mais `llm-configs.routes.ts` déchiffre encore** (GET liste, pour masquer la longueur de la clé avec des `•`). Piste US-SEC-05/10 : faire passer ces lectures par `credentialVaultService` (ou ne plus déchiffrer du tout — `hasApiKey` suffit) pour tenir le SRP à 100 %.
2. **Cache vault = `Map` process** : conforme à l'invariant "aucune Map ne porte l'état métier de prod" (la clé est un secret de session, TTL 60 s, purgé on update), mais en multi-instance le cache n'est pas partagé — acceptable (re-déchiffrement par instance), à documenter si scale-out.
3. **`listStatus` déchiffre chaque clé** (via le cache) pour calculer `maskedHint` + `isValid`. Alternative future : stocker un `maskedHint` dérivé au moment du `setCredential` pour éviter tout déchiffrement sur `/status` — à arbitrer (le hint ne révoque pas la clé, donc un hint stocké reste valide après rotation externe de la clé chez le provider).
4. **Normalisation provider** (`normalizeCredentialProvider`) : le registre US-SEC-03 utilisera des ids logiques (`anthropic`) tandis que `LLMConfig` stocke les noms affichés (`Anthropic`) — le pont est posé ici ; prévoir un mapping explicite registre ↔ persistance plutôt que de reposer sur la casse.
5. **410 sans `requireAuth`** : choisi pour la stabilité du code (vieux clients sans token valide voient aussi 410). Si un jour on veut auditer les appels legacy, ajouter un logging middleware devant ces routes (sans jamais lire le body).
