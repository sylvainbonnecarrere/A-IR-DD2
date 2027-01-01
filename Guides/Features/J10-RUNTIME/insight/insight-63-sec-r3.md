# Insight-63 — LOT R3 (point 5-bis) : alertes revue sécurité sur PR #213 (H6(c) R2 mergée `909aa92`)

**Contexte :** alertes GitHub « Changes recommended » sur #213 — 2 High : (1) nœuds du snapshot dont l'instance a été supprimée de la base pouvaient activer sans garde-fou ; (2) nœuds dupliqués résolvant la même instance écrasaient les capabilities (dernier nœud gagne) → contournement du garde-fou web_fetch.

## §10 — Règles notées (réutilisables)

### 1. Un snapshot figé ne fige pas les instances : résoudre puis vérifier l'existence en base
- Le scope snapshot mappe `nodeId → instanceId` via les nœuds courants, mais l'instance peut avoir été **supprimée** après publication. Règle : tout nœud agent du snapshot déclarant `web_fetch` dont l'instance n'existe plus en base = **fail-closed** (422), jamais ignoré. Param `existingInstanceIds` passé par l'appelant ; sans lui, le fail-closed sur nœud supprimé du brouillon reste (rétrocompat).

### 2. Plusieurs nœuds → une même instance : fusionner (union), jamais écraser
- `snapshotCapabilitiesByInstanceId` faisait `set()` (dernier nœud gagne). Règle : agréger par `Set` — une seule déclaration `web_fetch` suffit à soumettre l'instance au garde-fou.

### 3. Toujours prouver le bypass par un test, pas par lecture
- Chaque alerte de contournement de garde-fou doit venir avec un test qui le reproduirait (ici : duplicate nodes + instance supprimée → 422 attendu).

### 4. Ne jamais exclure un nœud du scope d'un garde-fou sur la seule base de son isolement
- Preuve @03 : `graphRunOrchestrator.ts:240` — `edges.length === 0` → nœud prêt → exécuté. Hypothèse H6(c) initiale (C2 « câblé ») était un faux négatif de sécurité ; R2 a inversé en C1 seul. Toute exclusion de scope doit être prouvée par probe d'exécution, pas supposée.

### 5. Un check de sécurité « fail-closed » ne doit jamais être désactivable silencieusement par un param optionnel
- `existingInstanceIds?` optionnel = fail-open par défaut quand absent (critique @02 #218). Règle : rendre le param requis (TS) dès qu'un seul appelant existe ; réserver l'optionnel fail-safe aux cas où l'absence signifie réellement « valider tout » (insight-60).

### 6. Un 422 doit nommer l'action faisable
- Instance supprimée après publication : « configurer webSearchParams » est impossible → code dédié `WEB_FETCH_INSTANCE_UNRESOLVED` + message « republier une release depuis le graphe courant », rendu dédié côté front.
