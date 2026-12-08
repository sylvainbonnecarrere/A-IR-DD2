# Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-12-08)

Phases **séquentielles** (décision 2026-12-08) ; l'UX canvas démarre après 3 US. Chaque US :
branche `feat/j10-XX` depuis main, PR ouverte dès le 1er push, CI verte constatée au head avant
« livré », ≥1 insight, scénarios QA manuels déclarés si feature visible (DoD §8).

- `us-j10-00.prompt.md` — Phase 0 : terminologie + contrats écrits + gate CI — `feat/j10-00`. ✅ mergé #104 (QA-testable : non).
- `us-j10-01.prompt.md` — Phase 1 : domaine pur (WorkflowRelease/Deployment/Run) — `feat/j10-01`. ✅ mergé #105 (QA-testable : non).
- `us-j10-02.prompt.md` — Phase 1 : state machine partagée front+back — `feat/j10-02`. ✅ mergé #106 (QA-testable : non).
- `us-j10-03.prompt.md` — Phase 2 : persistance + queue durable Mongo (leases, worker générique embedded/dedicated) — `feat/j10-03`. ✅ mergé #109.
- `us-j10-04.prompt.md` — Phase 2 : RunWorkspace isolé par runId + chemins artefacts sûrs (anti path-traversal) — `feat/j10-04`. ▶️ **prêt, lancer maintenant** (QA-testable : oui).
- `us-j10-15.prompt.md` — Persistance V2 des liens du graphe + brouillon `draftRevision` (audit externe, critique avant releases) — `feat/j10-15`. ▶️ **prêt** — à lancer **avant US-J10-07** (QA-testable : oui).
- `us-j10-13.prompt.md` — correctif US-J10-02 (state machine) — `feat/j10-13`. ✅ mergé #107.
- `us-j10-14.prompt.md` — correctif US-J10-01 (contrats) — `feat/j10-14`. ✅ mergé #108.
- `us-j10-04…12` — à écrire au fil des phases (RunWorkspace, moteur serveur, replay, releases, **egress sandbox US-J10-12 AVANT Tim US-J10-08**, UX Atelier/Supervision, overlay, worker dédié).
- Règle ajoutée 2026-12-08 (audit externe) : tests négatifs systématiques + relecture adverse non-auteur sur tout contrat/state machine J10.
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
