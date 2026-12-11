# Runbook US-J10-12 — Barrière egress L3/L4 côté hôte gateway (Option A)

Barrière noyau pour les conteneurs sandbox `airdd2-*` en mode `restricted` :
chaînes `AIRDD2-EGRESS` (v4) / `AIRDD2-EGRESS-V6` (v6) sautées depuis
`DOCKER-USER`, scopées à l'interface `docker0`, + ipset `airdd2-egress-allowed`
alimenté **par run** par le gateway au lancement du conteneur (IPs résolues
figées à la création — anti-DNS-rebinding) et retiré à la destruction.

## 1. Prérequis (hôte gateway)

- Hôte Linux avec `iptables`, `ip6tables`, `ipset` installés.
- Exécution en **root** (ou délégation via sudo/policykit) pour l'installation.
- Le gateway docker tourne sur l'hôte (`dockerGatewayMain`, socket Unix) — il
  applique/retire les entrées ipset par run via la CLI `ipset`.
- Le script d'installation **ne tourne JAMAIS au boot d'un conteneur** : il
  est exécuté une fois par l'opérateur (idempotent).

## 2. Choix d'architecture (Option A retenue)

- **Option A (retenue)** : règles iptables/ip6tables dans `DOCKER-USER` +
  ipset par run. Barrière noyau absolue (contre le contournement in-process
  du garde-fou applicatif, insight-02-securite §risque 1), anti-rebinding
  (IPs figées, risque 2), et `restricted` n'a plus un egress L3 vers tout
  (risque 3).
- **Option B (fallback portable)** : réseau custom sans route par défaut +
  proxy egress allowlist. Non retenue : ajoute un composant réseau
  supplémentaire à opérer ; à reconsidérer si l'hôte ne permet pas iptables.
- Périmètre : `docker0` uniquement. Le réseau compose `a-ir-dd2-network`
  (MongoDB) n'est pas concerné.

## 3. Installation (staging d'abord)

```bash
sudo backend/docker/gateway-egress-setup.sh          # install idempotent
sudo backend/docker/gateway-egress-setup.sh --check   # vérifie la conformité (exit 0)
```

Ordre des règles dans `AIRDD2-EGRESS` : drops explicites des plages privées
(RFC1918, loopback, link-local, CGNAT, métadonnées cloud, multicast, ULA,
link-local v6) → DNS épinglés (`1.1.1.1`, `8.8.8.8`, UDP+TCP 53) → allowlist
ipset (TCP 80,443 vers `--match-set airdd2-egress-allowed dst`) → LOG limité
(`airdd2-egress-drop`, 10/min) → **DROP** par défaut sur `docker0`.

Redémarrer le gateway pour le sweep des entrées orphelines :
`systemctl restart airdd2-docker-gateway` (sweep best-effort au démarrage).

## 4. Rollout

1. **Staging** : installer, vérifier `--check`, rejouer les QA §7, surveiller
   les logs kernel (`airdd2-egress-drop`) et les logs gateway
   (`gateway egress L3 fail-closed`).
2. **Prod** : idem, fenêtre de maintenance, gateway redémarré après install.
3. Rollback si régression : §6.

## 5. Vérification (commandes + résultats attendus)

| Commande | Résultat attendu |
|---|---|
| `sudo backend/docker/gateway-egress-setup.sh --check` | `CHECK OK`, exit 0 |
| `iptables -S AIRDD2-EGRESS` | drops privées, DNS, règle ipset, DROP final — AUCUN `ACCEPT` |
| `ipset list airdd2-egress-allowed` | set `hash:ip` existant ; membres = IPs des runs actifs uniquement |
| `ls /var/lib/airdd2/gateway-egress/` | un `<conteneur>.json` par run actif, aucun résidu |
| conteneur détruit | `ipset list` sans ses IPs (si non partagées), fichier supprimé |
| `SANDBOX_NETWORK_MODE=restricted` avec allowlist non résoluble | log `fail-closed`, conteneur lancé en `--network=none` |

## 6. Rollback (idempotent)

```bash
sudo backend/docker/gateway-egress-setup.sh --remove   # supprime sauts, chaînes, ipset
sudo backend/docker/gateway-egress-setup.sh --check      # exit 1 attendu ensuite (plus de barrière)
```

Après rollback, les runs `restricted` sont fail-closed rétrogradés en `none`
par le gateway (aucun egress), jusqu'à réinstallation.

## 7. QA manuels (DoD §8) — à exécuter sur l'hôte gateway de staging

| # | Scénario | Résultat attendu |
|---|---|---|
| 1 | Conteneur `none`, `curl https://example.com` | échec (egress coupé au noyau), log wrapper `blocked` |
| 2 | Conteneur `restricted` allowlist `bing.com` (outil natif), requête moteur | OK |
| 3 | Même conteneur, requête vers domaine hors allowlist | bloqué L3 (pas seulement applicatif) — log kernel `airdd2-egress-drop` |
| 4 | Requête vers IP privée littérale (ex. `169.254.169.254`) | bloqué |
| 5 | Conteneur détruit → règles L3 nettoyées | `iptables -S DOCKER-USER` sans résidu, `ipset list` sans les IPs du run, fichier d'état supprimé |
| 6 | Allowlist illisible au lancement (résolution vide) | conteneur en `none` (fail-closed), log gateway explicite |

## 8. Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `AIRDD2_GATEWAY_EGRESS_DIR` | `/var/lib/airdd2/gateway-egress` | répertoire des fichiers d'état par run |

Aucun secret en clair : le mécanisme n'utilise que des IPs publiques résolues.
