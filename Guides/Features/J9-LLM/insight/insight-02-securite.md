# J9-LLM / insight-02 — Audit sandbox Docker US-J9-00 (réseau + isolation + limites HTTP + état mémoire)

Auteur : `02-securite` (lead) avec `03-backend` + `04-cicd-installation` — 2026-12-02, branche `feat/j9-llm-00`.

## 1. Politique réseau — stratégie PAR OUTIL (pas un flag global)

Nouveau module pur `backend/src/services/runtime/sandboxNetworkPolicy.ts` :

- `resolveSandboxNetworkPolicy({ networkMode, functionName, origin })` — deny-by-default :
  `none` sauf si `restricted` **et** l'outil natif a une allowlist d'egress déclarée.
  Seul `web_search_py` a une allowlist aujourd'hui (`NATIVE_TOOL_EGRESS_ALLOWLIST`, source =
  `WEB_SEARCH_ENGINE_VALUES` de `backend/src/schemas/web-search-params.schema.ts` :
  duckduckgo.com, bing.com, google.com, baidu.com, qwant.com).
- Un outil `restricted` sans allowlist connue (custom ou natif inconnu) retombe en `none`.
- `isEgressHostAllowed` (match par suffixe de domaine ; IP littérales et privées jamais autorisées),
  `isPrivateOrInternalAddress` (RFC1918, loopback, link-local 169.254/16 incl. métadonnées cloud,
  CGNAT 100.64/10, `localhost`, `.internal`, IPv6 ULA/link-local/loopback).

Application au lancement (`DockerSandboxRunner.buildDockerArgs`,
`backend/src/services/runtime/DockerSandboxRunner.ts:389-416`) :

| Politique | `--network` | DNS | Env conteneur |
|---|---|---|---|
| `none` (défaut) | `--network=none` | — | `SANDBOX_NETWORK_MODE=none` |
| `restricted` (outil avec allowlist) | `--network=bridge` | `--dns=1.1.1.1 --dns=8.8.8.8` (épinglés) | `SANDBOX_NETWORK_MODE=restricted` + `SANDBOX_EGRESS_ALLOWLIST=[...]` |

Le contrat d'exécution `none`/`restricted` (`userToolRun.contract.ts:36`) est inchangé — la
résolution se fait au moment du lancement, par outil.

## 2. Isolation conteneur — ce qui est appliqué (constats `fichier:ligne`)

`DockerSandboxRunner.ts:396-417` (exécution) et `:452-460` (check syntaxe) :

- `--cap-drop=ALL` (aucun cap ajouté — le gateway refuse tout `--cap-add`, voir §4) ;
- `--user=10001:10001` explicite (les images `backend/docker/runtime/{python,node}/Dockerfile`
  ont déjà `USER sandbox` uid 10001 — le flag est une défense en profondeur) ;
- `--read-only` + `--tmpfs /sandbox/tmp:size=64m,noexec,nosuid,nodev` ; seul le workspace
  persistant (`/persistent-workspace`) est monté rw, la racine native
  (`/opt/airdd2/backend-python`) est montée `readonly` ;
- `--security-opt no-new-privileges` ;
- limites : `--cpus=0.50`, `--pids-limit=128`, `--memory=<policySnapshot.maxMemoryMb>m`,
  timeout d'exécution `policySnapshot.timeoutSeconds` (défaut 15 s, min 1 s) + `docker kill` sur abort/timeout.

Garde-fou d'egress **in-container** (backstop applicatif), préfixé aux 3 wrappers
(`backend/src/services/runtime/runtimeWrappers.ts:18-136`) :

- Python (`buildEgressGuardPython`) : patch `socket.socket.connect` / `connect_ex` / `getaddrinfo`.
  L'allowlist est résolue en IPs au démarrage (`_EG_ALLOWED_IPS`, fail-closed) car la plupart des
  stacks résolvent avant `connect` ; les IP privées/littérales non allowlistées sont bloquées.
- Node (`buildEgressGuardNode`) : patch `net.Socket.prototype.connect` + warmup DNS
  (`_egGuardReady`, awaité avant le code utilisateur, `runtimeWrappers.ts:145`).
- Mode `none` : tout connect in-process est bloqué (backstop ; le filet principal reste
  `--network=none` au niveau noyau).

## 3. Preuves d'exécution (Docker Desktop local, images runtime du repo)

Commande (throwaway, `backend/` puis supprimée) : `npx tsx tmp-j9-00-proof.ts` exécutant
`DockerSandboxRunner` (spawn docker réel) — résultats obtenus :

1. `hello_test` (TS custom) en `none` → `success:true, output:{ok:true,...}, exitCode:0`.
2. `fetch('https://example.com')` en `none` → `blocked: "TypeError: fetch failed"` (egress coupé au noyau).
3. Outil `web_search_py` en `restricted` (python-custom, allowlist moteurs) →
   `duckduckgo.com: FETCHED 200`, `example.com: BLOCKED`, `169.254.169.254 (IP littérale): BLOCKED`,
   `127.0.0.1:3001 (privé): BLOCKED`.
4. Même sonde en Node (fetch/undici) en `restricted` → `duckduckgo.com: FETCHED 200`,
   `example.com` et IP littérale `169.254.169.254`: `BLOCKED`.
5. `web_search_py` en `python-native` (montage RO de `backend/python` + env allowlist) en
   `restricted` → `success:true` (stub courant), donc le chemin natif n'est pas cassé.

Non-régression : `npm run test:web-search-py` vert (5 suites backend / 21 tests + 2 suites front / 19 tests).

## 4. Gateway Docker (défense en profondeur du protocole socket)

`backend/src/services/runtime/DockerGatewayServer.ts` `isAllowedRuntime` (`:611-680`) :

- `--user` autorisé uniquement `10001:10001` / `10002:10002` (`:630,662`) ;
- `--dns` autorisé uniquement `1.1.1.1`, `8.8.8.8`, `9.9.9.9` (`:632,663`) ;
- `--env` : noms limités à une allowlist explicite (SANDBOX_*, PERSISTENT_WORKSPACE_*,
  PYTHONDONTWRITEBYTECODE, PYTHONUNBUFFERED, AIRDD2_NATIVE_ROOT) — bloque ex. `LD_PRELOAD` (`:634-648,677`) ;
- inchangé et toujours appliqués : `--network` ∈ {none, bridge}, `--cap-drop=ALL` seul,
  `--security-opt no-new-privileges` seul, tmpfs whitelist, workdir whitelist, mounts bind
  restreints aux racines hôte configurées (`/opt/airdd2/backend/python`,
  `/opt/airdd2/backend/storage/workspaces`, `DOCKER_GATEWAY_ALLOWED_BIND_ROOTS`), images
  runtime whitelistées, `--entrypoint` limité à `python3`, commandes `run` sans `-d`/`--restart`.

## 5. Limites HTTP par route (ex-50mb global)

`backend/src/server.ts:146-158` : parsers 50mb enregistrés AVANT le global sur les préfixes
`/api/media`, `/api/agent-instances`, `/api/workflows/:workflowId/instances` (uploads base64 :
`agent-instances.routes.ts` `POST /:id/journal`, `PUT /:id` — `dataBase64`/`imageBase64`) ;
global `express.json`/`urlencoded` à **1mb**. `grep "50mb"` hors ces préfixes → 0 hit global.
Test : `backend/src/__tests__/server-body-limits.test.ts` (413 à 2mb sur route générique,
pas de 413 à 2mb sur `/api/media` et `/api/agent-instances/.../journal` → 401 auth).

## 6. État mémoire — invariant « Mongo seul »

`backend/src/services/taskRuntimeInfra.service.ts` (`TaskLeaseService`/`TaskSchedulerService`/
`TaskQueueService`/`TaskWorkerService` en `new Map`) supprimé : code mort, seul consommateur
était son propre test `worker-lease.service.test.ts` (supprimé aussi ; référence retirée de
`test:j6:backend` dans `package.json`). Le lease effectif est `MongoRunLeaseService`
(`backend/src/services/runtime/MongoRunLeaseService.ts`). `grep "new Map"` sur ce fichier → 0.
J10-RUNTIME réutilisera les leases Mongo, pas de `Map`.

## 7. Chemins d'évasion revus — ce qui RESTE OUVERT (avec owner)

| # | Résiduel | Pourquoi | Owner | Piste |
|---|---|---|---|---|
| 1 | **Contournement in-process du garde-fou** : syscall brut (ctypes `libc.connect`, `process.binding`) qui échappe au patch Python/Node | le garde-fou est applicatif ; seule une barrière L3/L4 est absolue | `02-securite` | filtrage iptables côté hôte gateway (DOCKER-USER chain, allowlist IPs résolues) ou proxy d'egress dédié sur un réseau custom ; à brancher dans `airdd2-docker-gateway` (hôte) |
| 2 | **DNS rebinding** : un domaine allowlisté qui résoudrait vers une IP interne | le set d'IPs est figé au démarrage du conteneur | `02-securite` | idem 1 (résolution/filtrage au niveau réseau), ou épingler les IPs résolues au lancement |
| 3 | Mode `restricted` = `bridge` : le conteneur a un egress L3 vers tout, filtré seulement au niveau applicatif (garde-fou) | Docker CLI n'offre pas d'allowlist d'egress native par conteneur | `02-securite` + `04-cicd-installation` | réseau custom `internal` + proxy allowlist, ou règles iptables par conteneur côté gateway |
| 4 | Time-of-check sur la résolution DNS entre le warmup et le connect | TOCTOU applicatif | `02-securite` | couvert par 1/3 |
| 5 | Le check syntaxe Python (`--network=none`) n'embarque pas le garde-fou in-process | pas de code utilisateur exécuté, `--network=none` suffit | — | aucune action requise |

Note : `--cap-drop=ALL` + non-root + `no-new-privileges` + `--read-only` rendent les évasions
conteneur→hôte classiques (mount, mknod, setuid, /proc/sysrq, devices) bloquées ; le socket Unix
du gateway reste root:0660 (inchangé, hors scope de cette US).

## 8. Zero-secret

Aucun secret loggué/committé par ces changements ; `bash .vibe/hooks/anti-secret-scan.sh` exit 0 ;
gates J8-SEC tous PASS (voir backlog §US-J9-00 pour les commandes exactes).
