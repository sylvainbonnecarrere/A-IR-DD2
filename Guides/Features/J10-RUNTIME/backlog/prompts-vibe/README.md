# Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-12-08)

Phases **séquentielles** (décision 2026-12-08) ; l'UX canvas démarre après 3 US. Chaque US :
branche `feat/j10-XX` depuis main, PR ouverte dès le 1er push, CI verte constatée au head avant
« livré », ≥1 insight, scénarios QA manuels déclarés si feature visible (DoD §8).

- `us-j10-00.prompt.md` — Phase 0 : terminologie + contrats écrits + gate CI — `feat/j10-00`. ✅ mergé #104 (QA-testable : non).
- `us-j10-01.prompt.md` — Phase 1 : domaine pur (WorkflowRelease/Deployment/Run) — `feat/j10-01`. ✅ mergé #105 (QA-testable : non).
- `us-j10-02.prompt.md` — Phase 1 : state machine partagée front+back — `feat/j10-02`. ✅ mergé #106 (QA-testable : non).
- `us-j10-03.prompt.md` — Phase 2 : persistance + queue durable Mongo (leases, worker générique embedded/dedicated) — `feat/j10-03`. ▶️ **prêt, lancer maintenant** (QA-testable : oui).
- `us-j10-04…12` — à écrire au fil des phases (RunWorkspace, moteur serveur, replay, releases, Tim, UX Atelier/Supervision, overlay, worker dédié, egress sandbox).
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
