# Recommandations — lot R3 (correctif alertes sécurité PR #213, 2027-01-01)

Branche `vibe/sec-5bis-r3-2027-01-01` (base main `07e549a`).

- **Alerte High 1 « Reject snapshot nodes whose instances were deleted »** → `scopeWebFetchGuardrailInstanceIdsFromSnapshot` prend `existingInstanceIds` ; nœud snapshot web_fetch dont l'instance est absente de la base → `unresolvedWebFetchNodeIds` → 422 fail-closed. Appelant (`j10WorkflowDeployments.routes.ts`) passe les ids des instances chargées.
- **Alerte High 2 « Merge capabilities for nodes resolving to the same instance »** → union des capabilities par instance (Set), plus d'écrasement.
- Tests unitaires : duplicate nodes (union), instance supprimée (fail-closed), appelant legacy sans `existingInstanceIds` (rétrocompat).
- insight-63 §10. Revue @02 owner + verdict @09 avant merge.
