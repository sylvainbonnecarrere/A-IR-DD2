# Prompt Vibe — US-SEC-Annexe-A : correctif lecture zero-secret du transcript `GET /runs/:runId` (solution ①)

> **PRÊT — à lancer sur main post-#189 (`88c0aca`).** Branche `vibe/j10-sec-annexe-a-<suffix>`, worktree séparé.
> **Agents :** @03 (implémentation) + @02-sécurité (revue obligatoire avant merge) + @09 (verdict).
> **Priorité TODO @09 n°2** — à faire **avant J11** et avant toute exposition de la route.

## 0. Contexte et référentiels obligatoires

- **Contrat figé (amendé #177, ne pas modifier sauf écart justifié) :** `Guides/Features/J10-RUNTIME/US-AGENTS/CONTRAT-ZERO-SECRET-APERCU-IO.md` — plafonds **16 Ko absolu / 4 Ko par I/O / 512 car./champ / prof 5 / 50 clés/objet / 20 él./tableau**, caviardage denylist `RUNTIME_EVENT_SENSITIVE_KEYS` (substring case-insensitive) + scan secrets en valeur (`sk-…`, `Bearer`, PEM, `AKIA`, `ghp_`, `xox`, JWT, URLs `://user:pass@`) → `"[REDACTED]"` total, **ordre non négociable caviarder → tronquer → sérialiser** côté backend avant HTTP, **fail-closed** (`500 ZEROSECRET_PREVIEW_UNAVAILABLE`), taxonomie `ZEROSECRET_*` (logs = métadonnées seules, jamais la valeur), tests §3 bloquants (incl. test d'ordre).
- **Annexe A du contrat** (lignes 84-95) : `GET /api/j10/runs/:runId` (`backend/src/routes/j10WorkflowRuns.routes.ts:564`, transcript aplati ~:593-598 depuis `AgentTurnTrace.machineSnapshot.transcript`) sérialise le transcript **brut** — un transcript peut contenir des secrets en valeur (messages LLM, résultats `web_fetch`).
- **Sanitizer partagé existant (Jalon 4, #176) :** `backend/src/services/j10/zeroSecretSerializer.service.ts` — réutiliser tel quel, ne pas réimplémenter.
- Revue @02 de référence : `Guides/Features/J10-RUNTIME/REVUE-02-CONTRAT-P8.md` (amendements A1-A4 déjà intégrés).

## 1. Périmètre (solution ① uniquement — correctif lecture)

1. `GET /api/j10/runs/:runId` : le champ `transcript` de la réponse 200 passe par la fonction partagée de caviardage/troncature (mêmes plafonds, même ordre, fail-closed) **avant** `res.json`. Aucun transcript brut jamais sérialisé.
2. **Audit rapide** : grep toutes les sérialisations de `machineSnapshot.transcript` (ou `transcript`) dans `backend/src/routes/` — toute autre route j10 qui sérialise un transcript brut reçoit le même correctif dans cette PR ; sinon noter l'absence dans le rapport.
3. Ajouter le code de détection `ZEROSECRET_SOURCE_UNSANITIZED` (contrat annexe A point 4) : si une source non sanitizée alimentait une réponse, log structuré métadonnées seules. (Ne s'applique que si un tel chemin existe encore après le correctif — sinon documenter « aucun chemin restant » dans le rapport.)

## 2. Hors scope (ne pas toucher)

- Solution ② (sanitisation à l'écriture dans l'orchestrator avant persistance d'`AgentTurnTrace.machineSnapshot`) et solution ③ (centralisation globale `ZeroSecretSerializer` pour toutes les routes j10) : **chantier sécurité §4.3/§4.4/§4.9 acté par le propriétaire** — les signaler en recommandation §10, ne pas les implémenter.
- L'endpoint E13 `io-preview` (déjà conforme, ne pas toucher), les events (déjà sanitizés), tout changement de contrat (additif uniquement, champs optionnels SANS défaut zod — hash stable).
- L1-L4, H6, COM/MCP, J11, captures P4.

## 3. Tests bloquants (pattern §3 du contrat, backend Mongo)

- Transcript avec secret en valeur (`sk-…`, `Bearer …`, PEM, `AKIA…`, JWT, URL `user:pass@`) sous clé anodine → `"[REDACTED]"` total dans la réponse HTTP.
- Clés sensibles à tous niveaux (imbriquées) → caviardées.
- **Test d'ordre** : secret placé après la position de troncature → absent de la réponse + `truncated`/`originalSize`/`previewSize` présents.
- Plafonds respectés (16 Ko absolu total réponse transcript, 4 Ko par message, 512 car./champ, prof 5, 50 clés, 20 él./tableau).
- Ownership : 404 inexistant / 403 autre propriétaire (convention J10, anti-oracle).
- Non-régression anti-leak existante (suite zero-secret Jalon 4) toujours verte ; test que la réponse 200 sans secret reste inchangée (diff vide hors champ vide).
- Échec de sanitisation simulé → `500 ZEROSECRET_PREVIEW_UNAVAILABLE`, aucun payload brut.

## 4. Contraintes

- PR ready-for-review dès le 1er push ; CI verte au head avant merge (`gh pr checks`) ; prettier + Hygiene ratchet (0 warning) ; `tsc --noEmit` backend ; locks non touchés.
- Revue **@02-sécurité obligatoire** (commentaire demandé sur la PR) avant merge ; tout écart au contrat figé = amendement du contrat + test dans la même PR + revue @02.
- Zero-secret absolu (`AGENTS.md` §4) ; aucun affaiblissement des garde-fous existants ; caviardage serveur uniquement.
- Revue @09 (moi) : CI head + diff + insight §10 avant verdict.

## 5. Fin de livraison — OBLIGATOIRE

1. Fichier de recommandations : `Guides/Features/J10-RUNTIME/backlog/recommandations-annexe-a-<date>.md` (incluant le sort proposé pour ②/③).
2. ≥1 insight `Guides/Features/J10-RUNTIME/insight/insight-<n>-annexe-a-transcript-lecture.md` évalué au §10 du backlog (ligne ajoutée).
3. Prompt de handoff `backlog/prompts-vibe/<suite>.prompt.md` + ligne dans `prompts-vibe/README.md`.
4. Note dans l'annexe A du contrat : « solution ① livrée par PR #xxx (commit) » (docs-only, même PR acceptée).
