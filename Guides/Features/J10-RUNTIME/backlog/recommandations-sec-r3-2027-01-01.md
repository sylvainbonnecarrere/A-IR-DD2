# Recommandations — lot R3 (correctif alertes sécurité PR #213, 2027-01-01)

Branche `vibe/sec-5bis-r3-2027-01-01` (base main `07e549a`). PR #218. Revue @02 #8293434911 (correctifs réels vérifiés + 3 critiques tracées ci-dessous).

## Contexte R2 → R3 (auto-correction @02)
- H6(c) R2 (#213) avait acté **C1 seul** après la preuve @03 que `graphRunOrchestrator.ts:240` exécute les nœuds isolés (`edges.length === 0` → ready) : l'hypothèse initiale C1+C2 « isolé = non exécutable » était fausse. **Règle tracée : ne jamais exclure un nœud du scope d'un garde-fou sur la seule base de son isolement.**
- Les 2 alertes Copilot sur #213 étaient fondées (bypass réel dans R2) : (1) instance supprimée de la base après publication = activation sans garde-fou ; (2) nœuds dupliqués sur la même instance écrasaient les capabilities (dernier nœud gagne).

## Correctifs R3
- **Alerte High 1** : `scopeWebFetchGuardrailInstanceIdsFromSnapshot` prend `existingInstanceIds` — nœud snapshot web_fetch dont l'instance n'existe plus → `unresolvedWebFetchNodeIds` → 422 fail-closed.
- **Alerte High 2** : union (Set) des capabilities par instance — plus d'écrasement.

## Critiques @02 tracées (PR #218, #8293434911)
1. **Forme/contexte** : cette reco trace désormais le revirement C1+C2 → C1 (ci-dessus).
2. **Pattern fail-open** : `existingInstanceIds?` optionnel désactivait silencieusement le check « instance supprimée » quand absent — contraire au fail-safe H6(c). **Fix R3+ : param rendu REQUIS** (TS compile-time) ; un seul appelant, qui le passe.
3. **UX 422** : le nœud non résolu hardcodait `missing: [allowed_domains, max_uses]` + « configurer webSearchParams » — impossible pour une instance supprimée. **Fix R3+ : code dédié `WEB_FETCH_INSTANCE_UNRESOLVED`** + message actionnable « republier une release depuis le graphe courant » ; rendu dédié dans `J10WebFetchGuardrailsError.tsx`.

## Vérifications
- 3 tests unitaires (union, instance supprimée fail-closed, param requis) ; tsc/eslint/prettier/doc-links OK ; CI head 37/1/0.
- Revue @02 owner + verdict @09 avant merge (« Go pour N »).
