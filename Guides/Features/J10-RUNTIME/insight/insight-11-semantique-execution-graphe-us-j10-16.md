# Insight US-J10-16 — Sémantique d'exécution du graphe (multi-nœuds)

Date : 2026-12-10. Branche : `feat/j10-16`. Périmètre : cœur du moteur J10 — ordre de
parcours, données entre nœuds, branches, échecs.

## Ce qui a été livré

- **Contrat domaine additif, optionnel sans défaut** (`workflowRelease.contract.ts`) :
  `condition` sur arête, `onFailure`/`maxRetries` sur nœud, `ReleaseNodeOutput` +
  `ArtifactRef` (chaînage typé), `detectGraphCycles`, `planGraphExecution`,
  `evaluateEdgeCondition`. Aucun défaut zod sur les nouveaux champs → le `contentHash`
  des releases existantes est inchangé (testé explicitement).
- **422 `GRAPH_CYCLE` à la publication** : détection de boucles dans
  `releaseSnapshotBuilder` (issue préfixée `GRAPH_CYCLE:`) + mapping dédié dans la route
  `POST /api/j10/workflows/:id/releases`. La création d'arête V2 (US-J10-15) rejetait
  déjà les boucles à l'écriture ; la publication est le dernier rempart (défense en
  profondeur, testé avec une boucle insérée hors route).
- **Orchestrateur pur** `services/j10/graphRunOrchestrator.ts` : I/O injectées
  (exécution de nœud, lecture/écriture d'output), sémantique testable isolément.
- **Worker J10** : run avec graphe (release ou brouillon V2) → orchestration multi-nœuds ;
  sans graphe → tranche verticale historique inchangée (rétrocompatibilité totale).

## Règles NOTÉES (leçons)

1. **En fan-out parallèle, le `seq` de trace et les appends d'events d'un même run
   doivent être partagés/sérialisés.** Deux nœuds exécutés en parallèle avec chacun leur
   compteur `seq` produisent une collision d'index unique `(runId, seq)` ; et deux appends
   d'events concurrents courent sur le même `seq` monotone. Correctif : compteur `seq` +
   clés d'idempotence partagés par run, chaîne de promesses par `runId` pour les appends
   d'events. Corollaire observé : un message d'erreur interne long contenant un ObjectId
   (ex. erreur de course `seq`) franchit le seuil d'entropie du scan « sensitive data » des
   payloads d'events — sérialiser évite de graver ce message dans un event.
2. **Retry = machine neuve, pas de restauration d'un checkpoint terminal.** Sur reprise,
   ne restaurer la machine d'un nœud que si son dernier checkpoint est NON terminal ;
   un checkpoint `error` est terminal → nouvelle machine pour la tentative suivante.
3. **La réponse finale d'un nœud = dernier message `assistant` du transcript** (l'état
   `done` ne porte pas le texte) — c'est cette valeur qui alimente `data.answer` et donc
   les prédicats des arêtes conditionnelles aval (`data.answer contains 'GO'`).
4. **Les arêtes sortantes d'un nœud d'entrée (trigger/event) sont toujours actives** :
   ces nœuds ne sont jamais exécutés, ils ancrent le parcours topologique.
5. **Champs de contrat J10 : toujours optionnel SANS défaut zod** pour préserver le
   `contentHash` des releases existantes (règle US-J10-14, réaffirmée ici avec un test
   de stabilité de hash).
6. **Un nœud en échec isole SON run, jamais la boucle worker** : `fail-fast` (défaut) →
   run `failed` + `errorClass` précis + job `failed` ; `continue` → run `completed` avec
   `step:failed` tracé ; `retry` borné (`maxRetries`, défaut 2) puis retombe en
   `fail-fast` si épuisé.

## Limites connues / suite

- Le fan-out est borné par `maxConcurrentRuns` **du déploiement** (défaut 1 = séquentiel
  déterministe) ; la concurrence inter-runs reste celle de US-J10-08/17.
- La reprise après crash d'un run multi-nœuds est par nœud (output persisté = terminal,
  hash vérifié) ; la reprise intra-nœud passe par le checkpoint de trace existant.
- US-J10-09 (UX) pourra poser `condition`/`onFailure` depuis le canvas ;
  `V2AgentNode` reste sans logique runtime.
