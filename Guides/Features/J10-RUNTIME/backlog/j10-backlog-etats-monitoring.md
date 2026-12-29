# J10 — Backlog « États, header, toasts, snapshots, Monitoring Live » (par agents)

**Référence unique :** `../J10-audit-etats-header-snapshots-monitoring-airdd2.md` **§1–§8**.
**Plan :** `j10-plan-etats-monitoring.md` (jalons E0→E5, séquencement avant J11).
**Annexe §9 (propositions UX/QA) :** hors backlog — étudiée avec les insights de chaque jalon, arbitrage final @09.
**Statut :** backlog consolidé publié ; les US sont **détaillées en format 13 sections** à l'ouverture de chaque jalon (règle des gates EZIM).

> **Mise à jour 2026-12-29 :** référentiel unique = **`../audit-etats-header-snapshots-monitoring-airdd2-v3.md`** (arbitrages §9 intégrés : P1/P1b/P4/P6/P6b/P7/P8/P8b/P10 acceptés, P9/P11 reportés). Découpage jalons revu : **Jalon 1** socle transverse (US-J10-E09/E03/E04/E10 — US détaillées rédigées, gate `US-AGENTS/GATE-JALON-1-VALIDATION.md`), **Jalon 2** cycle de vie + sauvegarde (US-J10-E01/E02/E05 + P6/P6b), **Jalon 3** snapshots (US-J10-E06 + P10), **Jalon 4** Monitoring Live (US-J10-E07 + P7/P8/P8b). US-J10-E08 (spec E2E WF-01…WF-13) suit les gates de chaque jalon.
>
> **Mise à jour 2026-12-29 (bis) — Contrat zero-secret aperçu JSON I/O FIGÉ (@02, validé propriétaire) :** référentiel obligatoire **`../US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md`** pour US-J10-E07/E13 (arbitrage N, gate Jalon 4 §3) : plafonds (4 Ko/node, 512/car, profondeur 4, 50 clés/objet, 20 éléments/tableau), denylist de clés + scan de valeurs, ordre **caviarder → tronquer → sérialiser**, taxonomie d'erreurs logguables `ZEROSECRET_*` (fail closed, compteurs exposables à l'UI), tests backend bloquants §3. **Point de vigilance signalé** (annexe A du contrat) : `GET /runs/:runId` sérialise `machineSnapshot.transcript` sans sanitisation visible à la lecture — solutions recommandées : correctif lecture immédiat avec E13, sanitisation à l'écriture, service `ZeroSecretSerializer` central. **À transmettre à l'agent Jalon 4 avant implémentation E13.**

## 1. Vue d'ensemble

| US | Jalon | Titre | Owner | Avec | Audit § | Preuve E2E |
|---|---|---|---|---|---|---|
| **US-J10-E01** | E0/E1 | Contrat `WorkflowLifecycleState` (6 états) + machine de transitions serveur | @15 | @03, @09 | §3, §7 | WF-06, WF-08 |
| **US-J10-E02** | E1 | Header épuré de la Carte des Workflows + diodes 6 états + menu de publication | @18 | @07, @06 | §3, §4.1 | WF-01, WF-05, WF-07, WF-08, WF-09 |
| **US-J10-E03** | E1 | Bandeau `Workflow Actuel : <Nom>` lecture seule partout + suppression du sélecteur de workflow sur TIM Scheduling | @18 | @17, @06 | §2.1 | WF-13 |
| **US-J10-E04** | E2 | Toaster unifié : position sous header, code couleur vert/orange/rouge, dédup `workflow-save`, liens Monitoring Live | @07 | @06, @18 | §2.2 | WF-02, WF-03, WF-04, WF-12 |
| **US-J10-E05** | E2 | Bouton flottant `S`, auto-save 1–5 s (`saved`/`saving`/`error`/`locked`), `flushBeforePublish` | @06 | @18, @15 | §4 | WF-02, WF-03, WF-04, WF-05, WF-06 |
| **US-J10-E06** | E3 | Unification des snapshots : origines `published`/`manual`/`pre_restore`/`run`, `hiddenFromHistory`, versions immuables, suppressions protégées, rétention | @15 | @03, @18 | §5, §7 | WF-10 |
| **US-J10-E07** | E4 | Page BOS → Monitoring Live (2 onglets) : indicateurs globaux + détails par node, santé runtime/prérequis, Arrêt d'urgence déplacé, `vN`, logs zero-secret | @18 | @16, @02/10, @07 | §4.1, §6 | WF-11, WF-12 |
| **US-J10-E08** | E5 | Spec E2E `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` (WF-01…WF-13) + job CI + verdict @09 | @08 | @05, @04, @09 | §8 | WF-01…WF-13 |

## 2. Backlog par agent (owner principal en gras)

### @15-architecte-bdd-j10 — domaine & persistance
- **US-J10-E01** : contrat `WorkflowLifecycleState` (`workshop|publishing|published|published_partial|publish_failed|disabled`), table des transitions autorisées (§3), persistance de l'état + audit des transitions. Terme « Brouillon » **écarté** : Atelier = mode d'utilisation interactif à part entière.
- **US-J10-E06** : modèle `WorkflowSnapshot` (§7) — `versionNumber` immuable (jamais renuméroté), `origin`, `hiddenFromHistory`, `isActivePublished`, `referencedByActiveRun` ; stockage topologie seule (pas de duplication des binaires `MediaReference`) ; rétention glissante `pre_restore`/`run` (ex. 10), conservation illimitée `published`/`manual`.
- Avec : @03 (routes), @09 (ADR), @18 (tiroir Historique).

### @03-backend — routes & use cases
- Contributeur **E01** : routes de transition d'état (publication, désactivation, retry), atomiques + audit (acteur/raison).
- Contributeur **E06** : routes snapshots (`Marquer une version`, restauration avec snapshot `pre_restore`, suppressions protégées).
- Invariants : sélection ≠ activation ; run autonome = release figée ; 403 ownership ; erreurs métier typées.

### @18-canvas-supervision-ui — canvas, header, Monitoring Live
- **US-J10-E02** : header Carte des Workflows épuré — à gauche `Workflow Actuel : <Nom>` **sans** badges techniques (`Terminé`, `Runtime bloqué…`, `Préparer le runtime`, `À compléter`) ; à droite/centre uniquement le triplet **Atelier \| menu de publication \| Historique** ; diodes et libellés des 6 états (§3) ; `Tester` retiré du header (essais dans les cartes d'agents en mode Atelier) ; infobulles Atelier selon état (`published` : « Désactiver la publication pour activer l'atelier »).
- **US-J10-E03** : bandeau `Workflow Actuel : <Nom>` en **lecture seule** dans le header de **toutes les pages** (hors Gérer ses workflows) ; **suppression du menu déroulant de workflows sur TIM Scheduling** — source unique de changement = Gérer ses workflows.
- **US-J10-E07** : page **BOS → Monitoring Live** — onglet 1 (état du cycle de vie, `vN` publiée active + date de publication, **Arrêt d'urgence déplacé depuis le header**, santé runtime & prérequis ex-badges header : compat MongoDB + `Préparer le runtime`, complétude du graphe, état des déclencheurs, historique erreurs/logs, indicateurs agrégés 1 h/24 h/7 j) ; onglet 2 (tableau par node : état de configuration, exécutions/inférences, tokens/coût, latence, erreurs, **logs structurés expurgés de tout secret** avec lien `runId`).
- Avec : @07, @06, @16, @17, @02/10.

### @07-designer-ux — charte & toasts
- **US-J10-E04** : toaster unifié — ancrage **haut droite immédiatement sous le header** (`top: calc(var(--header-height) + 12px)`, `right: 16px`) ; code couleur **vert** (succès, fermeture auto courte, dédup auto-save) / **orange** (avertissement/opération en cours, lien optionnel Monitoring Live) / **rouge** (erreur/blocage, **persistant jusqu'à fermeture manuelle**, lien direct Monitoring Live pré-filtré workflow courant pour un problème runtime) ; aria-live.
- Contribue E02 (diodes/libellés §3) et E07 (liens depuis toasts).

### @06-frontend — client API & sauvegarde
- **US-J10-E05** : bouton flottant circulaire `S` (bas droite) — manuel + état modifiable (`workshop`/`publish_failed`) : cliquable, **rouge si `isDirty`**, toast vert/rouge au clic ; auto-save 1–5 s : remplacé par **loader/pastille discrète non cliquable**, toasts orange→vert, rouge + `isDirty` maintenu en échec ; `disabled`/lecture seule (`published`, `published_partial`, `publishing`) : pastille neutre verrouillée gris, aucun toast ; **flushBeforePublish** : annule le debounce, sauvegarde immédiate si `isDirty`, bloque la publication sur échec (toast rouge).
- Client API : méthodes de transition d'état, snapshots, sauvegarde (avec `workflowIdGate`).
- Contribue E02/E03/E04.

### @16-runtime-engine-specialist — runtime & exploitation
- Contributeur **E07** : santé runtime & prérequis dans Monitoring Live onglet 1 (version MongoDB détectée vs requise, action `Préparer le runtime` déplacée ici depuis le header), état des déclencheurs (Cron, webhooks de production, `Error Trigger`).
- Invariant : le badge runtime quitte le header de la carte (§4.1) sans changer la sémantique fail-closed existante.

### @17-tim-triggers-specialist — TIM
- Contributeur **E03** : page TIM `Scheduling` — suppression du sélecteur multi-workflows, remplacement par l'affichage standard `Workflow Actuel : <Nom>` synchronisé avec le store ; les triggers (§6.1 onglet 1) restent pilotés depuis Monitoring Live.
- **Hors backlog** : node scheduler sur la carte + presets CRON (second audit + annexe §9 P1/P1b/P11).

### @08-testeur-e2e — preuve E2E
- **US-J10-E08** : spec `tests/e2e/workflow-lifecycle-and-monitoring.spec.ts` implémentant **WF-01…WF-13** (audit §8) + projet Playwright + job CI ; run en échec déterministe (faux provider en 500, protocole de tests uniquement) ; artifacts vidéos.
- Avec : @05 (tests domaine/contrats), @04 (job CI), @09 (verdict).

### @09-architecte-applicatif — arbitre
- E0 : validation des contrats §7 + ADR si écart ; verdict de chaque jalon ; **verdict final E5 avant ouverture de J11-MEDIAS** ; arbitrage de l'annexe §9 en fin de backlog.

### @02-securite / @10-securite-audit — transversal
- Relecture zero-secret de E06/E07 (logs expurgés, pas de payload complet, pas de secret dans les toasts/links) ; audit des transitions d'état et du kill switch déplacé.

### @04-cicd-installation — transversal
- Job CI de la spec E2E (E08) ; PR draft au 1er push, CI verte au head ; lockfile dual npm inchangé.

### @05-testeur-domaine — transversal
- Tests contrat/machine de transitions (E01) : chaque transition autorisée/interdite (§3) ; tests snapshots (E06) : versions immuables, suppressions protégées, rétention.

### @10-documentaliste — transversal
- Mise à jour des guides au fil des jalons (terminologie 6 états, Monitoring Live, toasts) ; index US-AGENTS à compléter à chaque jalon livré.

## 3. Critères de sortie du backlog (avant J11)

- [ ] WF-01…WF-13 verts en CI (spec E2E E08).
- [ ] Header épuré conforme §4.1 ; `Workflow Actuel` lecture seule partout (§2.1) ; aucun sélecteur de workflow hors Gérer ses workflows.
- [ ] 6 états §3 implémentés avec diodes/libellés/surfaces ; transitions depuis Gérer ses workflows (`Activer l'atelier`, `Publier`).
- [ ] Toaster unifié §2.2 ; sauvegarde §4 (S/auto-save/flush) ; snapshots §5.
- [ ] Monitoring Live §6 opérationnel (2 onglets, Arrêt d'urgence, zéro secret).
- [ ] Verdict @09 consigné ; insights §10 de chaque US livrée ; annexe §9 arbitrée en fin de backlog.
