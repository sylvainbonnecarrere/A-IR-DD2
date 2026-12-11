#!/usr/bin/env bash
# gateway-egress-setup.sh — US-J10-12 (Option A) : barrière egress L3/L4 côté
# hôte gateway pour les conteneurs sandbox `airdd2-*` en mode `restricted`.
#
#   - chaîne dédiée AIRDD2-EGRESS (v4) / AIRDD2-EGRESS-V6 (v6), sautée depuis
#     DOCKER-USER, SCOPÉE à l'interface docker0 (pont par défaut = sandboxes
#     uniquement ; le réseau compose a-ir-dd2-network de MongoDB n'est pas
#     touché) ;
#   - ipset `airdd2-egress-allowed` (hash:ip) alimenté PAR RUN par le gateway
#     au lancement du conteneur (IPs résolues figées, anti-DNS-rebinding) et
#     retiré à la destruction (refcount via fichiers d'état) ;
#   - drop par défaut sur docker0 + blocage explicite des plages privées.
#
# Installation UNE FOIS par l'opérateur sur l'hôte gateway (jamais au boot d'un
# conteneur) : voir Guides/Features/J10-RUNTIME/runbook-j10-12-egress.md.
#
# Usage :
#   sudo ./gateway-egress-setup.sh             # installe (idempotent)
#   sudo ./gateway-egress-setup.sh --check     # vérifie l'état, exit 0 si conforme
#   sudo ./gateway-egress-setup.sh --remove    # rollback idempotent
#   ./gateway-egress-setup.sh --self-test       # test à sec (pas besoin de root) : exit 0 si OK, 1 sinon
#
# Constantes en parité avec backend/src/services/runtime/gatewayEgressFirewall.ts
# (garde CI scripts/ci/guard-gateway-egress.mjs).

set -euo pipefail

IPSET_NAME="airdd2-egress-allowed"
CHAIN_V4="AIRDD2-EGRESS"
CHAIN_V6="AIRDD2-EGRESS-V6"
BRIDGE_IFACE="docker0"
DNS_SERVERS="1.1.1.1 8.8.8.8"
EGRESS_PORTS="80,443"
MAXELEM="4096"

BLOCKED_V4="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/4"
BLOCKED_V6="::/128 ::1/128 fc00::/7 fe80::/10 ff00::/8"

# Rend la liste des règles v4 appliquées dans la chaîne (ordre déterministe) :
# drops privées > DNS épinglés > allowlist ipset > log limité > drop défaut.
render_rules_v4() {
  for cidr in ${BLOCKED_V4}; do
    echo "-i ${BRIDGE_IFACE} -d ${cidr} -j DROP"
  done
  for dns in ${DNS_SERVERS}; do
    echo "-i ${BRIDGE_IFACE} -p udp -d ${dns} --dport 53 -j RETURN"
    echo "-i ${BRIDGE_IFACE} -p tcp -d ${dns} --dport 53 -j RETURN"
  done
  echo "-i ${BRIDGE_IFACE} -p tcp -m multiport --dports ${EGRESS_PORTS} -m set --match-set ${IPSET_NAME} dst -j RETURN"
  echo "-i ${BRIDGE_IFACE} -m limit --limit 10/min -j LOG --log-prefix \"airdd2-egress-drop \" --log-level 4"
  echo "-i ${BRIDGE_IFACE} -j DROP"
}

render_rules_v6() {
  for cidr in ${BLOCKED_V6}; do
    echo "-i ${BRIDGE_IFACE} -d ${cidr} -j DROP"
  done
  echo "-i ${BRIDGE_IFACE} -j DROP"
}

# --self-test : vérifie sans root que le rendu est déterministe (idempotence du
# spec : appliquer 2x = même état) et que les invariants de sécurité sont là.
self_test() {
  local a b
  a="$(render_rules_v4; render_rules_v6)"
  b="$(render_rules_v4; render_rules_v6)"
  if [[ "${a}" != "${b}" ]]; then
    echo "self-test FAIL: rendu non déterministe" >&2
    exit 1
  fi
  local expected=(
    "--match-set ${IPSET_NAME} dst"
    "-d 10.0.0.0/8 -j DROP"
    "-d 172.16.0.0/12 -j DROP"
    "-d 192.168.0.0/16 -j DROP"
    "-d 127.0.0.0/8 -j DROP"
    "-d 169.254.0.0/16 -j DROP"
    "-d 100.64.0.0/10 -j DROP"
    "-d 1.1.1.1 --dport 53 -j RETURN"
    "-d 8.8.8.8 --dport 53 -j RETURN"
    "-i ${BRIDGE_IFACE} -j DROP"
    "fc00::/7"
    "fe80::/10"
  )
  for token in "${expected[@]}"; do
    if ! grep -qF -- "${token}" <<<"${a}"; then
      echo "self-test FAIL: invariant manquant: ${token}" >&2
      exit 1
    fi
  done
  if grep -q -- "-j ACCEPT" <<<"${a}"; then
    echo "self-test FAIL: un ACCEPT inattendu dans le spec egress" >&2
    exit 1
  fi
  echo "self-test OK (${IPSET_NAME}, ${CHAIN_V4}, ${CHAIN_V6}, ${BRIDGE_IFACE})"
}

require_root() {
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "FAIL: ${1} requiert root (iptables/ipset côté hôte gateway)" >&2
    exit 1
  fi
}

require_tools() {
  for bin in iptables ip6tables ipset; do
    if ! command -v "${bin}" >/dev/null 2>&1; then
      echo "FAIL: binaire manquant: ${bin}" >&2
      exit 1
    fi
  done
}

# Applique une règle si absente (idempotent) : table, chaîne, règle.
ensure_rule() {
  local bin="$1" table="$2" chain="$3"
  shift 3
  "${bin}" -t "${table}" -C "${chain}" "$@" 2>/dev/null || "${bin}" -t "${table}" -A "${chain}" "$@"
}

install_rules() {
  local bin="$1" table="$2" chain="$3" jump_chain="$4"
  shift 4
  # Chaîne dédiée + saut unique depuis DOCKER-USER.
  "${bin}" -t "${table}" -N "${chain}" 2>/dev/null || true
  ensure_rule "${bin}" "${table}" "${jump_chain}" -j "${chain}"
  # Règles de la chaîne, dans l'ordre du spec (réapplication idempotente :
  # on ne touche qu'aux règles gérées par ce script, taguées en tête de chaîne).
  local i=0
  while IFS= read -r rule; do
    i=$((i + 1))
    ensure_rule "${bin}" "${table}" "${chain}" ${rule}
  done < <("$@")
}

do_install() {
  require_root "install"
  require_tools
  # ipset persistant en session (recréé à chaque boot hôte par ce script).
  ipset create "${IPSET_NAME}" hash:ip maxelem "${MAXELEM}" -exist
  install_rules iptables filter "${CHAIN_V4}" DOCKER-USER render_rules_v4
  install_rules ip6tables filter "${CHAIN_V6}" DOCKER-USER render_rules_v6
  echo "OK: barrière egress L3/L4 installée (${CHAIN_V4}/${CHAIN_V6} depuis DOCKER-USER, ipset ${IPSET_NAME})"
  echo "    périmètre: interface ${BRIDGE_IFACE} uniquement (sandboxes), drop par défaut + ipset par run."
}

do_check() {
  require_root "--check"
  require_tools
  local fail=0
  ipset list "${IPSET_NAME}" >/dev/null 2>&1 || { echo "FAIL: ipset ${IPSET_NAME} absent"; fail=1; }
  for spec in "iptables filter DOCKER-USER -j ${CHAIN_V4}" "ip6tables filter DOCKER-USER -j ${CHAIN_V6}"; do
    read -r bin table jump_chain rule <<<"${spec}"
    "${bin}" -t "${table}" -C ${jump_chain} ${rule} 2>/dev/null || { echo "FAIL: saut manquant: ${spec}"; fail=1; }
  done
  while IFS= read -r rule; do
    iptables -t filter -C "${CHAIN_V4}" ${rule} 2>/dev/null || { echo "FAIL: règle v4 manquante: ${rule}"; fail=1; }
  done < <(render_rules_v4)
  while IFS= read -r rule; do
    ip6tables -t filter -C "${CHAIN_V6}" ${rule} 2>/dev/null || { echo "FAIL: règle v6 manquante: ${rule}"; fail=1; }
  done < <(render_rules_v6)
  if [[ "${fail}" -ne 0 ]]; then
    echo "CHECK FAIL: drift détecté (relisser: sudo $0)" >&2
    exit 1
  fi
  echo "CHECK OK: barrière egress L3/L4 conforme"
}

do_remove() {
  require_root "--remove"
  command -v iptables >/dev/null 2>&1 || { echo "OK: rien à retirer (iptables absent)"; exit 0; }
  iptables -t filter -D DOCKER-USER -j "${CHAIN_V4}" 2>/dev/null || true
  ip6tables -t filter -D DOCKER-USER -j "${CHAIN_V6}" 2>/dev/null || true
  iptables -t filter -F "${CHAIN_V4}" 2>/dev/null || true
  ip6tables -t filter -F "${CHAIN_V6}" 2>/dev/null || true
  iptables -t filter -X "${CHAIN_V4}" 2>/dev/null || true
  ip6tables -t filter -X "${CHAIN_V6}" 2>/dev/null || true
  ipset destroy "${IPSET_NAME}" 2>/dev/null || true
  echo "OK: barrière egress L3/L4 retirée (rollback idempotent)"
}

case "${1:-install}" in
  install) do_install ;;
  --check) do_check ;;
  --remove) do_remove ;;
  --self-test) self_test ;;
  -h|--help)
    sed -n '2,20p' "$0"
    ;;
  *)
    echo "Usage: $0 [install|--check|--remove|--self-test]" >&2
    exit 2
    ;;
esac
