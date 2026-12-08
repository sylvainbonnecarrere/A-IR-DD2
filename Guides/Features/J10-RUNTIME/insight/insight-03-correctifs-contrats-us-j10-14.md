# insight-03 — US-J10-14 : correctifs contrats domaine US-J10-01 (audit externe 2026-12-08, §2) — 2026-12-08

Correctif de `insight/insight-audit-externe-j10-02-triage.md` §2 (7/7 points CONFIRMÉS en lecture).
Périmètre : `backend/src/domain/workflow/` uniquement — contrats **additifs**, `domain/` reste pur
(zéro DOM/Node, aucun nouvel import), `releaseHash.ts` réutilisé tel quel, hash de release **inchangé**
pour les snapshots existants (nouveaux champs optionnels sans défaut).

## §1 — Ce qui a été livré (7 correctifs)

| # | Défaut confirmé | Correctif livré |
|---|---|---|
| 1 | Blacklist de clés en sous-chaîne : `tokensIn` rejeté, `Bearer sk-…` dans une valeur passé | `WorkflowRunEventSchema` = **union discriminée sur `type`** (17 variantes, payloads stricts typés) + allowlist `RUN_EVENT_METRIC_KEYS` (`tokensIn/tokensOut/costUsd/…` dans le payload `llm:turn`) + **scan des valeurs string** (`RUN_EVENT_SENSITIVE_VALUE_PATTERNS` : `sk-…`, `Bearer …`, blocs `PRIVATE KEY`, `ghp_…`, `xox…` + haute entropie conservative ≥ 32 car., ≥ 4,5 bits/car., classes mixte min+maj+chiffre) → rejet « sensitive data » sur vrai positif uniquement |
| 2 | `buildDeploymentActivation` hardcodait `killSwitch: false` | L'activation **préserve** `killSwitch` ; reset uniquement via `clearKillSwitch(deployment, reason, {clearedBy, now})` qui exige une raison non vide et journalise (`KillSwitchClearance` : raison, auteur, date, `previousKillSwitch`) |
| 3 | Pas de `active→active` : swap impossible sans interrompre les triggers | Transition `active: […, 'active']` + `buildDeploymentReleaseSwap(deployment, release, {authorUserId, now})` : atomique, journalisée (`DeploymentReleaseSwap` : ancienne/nouvelle release, auteur, date), mêmes gardes qu'une activation (release publiable, pas de modèle local ARC-1 #9, même workflow, release différente), kill switch préservé. `buildDeploymentActivation` refuse toujours un déploiement déjà actif en pointant vers le swap |
| 4 | Arête vers nœud inexistant acceptée | `ReleaseSnapshotSchema.superRefine` + `validateReleaseSnapshotGraph` : `sourceNodeId`/`targetNodeId` doivent exister (rejet) ; nœuds isolés = **warning dans `release.validation.warnings`** (champ additif optionnel), rejetés seulement si `isolatedNodesPolicy: 'strict'` (champ optionnel sans défaut) |
| 5 | `origin: cron/webhook/event` + `mode: 'interactive'` accepté | Règle dans `WorkflowRunSchema.superRefine` : origines autonomes ⇒ `mode: 'production'` (message clair) |
| 6 | Tout nœud exigeait `prototypeId`+`prototypeVersion`+`llm` (triggers CRON/webhook non représentables) | Discriminateur `kind: 'agent'|'trigger'|'event'|'action'` (**optionnel sans défaut** : absent = `agent`, hash inchangé) ; `prototypeId/prototypeVersion/llm` requis **uniquement** pour `agent` et interdits sinon ; `trigger` porte `triggerKey` (requis) + `schedule` + `webhookSecretRef` (regex `vault://…` — jamais la valeur) ; `event`/`action` portent `eventKey`/`actionKey` |
| 7 | `worker_lost` terminal, reprise non documentée | Choix de design **conservé** (ne PAS rouvrir `worker_lost`) : documenté dans le contrat + `runEffectIdempotencyKey(runId, seq, effectKey)` + `planReplayFromTrace` — le retry rejoue la trace `seq` et **ne réexécute pas les effets dont la clé d'idempotence est déjà persistée** (test : double replay ⇒ 0 exécution) |

## §2 — Rétrocompatibilité prouvée par les tests

- 460 lignes de tests existants conservées et vertes (3 fixtures ajustées uniquement là où le
  contrat corrigé les rendait volontairement invalides : snapshot golden avec arête `node-1→node-2`
  complété par un nœud `kind: 'trigger'`).
- Test dédié : snapshot legacy sans `kind` ni nouveaux champs ⇒ `contentHash` identique, `kind` non
  injecté dans la sortie parsée (pas de défaut zod, donc pas de changement de hash).
- 13 nouveaux tests négatifs couvrent chaque correctif (origine autonome en interactif rejetée,
  `Bearer sk-…`/haute entropie rejetés, message long normal accepté, kill switch préservé + reset
  tracée/raison vide interdite, swap journalisé + 4 négatifs, arête pendante rejetée, nœud isolé
  warning vs strict, `webhookSecretRef` non-vault rejeté, replay idempotent).

## §3 — Leçons / règles

- **Ne jamais filtrer la sensibilité sur les clés seules** : une blacklist de clés à la fois trop
  large (`tokensIn`) et trop étroite (valeurs jamais scannées). Typage par union discriminée +
  scan des valeurs, seuil d'entropie conservateur pour éviter les faux positifs.
- **Un flag de sécurité (kill switch) ne se réinitialise jamais implicitement** : préservation par
  défaut + reset explicite journalisé avec raison obligatoire.
- **atomique ≠ désactiver-réactiver** : la transition `active→active` existe désormais mais passe
  exclusivement par une fonction dédiée qui journalise (from/to/auteur/date).
- **Hash inchangé = nouveaux champs optionnels SANS défaut zod** : un `.default()` injecterait la
  valeur dans le snapshot parsé et casserait le `contentHash` des releases existantes.
- Vérifié localement : `tsc --noEmit` backend 0 erreur, 178 tests domaine verts (15 suites,
  dont 42 sur `domain/workflow`), gate `guard-j10-terminology` PASS + self-test OK, prettier OK
  sur les 6 fichiers modifiés. CI à constater au head du PR avant « livré ».
