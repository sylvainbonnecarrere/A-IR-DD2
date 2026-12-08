# Prompts Vibe — J10-RUNTIME (recadré RAPPORT-ARC-1, 2026-12-08)

Phases **séquentielles** (décision 2026-12-08) ; l'UX canvas démarre après 3 US. Chaque US :
branche `feat/j10-XX` depuis main, PR ouverte dès le 1er push, CI verte constatée au head avant
« livré », ≥1 insight, scénarios QA manuels déclarés si feature visible (DoD §8).

- `us-j10-00.prompt.md` — Phase 0 : terminologie + contrats écrits + gate CI — `feat/j10-00`. ▶️ **1er, lancer maintenant** (QA-testable: non).
- `us-j10-01.prompt.md` — Phase 1 : domaine pur (WorkflowRelease/Deployment/Run) — `feat/j10-01`. ⏳ après 00.
- `us-j10-02.prompt.md` — Phase 1 : state machine partagée front+back — `feat/j10-02`. ⏳ après 01.
- `us-j10-03…12` — à écrire au fil des phases (persistance/queue, RunWorkspace, moteur serveur, replay, releases, Tim, UX Atelier/Supervision, overlay, worker dédié, egress sandbox).
- J11-MEDIAS (séparé) : voir `Guides/Features/J11-MEDIAS/backlog/j11-backlog.md` — prompts à écrire après J10 phases 2–3.
__EOF
cat > /tmp/s10-j10.md <<'__EOF__'
| 2026-12-08 | Décisions responsable intégrées et plan général finalisé : phases J10 **séquentielles** (UX canvas après 3 US, tests QA proposés par les agents bienvenus), worker **embedded dev / dedicated prod** confirmé, rétention adoptée (releases jusqu'à suppression explicite, events 30 j, transcripts politique existante, webhooks effacés après traitement, médias TTL 24 h). Livrables : `J10-RUNTIME/backlog/j10-backlog.md` (US-J10-00…12 au format méthodologie, flags QA-testable) + prompts prêts `us-j10-00/01/02.prompt.md` (phases 0–1, séquentiel) ; `J11-MEDIAS/` créé avec split en 2 US et owners détaillés (Q2) : US-J11-01 canal média BFF (`@13`+`@03`+`@02`) ∥ US-J11-02 front boutons/panels/voix (`@06`+`@14-designer-blur`+`@07`). Clôture J9 : prompt documentaliste prêt. | conforme | **PRÊT** — lancer `us-j10-00` (puis 01, 02 en séquentiel) ; lancer la session documentaliste `cloture-j9-documentaliste.prompt.md` en parallèle (docs seules) |
