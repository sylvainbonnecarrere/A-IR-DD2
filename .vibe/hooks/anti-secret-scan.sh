#!/usr/bin/env bash
# anti-secret-scan.sh — hook Vibe (post_agent) pour A-IR-DD2
# Scanne les fichiers modifiés de la session (git diff vs HEAD, staged + unstaged)
# et échoue (exit 1) si un pattern de secret y est trouvé.
# Objectif: empêcher qu'une clé API (sk-..., AIza..., xai-..., ghp_...) ou une clé
# privée soit écrite dans le code source par un agent.
set -u

# Patterns de secrets (regex étendue). Les fixtures/tests factices sont exclus des chemins.
PATTERNS='sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|xai-[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{30,}|gho_[0-9A-Za-z]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'

# Fichiers modifiés vs HEAD (ajouts/modifs), hors tests/fixtures/mocks qui contiennent
# volontairement des clés factices.
FILES=$(git diff --name-only HEAD --diff-filter=AM 2>/dev/null; git diff --cached --name-only --diff-filter=AM 2>/dev/null | sort -u)
FILES=$(printf '%s\n' "$FILES" | grep -v -E '(^|/)(tests?|__tests__|fixtures?|mocks?|snapshots?)/|\.(test|spec|snap|fixture)\.|mocks?\.|fixtures?\.|\.env\.example$' | sort -u | grep -v '^$' || true)

if [ -z "$FILES" ]; then
  exit 0
fi

FOUND=0
while IFS= read -r f; do
  [ -f "$f" ] || continue
  if grep -nE "$PATTERNS" "$f" >/dev/null 2>&1; then
    echo "[anti-secret-scan] SECRET potentiel détecté dans $f :"
    grep -nE "$PATTERNS" "$f" | head -5 | sed -E 's/([A-Za-z0-9_-]{4})[A-Za-z0-9_-]{16,}/\1…/g'
    FOUND=1
  fi
done <<< "$FILES"

if [ "$FOUND" -eq 1 ]; then
  echo "[anti-secret-scan] ÉCHEC : retire/supprime ces secrets avant de continuer (jamais de secret dans le code, les logs, le bundle ou .env committé)."
  exit 1
fi

exit 0
