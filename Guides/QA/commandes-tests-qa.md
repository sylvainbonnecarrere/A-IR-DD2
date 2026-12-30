---
statut: vivant
propriétaire: @09
date: 2026-12-30
objet: commandes pour que la QA teste le livrable sur main (post Jalons 1–4)
---

# Commandes QA — tests du livrable (main, 2026-12-30)

## 0. Prérequis
- Node **24.22.1** (pinné), npm 10/11 (lock dual gate). MongoDB : le backend démarre son propre Mongo en mémoire de test ; pour un run manuel complet, Mongo ≥ 7.0 requis (sinon le runtime J10 est bloqué « Mongo < 7.0 » — comportement attendu, fail-closed).
- Déploiement local conforme : `git pull && npm ci` (front + `backend/`) — **jamais `npm install`** (lock = source de vérité). Vérif rapide : `npm run audit:gate` (doit dire PASS root + backend).

## 1. Lancer l'app en local
```bash
git checkout main && git pull --ff-only
npm ci && cd backend && npm ci && cd ..
npm run dev &          # front Vite : http://127.0.0.1:4000
cd backend && npm run dev   # backend : http://127.0.0.1:3001
```
## 2. Suites de tests à lancer (dans l'ordre)
```bash
npm test                       # front : jest composants (toutes suites)
cd backend && npx jest --runInBand   # backend (Mongo mémoire interne)
cd .. && npx playwright test tests/fonctionnels/*.semi-e2e.spec.ts   # semi-E2E navigateur (anti-leak)
```
Les specs E2E complètes (Phase 3, Gate 1 Parcours, Gate 2 Preuve, Jalon 2/3/4 WF-02…WF-12) tournent en CI à chaque PR — voir `gh pr checks`.

## 3. QA manuelle — parcours à vérifier (checklist)
1. Accueil → créer un workflow → carte : header **Atelier | Publication | Historique** ; bouton **S** (manuel/auto, toast) ; Publier → état/diode ; Désactiver ; Arrêt d'urgence **confiné** (plus sur les cartes Gestion, présent dans Monitoring Live).
2. **Monitoring Live** (BOS) : 2 onglets peuplés ; lien depuis le toast rouge runtime (WF-12).
3. Historique : dropdown, Snapshot en haut, origines published/manual/pre_restore, vN immuable, restore → pre_restore (WF-10).
4. TIM : Scheduling CRON-only (modales, last/next run lecture seule) ; Triggers webhooks-only (URL publique, jamais de secret) ; nodes TIM armé/désarmé (désarmé par défaut).
5. Supervision d'un run : release figée, I/O par node (aperçu caviardé, badge « expurgé »), attente humaine par stepId, replay à l'identique depuis release figée.
6. Zero-secret : aucun secret en localStorage/network/console ; CSP Report-Only (warning Monaco connu, documenté).

## 4. Signaler un bug
- Ouvrir une issue GitHub avec : branche/commit testé, étapes, HTTP codes, console navigateur (erreurs bloquantes), capture si UI.
- Ne pas signaler comme bug : le bandeau « Runtime bloqué — Mongo < 7.0 » (fail-closed attendu), le warning CSP Monaco (documenté US-SEC), le flake docker CI `airdd2-python-provisioning` (insight-27 A4).
