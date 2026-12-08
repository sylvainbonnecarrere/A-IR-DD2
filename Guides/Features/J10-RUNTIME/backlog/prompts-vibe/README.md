# Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-12-08)

Phases **séquentielles** (décision 2026-12-08) ; l'UX canvas démarre après 3 US. Chaque US :
branche `feat/j10-XX` depuis main, PR ouverte dès le 1er push, CI verte constatée au head avant
« livré », ≥1 insight, scénarios QA manuels déclarés si feature visible (DoD §8).

- `us-j10-00.prompt.md` — Phase 0 : terminologie + contrats écrits + gate CI — `feat/j10-00`. ✅ mergé #104 (QA-testable : non).
- `us-j10-01.prompt.md` — Phase 1 : domaine pur (WorkflowRelease/Deployment/Run) — `feat/j10-01`. ✅ mergé #105 (QA-testable : non).
- `us-j10-02.prompt.md` — Phase 1 : state machine partagée front+back — `feat/j10-02`. ✅ mergé #106 (QA-testable : non).
- `us-j10-03.prompt.md` — Phase 2 : persistance + queue durable Mongo (leases, worker générique embedded/dedicated) — `feat/j10-03`. ⏸️ **en attente** : lancer d'abord les correctifs issus de l'audit externe (backlog §11) — US-J10-13 (state machine) + US-J10-14 (contrats), sinon la persistance figerait les contrats (QA-testable : oui).
- `us-j10-13.prompt.md` — correctif US-J10-02 (state machine : approve/reject typé, dédup par toolCallId, un résultat par appel, unblock restauratif, effets async, transcript J9) — `feat/j10-13`. ▶️ **prêt, lancer en premier** (bloquant avant 03).
- `us-j10-14.prompt.md` — correctif US-J10-01 (contrats : payload typé + scan valeurs, kill switch, swap active→active, validation edges→nodes, mode production pour origines autonomes, nœuds trigger sans LLM, replay trace) — `feat/j10-14`. ▶️ **prêt, lancer après 13** (bloquant avant 03).
- `us-j10-04…12` — à écrire au fil des phases (RunWorkspace, moteur serveur, replay, releases, **egress sandbox US-J10-12 AVANT Tim US-J10-08**, UX Atelier/Supervision, overlay, worker dédié).
- Règle ajoutée 2026-12-08 (audit externe) : tests négatifs systématiques + relecture adverse non-auteur sur tout contrat/state machine J10.
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
