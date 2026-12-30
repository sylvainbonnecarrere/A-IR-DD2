# Feuille de route après J10 — A-IR-DD2 (v2, 15 décembre 2026)

Base : `main` au commit `749e7ae`. Constats issus d'une **lecture du code**, application non exécutée : à reproduire avant correction.

## Décision proposée

**Geler J11-MEDIAS** (2 US, notées non commencées) et ouvrir un jalon **« parcours utilisateur »**. J11-02 ajoute des boutons au bloc agent, que les nouvelles vues vont redessiner. J11 peut reprendre après le lot 3.

## Parcours de référence

dessiner → lier → sauvegarder → tester → activer → déclencher → observer → arrêter

## Règles

1. Un seul lot **produit** à la fois. Une piste **vitrine** (documentation, installation) peut avancer en parallèle tant qu'elle ne touche pas au code applicatif.
2. Un lot est fini quand vous réussissez son scénario **dans l'interface**, rejoué par un test navigateur.
3. Toute nouvelle idée va dans `IDEES.md`, relu entre deux lots.

## Constats

| Constat | Où |
|---|---|
| Liens tracés ni sauvegardés ni rechargés | `WorkflowCanvas.tsx` (`useEdgesState([])`) ; `useWorkflowData.ts` non importé |
| Tests simulés sans `J10_EFFECT_HANDLERS=wired`, variable absente de `.env.example` et du README | `server.ts`, `stubAgentTurnEffectHandlers.ts` |
| Aucun appel d'activation dans l'interface ; aucune route d'arrêt simple | `j10RuntimeService.ts`, `j10WorkflowDeployments.routes.ts` |
| Déclencheur non créable à l'écran (palette non montée, page Tim provisoire) | `NodePalette.tsx`, `TimEventsPage.tsx` |
| « En direct » exige une release active, que l'interface ne permet pas de créer | `CanvasModeSelector.tsx` |
| En supervision, même bloc agent qu'en atelier, plus un badge | `RuntimeWorkflowNodeRenderer.tsx` |
| « Workflow actif » désigne le workflow ouvert | `i18n/fr.ts`, `workflow_card_active` |
| Modèles locaux refusés en autonome (`LOCAL_MODEL_NOT_ALLOWED`) | `workflowRelease.contract.ts` |

## Tester l'automatisation chez soi

Aucun serveur de production n'est requis d'après le code. Conditions :

- MongoDB démarré ;
- `J10_EFFECT_HANDLERS=wired` dans `backend/.env` ;
- un modèle **cloud**, clé enregistrée dans le coffre ;
- un déclencheur CRON, à créer aujourd'hui par l'API (`/v2/nodes`), puis release et activation par l'API ;
- pour un webhook venant d'Internet, un tunnel vers la machine.

**Premier livrable :** un script `scripts/local-activation` qui fait cet enchaînement et affiche le run obtenu.

**Décision à prendre :** autoriser les modèles locaux en autonome quand le serveur peut les joindre (option explicite, liste d'adresses autorisées).

## Carte du workflow : trois vues

| Vue | Couleur et repère | Contenu d'un node | Actions |
|---|---|---|---|
| Atelier | bleu, « brouillon » | configuration, chat, dernier résultat et erreur de test | éditer, tester |
| En direct | vert, « autonome » | état, action en cours, durée, tokens, erreurs, accès aux logs | lecture seule, décider, arrêter |
| Historique | gris, date du run | entrées, sorties, coût de la version exécutée | consulter, rejouer |

Surcouches : rouge pour erreur ou arrêt d'urgence, orange pour attente humaine. Toujours couleur **et** texte ou icône.

- Deux rendus de node (conception et observation) dans un même cadre : revoir la règle « `V2AgentNode` inchangé ».
- Ouvrir un workflow actif mène à « En direct ». Passer en Atelier affiche « la version active continue de tourner ».
- En tête de vue : prochain déclenchement, runs du jour, erreurs.
- Migrer d'abord `reactflow` 11 vers `@xyflow/react` 12.
- Tokens : `LlmUsageMetric` a déjà `agentInstanceId` et `runId` ; vérifier que les runs J10 les renseignent.

## Page Gestion des workflows : un poste de pilotage

- Bandeau global : workflows actifs, nouveaux runs depuis la dernière visite, erreurs, validations en attente, tokens (24 h, 7 j), fichiers produits.
- Par workflow : état, interrupteur « Autonome », bouton « Ouvrir » (distincts), nombre d'agents, dernier run, taux de succès, prochain déclenchement.
- Tri : ce qui demande une action en premier.
- Serveur : `GET /api/j10/overview`, agrégé, filtré par utilisateur.

États : Manuel, À compléter, Prêt, Actif, En erreur, Arrêt d'urgence, plus le marqueur « Modifications non publiées ».

## Lots produit

| Lot | Contenu | Scénario de fin |
|---|---|---|
| 0 Socle vrai | arêtes persistées, bandeau « SIMULATION », script d'activation locale, SSRF `lmstudio` / `local-llm`, libellé « Ouvert » | deux agents liés survivent au rechargement ; un run CRON réel tourne chez vous |
| 1 Activer | état d'automatisation, route d'arrêt, node CRON, interrupteur | activer et arrêter sans toucher à l'API |
| 2 Carte | migration React Flow, trois vues | comprendre l'état en un coup d'œil, lire l'erreur d'un node |
| 3 Pilotage | page Gestion | repérer le workflow en échec depuis une seule page |
| 4 Relations | liens de flux et liens de capacité (décision écrite d'abord), conditions, jonctions | branchement et jonction rejoués |
| 5 Outils et nodes | tests des fonctions natives, registre multi-outils, registre de types de nodes | ajouter un node sans modifier le canvas |
| 6 Connecteurs | sécurité (cookie HttpOnly, CSP), MCP, Telegram vers Notion, WhatsApp, skills | un message entrant produit une écriture validée |

Avant toute exposition en production : pare-feu egress installé en staging et checklist du TODO.

## Piste vitrine

### V1 — README honnête (tout de suite)

En anglais, court :

1. Une phrase de présentation et l'état du projet.
2. Démarrage rapide.
3. Ce qui fonctionne aujourd'hui, et ce qui est prévu. Retirer les captures d'écrans simulés.
4. Choix d'ingénierie : coffre et proxy, file durable, sandbox, anti DNS rebinding, CI.
5. Schéma d'architecture.
6. Mon rôle : pilotage d'une équipe d'agents, arbitrages, revues, ce que j'ai appris.
7. Liens vers `docs/documentation.md`.

Ajouter `LICENSE`.

### V2 — Installation en une commande

`docker compose up` : MongoDB, backend, frontend, secrets générés au premier lancement, ports liés à `127.0.0.1`.

- Profil « démo » sans monter le socket Docker (il donne un accès root à l'hôte) : fonctions utilisateur désactivées.
- Profil « complet » documenté à part.
- Ensuite, un devcontainer pour essayer dans GitHub Codespaces.

### V3 — Démonstration (après le lot 2)

GIF ou vidéo courte du parcours de référence en tête de README.

### Documentation

```
README.md                 vitrine
docs/documentation.md     référence détaillée
docs/install.md
docs/architecture.md
docs/decisions/           décisions durables, une par fichier
docs/roadmap.md           ce fichier
docs/archive/             historique de Guides/
```

- Une seule source par sujet ; les journaux de revue ne sont pas de la documentation.
- Attention : `scripts/ci/guard-gateway-egress.mjs` et `scripts/audit-workflow-architecture.ts` lisent des chemins sous `Guides/`. Les adapter dans la même PR que le déplacement.

## Message à transmettre à l'architecte

```
J10 est livré côté moteur, mais la recette utilisateur n'est pas passée.

Constats (à reproduire avant de corriger) : liens du canvas non persistés ;
aucune activation possible depuis l'interface ; tests simulés par défaut ;
vue « En direct » inatteignable ; README muet sur J10_EFFECT_HANDLERS.

Je veux tester l'automatisation sur mon serveur local. Si quelque chose
l'empêche, cite le code qui le bloque et propose la correction.

J11 est gelé. Prépare le lot 0 uniquement : plan, scénario utilisateur,
hors périmètre, preuve attendue. Aucun code avant mon accord.

Définition de fini : je réussis le scénario à l'écran.
```

## Tri de `Guides/60-suivi` (ex-`Guides/TODO`)

| Élément | Lot |
|---|---|
| E2E 422 `WEB_FETCH_NOT_ALLOWED` | 0 |
| `armed` par trigger, URL de test webhook | 1 |
| Données épinglées, point d'arrêt, live/injected | après 4 |
| E2E `web_fetch` allowlisté | 5 |
| `apiKey` sur `llm-configs`, CSP, cookie HttpOnly | avant 6 |
| Pare-feu egress staging, checklist prod | avant production |
| CodeQL, Dependabot, clôture doc J9 | au fil de l'eau |
| J11-MEDIAS | après 3 |
| egress par run, majors eslint/jest, Firecracker | en attente |
