# Insight Vibe-01 — Proposition d'évolution (écrite par la revue Vibe à la clôture de J10, 2026-12-11, main `a40c497`)

## Proposition : modéliser `armed` comme état de premier ordre, **par trigger, au niveau du déploiement**

### Constat (rapport archi/QA §C1, non livré volontairement par US-J10-22)

Trois notions coexistent maintenant dans le code : `enabled` (conception, dans la release — livré
#130), `armed` (exécution : un trigger est à l'écoute — aujourd'hui implicite via
`deployment.status === 'active'` + kill switch global, US-J10-08), et `breakpoint` (Atelier seul,
exclu du hash). **`armed` n'existe pas comme tel** : impossible de couper UN seul trigger (un
CRON, un webhook) sans kill switch global ni redéploiement.

### Proposition concrète

- Contrat déploiement (additif, optionnel sans défaut zod — hash stable) :
  `WorkflowDeployment.triggers: Record<triggerKey, { armed: boolean }>` (défaut `armed: true`
  côté lecture pour compatibilité avec les déploiements existants).
- API : `POST /api/j10/workflows/:id/deployments/triggers/:triggerKey/arm|disarm` → 200, journalisé
  dans `WorkflowDeploymentAudit` (append-only, comme kill switch) ; 404 trigger inconnu, 409 si
  déploiement inactif.
- Scheduler (US-J10-08) : check `armed` **par trigger** avant le tir → skip + événement/audit
  `trigger_disarmed` (pas d'erreur, pas de circuit breaker).
- Webhooks : idem au niveau de la route webhook (409 `TRIGGER_DISARMED` explicite plutôt que
  `TRIGGERS_DISABLED` global).
- UI Supervision (#130) : bascule par trigger dans le panneau de supervision (liste des triggers du
  déploiement avec état armed + dernier tir).

### Pourquoi c'est le bon moment

- Le rapport archi §C1 le demandait explicitement ("armed : c'est de l'exécution, au niveau du
  déploiement, par trigger") ; US-J10-22 a livré `enabled` (conception) mais a laissé `armed` de
  côté volontairement.
- Se marie naturellement avec l'URL de test webhook distincte (§C2, n8n-style) : armer le trigger de
  test séparément du trigger de prod, HMAC/idempotence séparés.
- Faible risque : lecture par défaut `armed: true` = comportement actuel ; aucune migration de données
  (champ optionnel), juste un index si listing fréquent.

### Complexité / faisabilité / ordre

- Complexité : **moyenne** (contrat + 2 routes + scheduler + audit + UI toggle + tests négatifs).
- Faisabilité : **haute** — toutes les briques existent (audit append-only, scheduler Mongo, store
  déploiement, panneau Supervision #130).
- Ordre proposé : **première US de J11-MEDIAS** (ou US-J10-23 si on veut finir J10 proprement avant
  J11), avec dans le même lot : URL de test webhook distincte (§C2) et **isolation egress stricte
  par run** (résiduel accepté insight-16 : chaînes iptables par IP source conteneur au lieu de l'ipset
  partagé refcounté).

### Risques à mitiger

- Race activation/désarmement : claim atomique côté scheduler (déjà le pattern lease) + audit.
- Ne JAMAIS rendre `armed` muet : chaque désarmement est audité et visible en Supervision.
- Contrat : toujours optionnel sans défaut zod (hash stable des releases/déploiements existants).

## Autres évolutions suggérées (backlog, ordre après `armed`)

1. **Timeline run en Supervision** : vue chronologique seq/événements par nœud (les données existent
   dans `workflow_run_events` + trace) — purement front + une route whitelist déjà existante.
2. **Dry-run d'un trigger de production** : tir de test d'un CRON/webhook sans effet de bord prod
   (marqué `mode: 'dry_run'`, jamais compté dans le circuit breaker) — s'appuie sur `armed` + URL de
   test.
3. Majors deps (eslint 10, jest 31/jsdom 27+) — jalon infra dédié, hors J10/J11.
