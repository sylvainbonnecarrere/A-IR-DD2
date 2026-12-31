# Prompt Vibe — Handoff dette deps `ws`/`js-yaml` : suite

> **PRÊT — à lancer après merge de la PR dette deps** (branche
> `vibe/j10-dette-deps-ws`, advisories ws + js-yaml corrigées, insight-54).
> **Agents :** @09 (verdict/merge), @04-cicd-installation si dette deps
> ultérieure, @02-sécurité pour suivi advisories.

## 0. État de départ

- **Advisories corrigées par override + update ciblé** : `ws` 8.23.1 →
  **8.23.2** (root + backend), `js-yaml` 4.3.2 → **4.3.3** et 3.15.2 →
  **3.15.3** (root, dans les ranges des dependants). Audits : **0 high /
  0 critical** root + backend, gate PASS, **allowlist intacte**.
- Voir `insight-54-dette-deps-ws-js-yaml.md` et
  `backlog/recommandations-dette-deps-2026-12-31.md`.

## 1. Mission immédiate après merge

1. `git fetch origin && git checkout main && git pull` ;
2. **Merger `origin/main` dans les branches de PR ouvertes** pour récupérer
   les locks corrigés et repasser les audits CI verts :
   - **PR #203** `vibe/j10-qa-tim-nodes-independance` (US-QA-TIM) ;
   - **PR #193** `vibe/j10-qa-429-save` (read-limiter + bouton S) ;
   - toute autre PR ouverte avec locks non rebasés.
   Procédure par branche : `git checkout <branche> && git merge origin/main` —
   en cas de conflit de lock, conserver les versions corrigées de cette PR
   (ws ≥ 8.23.2, js-yaml ≥ 4.3.3/3.15.3), puis push.
3. Vérifier que les audits CI des PR concernées repassent verts **sans
   allowlist**.

## 2. Dette restante (non urgente)

- **20 moderate (root) / 17 moderate (backend)** sous le seuil de la gate —
  dette deps ultérieure si souhaité (postcss-selector-parser, glob…).
- **Règle de pérennité** : ne pas figer `ws` (ou deps temps réel) en override
  exact sans revue trimestrielle — la famille d'advisories DoS `ws` est
  récurrente.
- Chantier sécurité suivant : point 5 **L1-L4/H6**
  (`us-j10-sec-l1-l4-h6-chantier-securite.prompt.md`), débloqué par la
  livraison US-QA-TIM (PR #203).

## 3. Livrables attendus

- Lignes §10 du backlog + TODO mis à jour avec n° de PR pour les rebasements.
- Insight §10 si un nouveau point est traité.
