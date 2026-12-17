# J10-RUNTIME — Runtime serveur de workflows (recadré par RAPPORT-ARC-1, 2026-12-08)

Jalon : moteur de domaine unique côté serveur pour les workflows autonomes — releases immuables,
file durable MongoDB, triggers (webhooks HMAC, CRON, events), budgets, observabilité/replay par
`seq`, deux vues canvas (Atelier / Supervision), exception localisée pour les modèles loopback en
interactif navigateur.

- **Cadrage** : `RAPPORT-ARC-1-ARCHITECTURE-RUNTIME.md` (audit architectes 2026-12-08, verdict GO
  conditionnel, 27 critères d'acceptation §14).
- **Plan** : `backlog/j10-plan.md` (phases 0–7 → US-J10-00…12).
- **Hors périmètre J10** (déplacés) : médias/voix/providers → **J11-MEDIAS** (specs prêtes dans
  `Guides/Features/J9-LLM/backlog/capabilities-specifiques.md`) ; Mongoose 9 → jalon infra séparé.
- Contraintes héritées : zero-secret, contrat `domain/llm/` additif, 0 logique runtime dans
  `V2AgentNode`, DoD §8, règles de livraison (PR + CI verte constatée + insight/US).
- **Post-audit (2026-12-17)** : audits A–E dans `audit-livraison/` (décision Option B dans AUDIT-E) ;
  backlog de consolidation EZIM `backlog/j10-backlog-consolidation.md` + rapports ARC-1/ARC-2 ;
  détail opérationnel des Gates 0–1 en US exécutables dans `US-AGENTS/` (cadre contraint Gates 2–5 dans
  `US-AGENTS/GATES-2-5-CADRE.md`).
