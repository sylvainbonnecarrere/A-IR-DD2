# insight-19 — Process de livraison des agents Vibe (rédigé par le responsable, 2026-12-07)

## §1 — Symptôme constaté (vague W3)

US-J9-16 déclarée « livrée, CI verte » alors que : (a) **aucune PR n'avait été ouverte** (branche
`feat/j9-llm-16` poussée seule), (b) la CI de la branche était encore `in_progress` au moment de la
déclaration. US-J9-15 avait bien ouvert sa PR #93 — traitement incohérent entre agents.

## §2 — Cause racine

Les prompts Vibe décrivaient le rapport de fin d'US (état d'avancement + handoff) mais **pas** la
séquence de livraison : ouvrir la PR, attendre la CI verte au head, déposer un insight. Un agent
literaliste peut donc « livrer » sans PR ni CI constatée.

## §3 — Leçons / règles intégrées (2026-12-07)

- `prompts-vibe/README.md` § « Livraison — règles automatiques » : (1) PR ouverte dès le premier
  push, (2) `gh pr checks` tous `pass`/`skipping` au head **constaté** avant de déclarer livré,
  (3) ≥1 fichier `insight/*.md` en fin de livraison.
- Idem embarqué dans chaque prompt autonome (us-j9-17/20 et suivants), bloc « Livraison ».
- Rappel corrélatif (incident US-J9-14, 2026-12-07) : tout champ persisté = chemin dans le schéma
  Mongoose + test round-trip Mongo — le mode strict ignore silencieusement les champs hors schéma.

## §4 — Pour la prochaine US

Si un agent déclare « livré » sans PR ouverte ou sans CI verte constatée au head, le responsable
ne merge pas et renvoie la livraison avec ces règles — ne jamais supposer la CI verte.
