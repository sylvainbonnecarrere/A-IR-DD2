# J10-RUNTIME — Synthèse des insights et reste à faire (post #128, main `e5a9e2d`)

Insights J10 récoltés : `insight-00` à `insight-17` + audit externe + triage + correctif 13 — tous
évalués au §10 du backlog. Ce fichier = **ce qui reste à faire**, classé par **complexité /
faisabilité / ordre d'exécution** (demandé par l'opérateur le 2026-12-11 après merge #128).

## ✅ Ordre 1 — TERMINÉ : US-J10-22 livrée #130 (`a40c497`) — J10 clôturé côté code

| Item | Source | Complexité | Faisabilité | Notes |
|---|---|---|---|---|
| US-J10-22 : nettoyage en-tête Atelier/Supervision — retirer commandes V1 (`RunControls`/`Annuler`/`Relancer`/`Reset-relancer` de `WorkflowToolbar.tsx:266-330`), sélecteur de mode visible (Atelier/En direct/Historique) + bandeau, vocabulaire unique « Tester / Reprendre depuis l'échec / Rejouer à l'identique », Supervision = Pause/kill switch/Désactiver seulement | rapport archi/QA §B (B1-B3, vérifié) | moyenne (front + i18n) | haute | prompt `us-j10-22.prompt.md` à rédiger, branche `feat/j10-22`, après #128 |
| US-J10-22 : champs contrat optionnels C1 — `startNodeId`, `inputs: ArtifactRef[]`, `inputSource`, `enabled` (enabled/armed/breakpoint disjoints ; breakpoint exclu release+hash) | rapport §C (C1) | faible (additif, optionnel sans défaut zod — hash stable) | haute | même US |
| Rebrancher le scénario E2E 422 `WEB_FETCH_NOT_ALLOWED` **via HTTP réel** (handlers réels câblés depuis #128 — la note du Handoff US-J10-19 le demandait) | insight-10 (batterie E2E) + #128 | faible | haute | peut entrer dans US-J10-22 ou fix dédié |
| E2E réel web_fetch allowlisté (fetch in-process, IP épinglée) en CI | insight-17 C5 | moyenne (réseau CI) | moyenne | job dédié, domaine de test fixe |

## 🟠 Ordre 2 — Opérations (hors code, sur le poste local / staging)

| Item | Source | Complexité | Ordre |
|---|---|---|---|
| Installer le pare-feu egress sur l'hôte gateway **staging** : `sudo backend/docker/gateway-egress-setup.sh` puis `--check` (deux commandes séparées), restart gateway, rejouer QA L3 runbook §7, puis prod en fenêtre | runbook-j10-12-egress §3/§4/§7 | opérationnelle (root) | **avant tout rollout prod** |
| Onglet Security : dismisser les 3 faux positifs CodeQL (US-J10-04) + alertes Dependabot withdrawn (API 403 pour le token Vibe → action manuelle) | §10/§12 | faible | dès que possible |
| Checklist prod : MongoDB ≥ 7.0 (driver 7.9.1), `J10_WORKER_MODE=dedicated` + process `worker:j10` déployé, healthcheck = fraîcheur snapshot métriques < 15 min | runbook INFRA-MONGOOSE-9 + #125 | opérationnelle | avant rollout prod |

## 🟡 Ordre 3 — J11-MEDIAS (prochain jalon) — **tête de file : `armed` par trigger** (proposition Vibe `insight/insight-vibe-01-proposition-armed-triggers.md` : contrat déploiement + arm/disarm audité + scheduler + toggle Supervision, avec URL de test webhook §C2)

| Item | Source | Complexité | Faisabilité | Ordre |
|---|---|---|---|---|
| UI de nœud : activer/désactiver, épingler (pinned), point d'arrêt (breakpoint), URL de test webhook, choix live/pinned/injected | rapport §C2 → J11 | haute (UX + contrats) | haute (branchements existent : ArtifactRef, blocked/unblock/human-input, sous-graphe 1 nœud = startNodeId, tronquer le plan) | jalon J11, prompts à écrire (backlog j11-backlog.md) |
| J11-MEDIAS complet (médias) | j11-backlog.md | haute | haute | après J10-22 |

## 🟢 Ordre 4 — Durcissements différés (peuvent attendre)

| Item | Source | Complexité | Faisabilité | Ordre |
|---|---|---|---|---|
| Isolation egress **stricte par run** (chaînes iptables par IP source de conteneur au lieu de l'ipset partagé refcounté) — nécessite changement de protocole create/start du gateway | insight-16 (risque résiduel accepté) | moyenne/haute | moyenne (root, protocole) | après install staging stable |
| Majors deps à revue dédiée : **eslint 9→10** (migration config flat), **jsdom 26→27+ / jest 31** (node-domexception/whatwg-encoding dépréciés) | #127 (warnings restants) | moyenne | moyenne (risque régression) | jalon infra dédié, PAS dans J10/J11 |
| US-SEC post-J9 : `POST /api/llm-configs` refuse `apiKey` (chemin canonique credentials), CSP Report-Only → enforce, JWT localStorage → cookie HttpOnly | §12 | moyenne/haute (CSP enforce peut casser) | moyenne | planifié post-J10/J11 |
| Clôture documentaliste J9 | §12 | faible | haute | prompt prêt `cloture-j9-documentaliste.prompt.md` |
| Tri dependabot hebdo (règle : CI verte au head + lock dual-npm + audit 0) | règle §10 | faible | haute | continu |

## 📏 Règles transversales retenues des insights J10 (à propager partout)

Contrat = optionnel sans défaut zod (hash stable) · lease = contrat · standalone ≠ replica set →
validate-first · un résultat par tool call · fail re-dispatchés par le runner · tout `fs.*`
d'artefact via `resolveRunArtifactPath` · `// codeql[...]` ligne au-dessus · PR ready dès le 1er push,
jamais de push direct sur main · tests négatifs + relecture adverse non-auteur sur tout contrat ·
fail-closed en chaîne (allowlist vide → `none`, activation refusée 422) · intent-then-execute
(trace en 2 temps, jamais de fabrication) · snapshot figé à la création du run + révision serveur
(409) · IPs résolues/validées/épinglées (anti-rebinding) · dédup externe `runEffectIdempotencyKey` ·
picomatch/glob/… : audit à 0 via overrides, warnings dépréciés restants = majors documentés ·
pitèges tests (insight-17) : seeds en `beforeEach`, handlers de test doivent `record`,
`toolCallId` humain = ObjectId/UUID, `allowedHosts` propagé au job de reprise, messages d'erreur
concis (scan entropie = faux positifs possibles).
