# ▶️ LOT L4 — pare-feu egress STAGING (OPS, pas de session Vibe)

**Chantier point 5 sécurité · lot L4 · exécuté par toi (ou @04-cicd-installation) directement en terminal sur le poste STAGING.** Aucun code, aucune PR.

## 0. Prérequis

- Poste **staging** (pas la prod) avec accès sudo.
- Repo à jour : `git checkout main && git pull --ff-only` (attendu : `f7c8900` ou plus récent).
- L1 livré (#205) : en mode `dedicated`, **`LOCAL_ENDPOINTS_REQUIRE_AUTH=true` doit être positionné dans l'env de prod/staging AVANT le prochain redémarrage** (fail-closed bootstrap exit 1 sinon — revue @02 #205).

## 1. Commandes (2 commandes séparées, dans l'ordre)

```bash
cd C:\AITest\A-IR-DD2\PersistAIRDD2   # ou le chemin du repo sur le poste staging
sudo backend/docker/gateway-egress-setup.sh          # 1. applique le pare-feu egress
sudo backend/docker/gateway-egress-setup.sh --check  # 2. vérifie (exit 0 attendu)
# puis restart du gateway, et rejouer le runbook QA L3 : Guides/50-operations/ (runbook INFRA, §7 QA L3)
```

## 2. Preuves à ramener (DoD §8, codes attendus)

- `gateway-egress-setup.sh --check` → exit 0, sortie listée.
- Rejeu QA L3 (runbook §7) : parcours E2E sur staging verts, **aucune erreur console navigateur**.
- Note d'ops : date, host, résultat — à coller dans le TODO (`J10-RUNTIME-reste-a-faire.md`, ligne L4) par @09 après retour.

## 3. Hors scope

Prod (Gate 3 ops prod séparé : Mongo ≥ 7.0, worker dédié, healthcheck < 15 min), tout changement de code.

## 4. Test local Docker Desktop / WSL2 (2026-12-31, @09) — Option A NON APPLICABLE en local

Constat : `docker version` → serveur `linux 29.10.1` via contexte `desktop-linux` (npipe) ; `wsl -l -v` → `docker-desktop` Running (WSL2) ;
`wsl -d docker-desktop -u root sh -c 'command -v iptables ip6tables ipset; ip link show docker0'` → aucun binaire trouvé + `ip: can't find device 'docker0'`.
La VM docker-desktop (LinuxKit) n'a ni pont `docker0` ni `iptables`/`ipset` : la barrière noyau Option A ne peut pas s'y installer — cas prévu par le runbook §2 (Option B fallback si l'hôte ne permet pas iptables).

Sécurité locale reste garantie par fail-closed : le gateway (processus Windows) ne trouve pas `ipset` → `ok:false` → tout run `restricted` est lancé en `--network=none` (aucun egress). Aucun trou.

Preuve que le script lui-même est valide (self-test pur bash, sans root — lancer dans Git Bash à la racine du repo) :

```bash
bash backend/docker/gateway-egress-setup.sh --self-test   # attendu : self-test OK (...), exit 0
```

**Exécuté 2026-12-31 (Git Bash, racine repo) : `self-test OK (airdd2-egress-allowed, AIRDD2-EGRESS, AIRDD2-EGRESS-V6, docker0)`, exit 0** — script validé, invariants de sécurité présents (drops privées, DNS épinglés, ipset, DROP final, aucun ACCEPT).

**Conclusion** : L4 s'exécute UNIQUEMENT sur l'hôte staging Linux réel (docker0 + root + ipset) avec les 2 commandes sudo de la §1. En local Docker Desktop : rien à installer, rien à faire.
