# Insight-16 — Egress sandbox durci L3/L4 côté hôte gateway (US-J10-12)

## Constat (source : J9-LLM/insight/insight-02-securite.md §risques 1–3)

Le garde-fou egress actuel est **applicatif in-container**
(`runtimeWrappers.ts`, allowlist résolue en IPs `_EG_ALLOWED_IPS`
fail-closed) et le mode `restricted` reste un `--network=bridge` : egress L3
vers tout, filtré seulement en applicatif. Trois risques : (1) contournement
in-process par syscall brut (ctypes/process.binding), (2) DNS rebinding,
(3) mode bridge = egress L3 ouvert.

## Choix : Option A — iptables/ip6tables + ipset par run (retenue)

**Pourquoi A et pas B (proxy egress sur réseau custom)** : la barrière noyau
est absolue contre le risque 1 (aucun syscall in-container ne peut la
contourner), elle fige les IPs résolues à la création du conteneur (risque 2 :
pas de re-résolution en vol), et elle ferme le trou du bridge (risque 3 :
drop par défaut). Le proxy (Option B) reste un composant réseau applicatif
supplémentaire à opérer et à mettre à l'échelle ; il est documenté comme
fallback portable si l'hôte ne permet pas iptables.

**Périmètre** : chaîne `AIRDD2-EGRESS` (v4) / `AIRDD2-EGRESS-V6` (v6) sautée
depuis `DOCKER-USER`, **scopée `-i docker0`** — seules les sandboxes
`restricted` utilisent le pont par défaut ; le réseau compose
`a-ir-dd2-network` (MongoDB) n'est pas touché.

**Mécanisme par run** : au lancement d'un conteneur `restricted`, le gateway
(`DockerGatewayServer` → `HostGatewayEgressFirewall`) résout l'allowlist du
run côté hôte, filtre toute IP privée/interne, écrit un fichier d'état
`/var/lib/airdd2/gateway-egress/<conteneur>.json` (fail-closed si
illisible) et pousse les IPs dans l'ipset `airdd2-egress-allowed`. À la
destruction du conteneur (fin du run ou `kill`), les IPs **non référencées
par un autre run** sont retirées (refcount via les fichiers d'état) et le
fichier supprimé — idempotent, pas de fuite de règles. Un sweep best-effort
au démarrage du gateway libère les entrées des conteneurs morts.

**Règles** (ordre) : drops explicites des plages privées (RFC1918, loopback,
link-local, CGNAT, 169.254/16 métadonnées, multicast + ULA/link-local v6) →
DNS épinglés 1.1.1.1/8.8.8.8 (UDP+TCP 53) → TCP 80,443 vers
`--match-set airdd2-egress-allowed dst` → LOG limité → **DROP** par défaut
sur docker0. Aucun ACCEPT dans la chaîne gérée.

## Fail-closed (testé unitairement)

- Allowlist vide/non résoluble ou firewall non configuré → le run
  `restricted` est **rétrogradé en `--network=none`** par le gateway avec un
  log explicite (`gateway egress L3 fail-closed`) — aucun egress possible.
- Fichier d'état illisible/invalide → `null` (fail-closed), aucune règle
  appliquée pour ce run.
- Gateway down → aucun conteneur sandbox ne démarre (design single-epoch
  existant, inchangé).
- Résolution DNS : IPs privées filtrées, plafond 64 IPs/run (anti-DoS),
  résolution figée à la création (anti-rebinding).

## Fichiers

- `backend/src/services/runtime/gatewayEgressFirewall.ts` — module pur
  (résolution fail-closed, spec golden des règles, fichiers par run, refcount,
  downgrade `none`) ;
- `backend/src/services/runtime/gatewayEgressFirewallHost.ts` — implémentation
  hôte (ipset CLI + state dir, I/O injectées) ;
- `backend/src/services/runtime/DockerGatewayServer.ts` — provision au
  lancement, downgrade fail-closed, release à la fin/au kill, sweep au boot ;
- `backend/src/services/runtime/dockerGatewayMain.ts` — câblage du firewall ;
- `backend/docker/gateway-egress-setup.sh` — install hôte **idempotent**
  (`install` / `--check` / `--remove` / `--self-test`), exécuté une fois par
  l'opérateur, jamais au boot d'un conteneur ;
- `scripts/ci/guard-gateway-egress.mjs` + job `j10-egress-sandbox-it` (ci.yml) ;
- runbook : `Guides/Features/J10-RUNTIME/runbook-j10-12-egress.md`.

## Tests

- Unitaires sans docker (26 tests) : résolution fail-closed, spec golden
  (déterministe, sans ACCEPT, ordre drops privés > DNS > ipset > DROP),
  fichiers par run (parse fail-closed), refcount, downgrade `none`, câblage
  serveur (provision/release, rétrogradation si provision échoue ou firewall
  absent).
- CI : job `j10-egress-sandbox-it` (unit + garde + `docker compose config`) ;
  les scénarios L3 réels sont des QA manuels sur l'hôte staging (runbook §7).

## Risques résiduels

- L'ipset est **partagé entre runs actifs** (refcounté) : un run pourrait
  joindre une IP allowlistée par un autre run actif. Accepté : les allowlists
  sont les moteurs du contrat (`web-search-params.schema.ts`), jamais de
  destinations internes (filtrées à la résolution). Isolation par run plus
  stricte = chaînes iptables par IP source de conteneur (nécessite un
  changement de protocole `create`/`start`) — piste US-J10-21+.
- LOG kernel limité à 10/min pour éviter le flood de logs.
- Rollback = `--remove` idempotent ; après rollback, `restricted` retombe en
  `none` fail-closed côté gateway.
