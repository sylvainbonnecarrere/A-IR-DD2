# Erreur — backend ne démarre plus après `git pull` : `Cannot find module 'openai'`

**Statut :** RÉSOLU (procédure ci-dessous) — cause racine locale, **aucun bug de code**.
**Contexte :** main après merge PR #50 (US-SEC-04) / PR #51 (US-SEC-05), démarrage `cd backend && npm run dev` (tsx watch), Node 24.22.1.

## Symptôme

```
Error: Cannot find module 'openai'
Require stack: backend/src/services/llm/adapters/openai.adapter.ts → llmProviderRegistry.ts → credentialVault.service.ts → llm-credentials.routes.ts → server.ts
```

## Cause racine

Les PR #50/#51 ont ajouté les deps `openai@^7.65.0` et `@google/genai@^3.6.1` à `backend/package.json` (et le lockfile `backend/package-lock.json` est bien synchronisé — vérifié : `node_modules/openai` et `node_modules/@google/genai` présents dans le lock, aucune dep manquante). Mais le `node_modules` **local** n'a pas été réinstallé après le `git pull` → le module n'existe pas en local. La CI passe car elle fait `npm ci` à zéro à chaque run.

## Résolution (local)

```bash
node -v                 # doit afficher v24.22.1 (pinné .nvmrc/engines)
cd backend
npm ci                  # réinstalle proprement depuis le lockfile
# si npm < 11 (faux positif lockfile sous npm 10) : npx --yes npm@11 ci --no-audit --no-fund
npm run dev             # le backend redémarre
```

Vérifier aussi la racine si le front a changé de deps : `npm ci` à la racine.

## Prévention

Après chaque `git pull` qui touche `package.json` / `package-lock.json` (root ou `backend/`) → relancer `npm ci` dans le package concerné avant de démarrer. (Règle ajoutée dans `AGENTS.md` §Commandes.)
