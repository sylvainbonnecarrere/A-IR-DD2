# J10-RUNTIME — Runtime LLM multimodal & sandbox durci

Jalon suivant J9-LLM (clos). Objectif : exécution **multimodale** des agents (médias natifs via le
proxy BFF, voix) + durcissement egress du sandbox pour les runs autonomes.

- Backlog & plan : `backlog/j10-plan.md` (point par point, owners, flags QA-testable).
- Specs préparées (ne pas repartir de zéro) : `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md`
  entrées 2026-12-04 (médias cloud proxied) et 2026-12-07 (Voxtral micro, Grok médias/X).
- Contraintes héritées J8-SEC/J9 : zero-secret navigateur (vault write-only), contrat
  `domain/llm/` ajouts rétrocompatibles uniquement, CSP Report-Only, DoD §8 (scénarios QA manuels
  obligatoires par US visible), règles de livraison (PR ouverte + CI verte constatée + ≥1 insight).
