# Erreur — front : `Uncaught ReferenceError: process is not defined` (api.config.ts:18)

**Statut :** RÉSOLU sur `main` (fix + garde-fou CI contrôle 4).
**Contexte :** après merge PR #50/#51 (US-SEC-04/05) + `npm ci`, le backend démarre mais le front plante au chargement : `api.config.ts:18` → `process is not defined`.

## Symptôme

```
react-dom_client.js:15803 Download the React DevTools…
api.config.ts:18 Uncaught ReferenceError: process is not defined
```

## Cause racine

- `config/api.config.ts:18` et `services/localizationService.ts:20` avaient un **fallback `process.env.VITE_*`** (pattern CRA). Vite ne définit **pas** `process` dans le navigateur : tant que le bloc `define: { 'process.env.API_KEY': … }` existait dans `vite.config.ts`, l évaluateur trouvait `process.env` partiel ; US-SEC-01 (PR #46) a supprimé ce `define` (fuite de secret dans `dist/`) → le fallback `process.env.VITE_API_URL` est désormais évalué tel quel → ReferenceError quand `import.meta.env.VITE_API_URL` est absent.
- Le commentaire du fichier le disait déjà : « import.meta.env est le mécanisme natif Vite ; process.env.* non supporté » — le fallback était un reliquat.

## Résolution

- Fix : guard `typeof process !== 'undefined' ? process.env.VITE_* : undefined` (le fallback ne sert que sous Jest) dans `api.config.ts` et `localizationService.ts`. Règle : côté front, uniquement `import.meta.env.VITE_*`.
- Garde-fou : `scripts/ci/anti-secret-bundle.mjs` contrôle 4 — tout `process.env.X` côté front interdit hors `NODE_ENV` et hors guard `typeof process` (self-test 3b ajouté).

## Prévention

- Ne jamais référencer `process.env.*` côté front hors `NODE_ENV` (Vite ne fournit pas `process`). Le gate CI bloque désormais.
- Après un pull qui change `vite.config.ts`, re-vérifier le démarrage front (`npm run dev`).
