# Prompts Vibe — J9-LLM

Un prompt par US, prêt à copier-coller dans une session Vibe (branche `feat/j9-llm-XX` depuis `main`).
Chaque prompt est autonome : il rappelle le contexte (lire `AGENTS.md`, `Guides/Features/J9-LLM/README.md`, le backlog `backlog/j9-llm-backlog.md` et l'US concernée), la branche, la convention de commits (un commit par US/wave), les validations à rejouer (tsc front+backend, jest, `format:changed`, `audit:workflow-architecture:strict`, **tous les gates J8-SEC doivent rester PASS**, contrat `domain/llm/` = ajouts rétrocompatibles uniquement, hook anti-secret), et l'obligation de rapport : `État d'avancement` + bloc `Handoff US-J9-XX` dans le backlog, dépôt éventuel dans `../insight/` ou `../erreurs/`.

À rédiger au lancement de chaque US : `us-j9-01.prompt.md` … `us-j9-10.prompt.md` (modèle : les prompts de `Guides/Features/SECURITE/` avant consolidation, ou `Guides/prompts-vibe/securite-doc-cleanup.prompt.md` pour le format récent).
