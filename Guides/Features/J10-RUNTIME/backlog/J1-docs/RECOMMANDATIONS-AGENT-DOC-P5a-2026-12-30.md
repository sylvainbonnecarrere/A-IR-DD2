---
statut: vivant
jalon: J10 (clôture — volet documentation)
dernière-revue: 2026-12-30
propriétaire: @10
---

# Recommandations — agent documentation J1-docs (fin de phase P5-a, 2026-12-30)

## Décision record (demandée par le propriétaire)

**Synthèse + archivage (`git mv`), pas de suppression** — motifs complets dans `Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md` (bloc « Décision record ») : la connaissance durable est distillée et vérifiée contre le code ; la suppression n'apporte rien de plus que l'archivage (git préserve tout dans les deux cas) et retire la découvrabilité des originaux, or la traçabilité des décisions fait partie de la valeur du projet ; l'invariant « rien n'est supprimé » est conservé ; l'archivage est réversible. Autorisation de suppression reçue mais **non exercée** — décision assumée et documentée.

## Livré (cette PR)

1. **`Guides/SYNTHESE-HISTORIQUE-ET-DECISIONS.md`** (vivant) : table des 22 sujets — époque → statut actuel **vérifié dans le code** → doc vivante actuelle (ou gap) → lien vers l'original archivé.
2. **22 fichiers archivés** par `git mv` vers `Guides/90-archive/` (structure relative préservée, renommages git détectés), chacun avec en-tête `statut: historique` + pointeur vers la synthèse.
3. **`Guides/README.md`** : index rapide ajouté (synthèse, 90-archive, docs utilisateur, dossiers features) + correction factuelle « 5 langues » → **6** (de, en, es, fr, pt, ua).
4. **Références mortes `Guides/WIP/*` résolues** dans `backend/src/controllers/workflow.controller.ts` (commentaires `@see` uniquement — aucune modification applicative) : pointeurs vers la synthèse + docs vivantes V2.
5. **Vérifications** : aucune référence entrante vers les 22 anciens chemins (contrôle par chemin exact **et** par nom de fichier hors `Guides/`, revérifié) ; seule occurrence restante = `preuves/EZIM-G1-03/architecture-strict.txt`, **instantané figé** de sortie d'audit Gate 1 (aucun script ne le lit) — volontaire non édité : une preuve ne se réécrit pas.

## Gaps documentaires révélés par la revue (à combler en P5-b — ne pas masquer)

1. **BDD** : le seul doc BDD était une relique **V1 contradictoire** avec les invariants V2 (state frontend/localStorage) → archivé ; **doc BDD vivante à réécrire** (vérité : `AGENTS.md` + `backend/src/repositories/` + `backend/src/migrations/`).
2. **Multi-workflows** : fonctionnalité vivante sans page à jour → page `docs/fonctionnalites/` à créer.
3. Dossiers vidés par l'archivage (disparaissent de git, voulu) : `Features/ARCHITECTURE/`, `Features/BDD/`, `Features/MENUS/`, `Features/MULTILLM_LOCAL/`, `Features/MULTIPLE_WORKFLOWS/` — sujets portés désormais par `AGENTS.md`, `Guides/00-vue-d-ensemble/ARCHITECTURE_GUIDE.md`, `J9-LLM`, `Guides/40-ux/`, `docs/`.
4. RAG / RLM : pistes **non livrées** dans le code actuel (vérifié) — trace en archive, rien à porter.

## Reste à faire

- **P5-b** (handoff prêt) : déplacements par sujet + 7 chemins protégés + script de contrôle des liens CI (@04) + combler les gaps ci-dessus + mettre à jour les liens runbooks de `docs/installation.md` parcours C.
- **P6** : gouvernance `AGENTS.md` additive (règle P6 n°2 validée à application immédiate).
- **P4** captures : toujours en pause (arbitrage n°4).
- **Points À VÉRIFIER P3** toujours ouverts (parcours B, 3 cas d'usage) — exécution propriétaire/@08 en parallèle.

## Risques

- En-têtes de statut appliqués aux fichiers **touchés par cette PR** uniquement ; extension aux documents vivants restants prévue en P5-b (volonté de ne pas faire un PR fourre-tout).
- La synthèse cite des statuts « vérifiés code » datés 2026-12-30 : à re-vérifier à chaque jalon (règle P6 n°3).
