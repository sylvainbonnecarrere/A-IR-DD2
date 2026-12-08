# J11-MEDIAS — Médias natifs & voix en cloud proxied

Créé 2026-12-08 (découpe depuis J10-RUNTIME selon RAPPORT-ARC-1 §12/arbitrage 7). Les specs sont
prêtes : `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md` (2026-12-04 médias cloud
proxied, 2026-12-07 Voxtral micro + Grok médias/X).

- Backlog : `backlog/j11-backlog.md` (US-J11-01 canal média BFF backend, US-J11-02 front
  boutons/panels + design).
- Dépend de J10-RUNTIME (le canal média passe par le runtime serveur / proxy BFF durci).
- Contraintes héritées : zero-secret, contrat `domain/llm/` additif, médias jamais persistés
  (TTL 24 h, décision 2026-12-08), DoD §8, règles de livraison.
