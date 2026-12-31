# Prompt Vibe — Handoff fin de chantier point 5 sécurité (après H6(c) #211 + L4)

> **PRÊT — à lancer après merge de la PR H6(c) #211 ET soldage de L4 (ops egress staging).**
> **Agents :** @02-sécurité (owner), @03-backend, @09-architecte-applicatif, @10-securite-audit, @09 (verdict).
> **Objectif :** revue groupée de fin de chantier + synthèse pour débloquer le chantier COM persistant / MCP (condition non négociable §4.3 du rapport d'audit).

## 0. État de départ (chantier point 5 soldé ou en cours de soldage)

Lots livrés et mergés : **L1** (#205, refus apiKey 422 + requireAuth routes locales + fail-closed bootstrap), **H6(a,b)** (#207, Web Fetch Tool non attribuée par défaut sans webSearchParams + 422 actionnable UI), **L3** (#208, CSP bloquante prod seule + Monaco ESM bundlé zéro CDN), **L2** (#209, JWT localStorage → cookie HttpOnly), **L3b** (#210, scoping connect-src schémas ws/wss loopback + gate CI), **H6(c)** (#211, garde-fou web_fetch scopé au graphe V2 câblé C1+C2).
**Restant :** **L4** (ops, hors PR code) : `sudo backend/docker/gateway-egress-setup.sh` puis `--check`, restart gateway, rejouer QA L3 runbook §7 sur staging.

## 1. Mission

1. **Revue groupée @02/@03/@10** de l'ensemble des lots L1–L4 + H6 (a,b,c) : conformité zero-secret absolu, non-régression des garde-fous, dette résiduelle.
2. **Synthèse de fin de chantier** : `Guides/Features/J10-RUNTIME/backlog/synthese-chantier-point5-securite-2026-12-31.md` (déjà amorcée) — état des lots, insights §10, points de vigilance staging (QA DoD §8 : CSP bloquante prod, connect-src, web_fetch runtime).
3. **Verdict de déblocage** : la condition §4.3 (« aucune US persistance backend COM / MCP tant que L1–L4 + H6 ne sont pas soldés et revus ») est-elle levée ? Si oui, proposer le cadrage du chantier COM/MCP (§4.3/§4.4/§4.9) à l'arbitrage propriétaire @09.
4. **QA staging DoD §8 restante** à planifier avec @09 : CSP bloquante prod (topologie serving frontend-dist), connect-src scopé (temps réel socket.io, SSE, LLM locaux localhost/127.0.0.1/[::1]), web_fetch publication + runtime.

## 2. Référentiels

- Prompt maître : `Guides/Features/J10-RUNTIME/backlog/prompts-vibe/us-j10-sec-l1-l4-h6-chantier-securite.prompt.md` (§4 fin de livraison).
- Rapport d'audit : `Guides/Features/J10-RUNTIME/backlog/j10-backlog-cloture-gains-faisabilite-partie1.md` (§4.3).
- Insights §10 : insight-55 (L1), 56 (H6 a,b), 57 (L3), 58 (L2), 59 (L3b), 60 (H6 c).
- TODO : `Guides/60-suivi/J10-RUNTIME-reste-a-faire.md`.

## 3. Contraintes

- Zero-secret absolu (AGENTS.md §4) ; CSP jamais affaiblie (jamais `'unsafe-eval'`) ; garde-fous jamais affaiblis (preuves par tests).
- Revue @02 (owner) + @10-securite-audit en fin de chantier ; tout écart = signalé, arbitrage @09.
- Merge uniquement sur autorisation explicite @09 (« Go pour N ») ; jamais de push direct sur main.
