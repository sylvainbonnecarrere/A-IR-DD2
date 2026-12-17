# Prompt Vibe — US-EZIM-G1-01 : terminer et prouver la persistance V2 des edges (Gate 1)

> **ACTIONABLE MAINTENANT — reprise de la PR existante, pas une nouvelle US.**
> PR draft : https://github.com/sylvainbonnecarrere/A-IR-DD2/pull/136
> Branche suivie : `vibe/ezim-g1-01-edges-store-ad41df`. Head analysé lors de la préparation : `89cd8c7` ;
> **re-vérifier le head, le diff et les checks au lancement**, sans supposer que ces constats sont encore actuels.
> Agents : **`@18-canvas-supervision-ui`** (lead) + **`@06-frontend`** + **`@15-architecte-bdd-j10`** +
> **`@03-backend`** + **`@08-testeur-e2e`** + **`@05-testeur-domaine`**. Arbitrage : `@09` ; revue sécurité : `@10`.
> **Spec = contrat** : `Guides/Features/J10-RUNTIME/US-AGENTS/US-EZIM-G1-01-unifier-graphe-canvas-persistance-v2.md`
> (lire les 13 sections). Décision : `backlog/j10-backlog-consolidation.md` §EZIM-G1-01.

## 0. Reprendre la PR en place et établir le constat réel

1. Dans `sylvainbonnecarrere/A-IR-DD2`, exécuter :
   ```bash
   gh pr checkout 136 --repo sylvainbonnecarrere/A-IR-DD2
   git status --short
   gh pr view 136 --repo sylvainbonnecarrere/A-IR-DD2 --json headRefOid,headRefName,isDraft,state,body
   gh pr checks 136 --repo sylvainbonnecarrere/A-IR-DD2
   ```
2. **Ne créer ni nouvelle branche ni nouvelle PR**, ne pas supprimer la branche et ne pas écraser le travail existant.
   Intégrer `origin/main` seulement si nécessaire, en résolvant les conflits sans perdre l’intention des deux côtés.
3. Lire la spec, le backlog, `US-AGENTS/README.md`, la description et le diff complet de #136, puis le code au head réel.
   Les numéros de lignes et la base `main 4e351e7` de la spec sont des indices historiques, **pas des contrats figés**.
4. Constats à confirmer au lancement : l’agrégat check `CodeQL` est rouge malgré le job d’analyse vert ; le body déclare
   `tests/fonctionnels/EZIM.G1.edges.e2e.spec.ts` non écrite ; la PR ne contient ni ADR ni insight. Ne pas déclarer
   l’US terminée sur la seule base des tests unitaires et du job backend Mongo vert.

## 1. Corriger la cause CodeQL, sans suppression ni masquage

L’alerte high NoSQL analysée porte sur le `WorkflowEdge.findOne(...)` de `createEdge` dans
`backend/src/controllers/workflow.controller.ts` (à `89cd8c7`, ligne 898), avec `workflowId`, `user.id` et
`body.clientEdgeId` dans le filtre. Le commentaire `codeql[js/sql-injection]` placé juste au-dessus est inadapté :
**le supprimer**, ne pas ajouter une autre suppression et ne pas désactiver la règle.

- Valider les identifiants avec les schémas/contrôles ObjectId existants, puis convertir explicitement les valeurs en
  `mongoose.Types.ObjectId` avant la requête. Conserver la validation Zod stricte de `clientEdgeId`.
- Appliquer `mongoose.sanitizeFilter(...)` au filtre complet, y compris au lookup d’idempotence, selon le pattern déjà
  utilisé ailleurs dans le dépôt. Ne pas assainir seulement une partie du filtre.
- Conserver le comportement métier : même `clientEdgeId` pour le même workflow/propriétaire → 409
  `EDGE_ALREADY_EXISTS` avec l’edge existante ; aucun doublon ; aucune lecture ou écriture des champs legacy
  `Workflow.nodes/edges`.
- Ajouter des tests adverses qui prouvent le rejet des objets et opérateurs (`$ne`, objets imbriqués), des UUID
  invalides et des ObjectId invalides, sans requête injectée ni 500. Couvrir aussi 403/404, doublon séquentiel et
  création concurrente de la même clé.
- Exiger au head final le passage de **tous** les checks CodeQL, y compris l’agrégat `CodeQL`, et consigner les identifiants
  de jobs dans l’insight. Une annotation ou un commentaire ne compte pas comme correction.

## 2. Finir le contrat fonctionnel sans réécrire ce qui est déjà correct

Conserver la source unique `useDesignStore`, la projection contrôlée de React Flow et la persistance V2 existante.
Vérifier et tester les contrats suivants, en arbitrant toute divergence entre spec et implémentation par un ADR `@09` :

- création : `POST /api/workflows/:id/v2/edges` → 201 `{ edge, draftRevision }` ;
- idempotence : `clientEdgeId` optionnel, UUID client, sans défaut Zod ajoutant un champ aux anciens documents ;
  doublon → 409 `EDGE_ALREADY_EXISTS` + edge existante ;
- suppression : `DELETE /api/workflows/:id/v2/edges/:edgeId`, puis absence persistée après reload ;
- hydration : `GET /v2/graph` peuple le store et le canvas avec le même graphe après reload/changement de workflow ;
- concurrence : `expectedRevision` sur `PUT /draft` → 409 `REVISION_CONFLICT`, bannière et action « Recharger »,
  jamais d’écrasement silencieux ;
- publication : la release contient exactement les nodes/edges V2 persistés et son `contentHash` correspond au graphe
  relu ; une validation de graphe en échec ne crée aucune release ;
- guest : stockage local inchangé et aucun appel serveur J10/V2 ; authentifié : jamais d’edge marquée `saved` avant
  acquittement ; backend down/401 : état `dirty`/`error`/`offline` conservé puis resync, sans faux succès.

Toute évolution de contrat reste **additive, optionnelle et sans défaut**, avec test explicite de stabilité du hash des
releases existantes. Les filtres Mongo nouveaux ou modifiés doivent être validés/convertis et assainis.

## 3. Écrire et exécuter le vrai E2E navigateur manquant

Créer `tests/fonctionnels/EZIM.G1.edges.e2e.spec.ts` avec `playwright.j10e2e.config.ts`. Le test doit piloter un
navigateur réel et utiliser des données fraîches et isolées. **Aucune écriture Mongo directe dans le scénario.**
Tant que l’UI de publication G1-02 n’existe pas, l’API est autorisée uniquement pour le setup, la publication et les
lectures de contrôle ; la création des deux nœuds, de l’edge et sa suppression doivent être faites **via l’UI**.

Couvrir dans le même fichier des scénarios rejouables :

1. créer via l’UI deux nœuds puis une edge ; vérifier les testids et l’état `saved` ; recharger ; retrouver exactement
   nœuds, handles et edge dans l’UI et via `GET /v2/graph` ;
2. supprimer l’edge via l’UI avec confirmation, recharger, vérifier qu’elle ne réapparaît ni dans l’UI ni dans le graphe ;
3. créer deux workflows et prouver l’isolation des edges dans les deux sens, y compris après reload ;
4. double-cliquer/répéter rapidement la même connexion : une seule edge persistée, 409 réconciliée sans doublon ni
   faux message d’erreur persistant ;
5. couper le backend ou le réseau pendant l’édition : edge non sauvegardée visible, aucune perte du brouillon local ;
   rétablir la connexion : retry/resync, une seule edge, état final cohérent et **zéro erreur console** ;
6. publier après édition (API autorisée à ce stade) et vérifier par lectures API que la release contient l’edge et le
   hash attendu ; vérifier aussi l’absence d’écriture legacy par le guard/test dédié ;
7. couvrir 401/session expirée et `REVISION_CONFLICT` avec reconnexion/rechargement, sans écrasement silencieux.

Joindre à la preuve le log Playwright, les traces/vidéos nettoyées de tout secret, le nombre de scénarios exécutés et la
commande exacte. Un test jsdom, un mock de service ou un appel API direct ne remplace pas cet E2E.

## 4. Tests et non-régression obligatoires

- Store/hooks/composants : add/remove/dirty, debounce, réconciliation d’id, hydration, changement de workflow, offline,
  retry, 401, conflit et double clic.
- Routes V2 sur Mongo mémoire : 400/422 validation, 403 ownership, 404 ressources, 409 doublon et révision, 422
  `GRAPH_CYCLE` à la publication, injections NoSQL et concurrence. Rejouer toute la suite V2, pas seulement les nouveaux
  tests.
- Domaine : stabilité du hash avec champ optionnel absent/présent selon le contrat arbitré ; aucune migration implicite.
- Frontend : tests ciblés puis suites canvas/store concernées, `tsc --noEmit`, build et ESLint/Prettier sur les fichiers
  touchés.
- Backend : build, tests ciblés puis batch V2 complet sur Mongo mémoire, guards legacy/V2 et architecture stricte.
- Non-régression : suites canvas et V2 existantes, E2E J10 existants, hygiene, terminologie, raw-fs, audits root/backend
  et `npm run audit:all`. Ne pas modifier le pin Node ; en sandbox Node 22, utiliser les batches Mongo mémoire et npm 11
  selon `AGENTS.md`, avec la CI Node 24.22.1 comme autorité.

## 5. UX, accessibilité et locales

- Conserver les indicateurs par edge `saving|saved|error|conflict|offline`, la confirmation de suppression, la suppression
  clavier et le mode Supervision read-only.
- Stabiliser `canvas-edge-<id>` et `edge-sync-<status>` ; ajouter un testid seulement si le scénario E2E en a réellement
  besoin. Les états et toasts doivent être accessibles et ne jamais annoncer un succès sur 4xx/5xx.
- Mettre à jour les **six locales existantes** : `i18n/fr.ts`, `en.ts`, `de.ts`, `es.ts`, `pt.ts`, `ua.ts`. Documenter
  l’écart avec les « 8 locales » de la spec ; n’inventer aucune locale.
- Zéro secret dans les logs, captures, vidéos et stockage navigateur ; zéro chemin absolu serveur exposé.

## 6. Documents et honnêteté du statut Gate 1

- Ajouter un ADR « source unique du graphe / idempotence des edges » au **prochain numéro disponible au moment du commit**
  (arbitrage `@09` si contrat touché), avec problème, décision, alternatives, impacts, risques et preuves. Coordonner les
  numéros avec les PR ouvertes, pas seulement avec `main` : #137 utilise déjà `ADR-001` et `insight-20` dans sa branche ;
  ne pas créer une collision au merge.
- Ajouter `Guides/Features/J10-RUNTIME/insight/insight-21-ezim-g1-01-edges-persistes.md` : cause CodeQL et correction,
  commandes et résultats réels, preuve E2E, limites et retour d’expérience. Si ce numéro a été pris entre-temps, arbitrer et mettre à jour l’index plutôt que créer une collision.
- Mettre à jour `US-AGENTS/README.md`, le statut §11/§12 de la spec et la description de #136 avec uniquement les preuves
  effectivement obtenues. Supprimer les mentions obsolètes « E2E non écrite » ou « tests non exécutés » une fois remplacées
  par des résultats datés et vérifiables.
- Corriger le texte prématuré **« Gate 1 VALIDÉ »** en **« Gate 1 en cours / non validé »** tant que G1-01…G1-05 et la
  validation `@09` ne sont pas terminées. Ne pas remplir `GATE-1-PARCOURS-E2E.md` comme une preuve déjà acquise.

## 7. Livraison, définition de fini et rollback

- Conserver la PR #136 **draft** et la mettre à jour en place. Premier push et pushes suivants sur sa branche existante ;
  jamais de push direct sur `main`, jamais de passage ready/merge sans demande explicite.
- N’indexer que les fichiers du lot, vérifier `git status --short`, le diff et l’absence de secrets avant chaque commit.
- Avant « livré » : `gh pr checks 136` au head final = tous pass, sauf skip nightly explicitement justifié ; aucun échec
  CodeQL, tests ou E2E. Consigner head SHA, runs et commandes dans la description et l’insight.
- Risques surveillés : perte d’une edge non acquittée → états dirty/offline et E2E de reconnexion ; divergence canvas/
  release → relecture V2 + hash ; injection NoSQL → tests adverses + CodeQL sans suppression ; faux statut Gate 1 →
  documents limités aux preuves réelles.
- DoD : edge créée en UI survit au reload ; suppression persistée ; isolation de deux workflows ; source unique ; zéro
  écriture legacy ; release = graphe persisté ; erreurs négatives testées ; E2E réel vert ; zéro erreur console ; CI verte.
- Hors scope : React Flow 12, runtime dans `V2AgentNode`, conditions d’edges avancées, UI G1-02/03/04/05, migration de
  données et changement du contrat de release non arbitré.
- Rollback : revert additifs du lot ou feature flag prévu par la spec si déjà présent ; V2 reste la vérité, aucune
  suppression de données ni migration à annuler. Tout rollback doit préserver les edges déjà persistées.
