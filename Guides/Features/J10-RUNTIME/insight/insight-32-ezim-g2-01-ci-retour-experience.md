# Insight-32 — G2-01 : correction infra CI E2E (auth MongoDB + storage root) et recommandations

## Problème résolu

Les jobs E2E Playwright (`J10 E2E Playwright Phase 3`, `J10 E2E Gate 1 Parcours`) échouaient
en CI avec `[Migration 010] ERREUR: Authentication failed.` — `UserNotFound: Could not find
user "admin" for db "admin"`. Échec **pré-existant sur `main`**.

### Causes racines (2 bugs dans `playwright.j10e2e.config.ts`)

1. **URI MongoDB hardcodée avec credentials** : la config overridait `MONGODB_URI` avec
   `mongodb://admin:SecurePassword123!@127.0.0.1:27018/...?authSource=admin`, alors que les
   services MongoDB CI sont démarrés **sans `--auth`** et **sans user admin**.
2. **Storage root hardcodé chemin Windows** : la config overridait `J10_STORAGE_ROOT` avec
   `C:/tmp/j10-e2e-storage` (chemin Windows), alors que la CI fournit `/tmp/j10-gate1-storage`
   (chemin Linux créé par `mkdir -p`). Résultat : sonde `storageWritable=false` →
   `runtimeReady=false` → « preuve refusée en mode stub ».

### Fix appliqué

Priorité des variables d'env inversée pour respecter la CI :

```typescript
// Avant : URI hardcodée avec credentials, override systematic
const e2eMongoUri = process.env.J10_E2E_MONGODB_URI ?? 'mongodb://admin:SecurePassword123%21@...';

// Après : CI d'abord, défaut local sans credentials
const e2eMongoUri =
  process.env.MONGODB_URI ?? process.env.J10_E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27018/irdd-j10-e2e';
const e2eStorageRoot =
  process.env.J10_STORAGE_ROOT ?? process.env.J10_E2E_STORAGE_ROOT ?? 'C:/tmp/j10-e2e-storage';
```

Le mot de passe hardcodé a été **supprimé** (détecté Generic High Entropy Secret par GitGuardian).
Les credentials sont désormais fournis VIA ENV VARS uniquement.

### Résultat

- ✅ `J10 E2E Gate 1 Parcours` : **pass** (4m22s)
- ✅ `Backend Tests With Mongo` : pass
- ✅ `Hygiene Gate` : pass
- ⚠️ `J10 E2E Playwright Phase 3` : échecs fonctionnels restants (hors scope infra)
- ⚠️ `GitGuardian` : incident sur commit intermédiaire (mot de passe supprimé dans commit suivant)

## Anomalies fonctionnelles restantes (Phase 3 — hors scope infra)

Les tests Phase 3 échouent pour des raisons différentes de l'auth :

1. **Images Docker Python provisioning absentes** : `Unable to find image
   'airdd2-python-provisioning:3.12-ubuntu-noble' locally` — les tests qui exécutent des
   fonctions Python natif échouent car l'image Docker n'est pas disponible dans le runner CI.
2. **Runs bloqués en `running`** : `run ... toujours 'running' après 60000 ms` — les runs
   n'aboutissent pas car l'exécution des nœuds agent requiert les images Docker.
3. **Test `RUNTIME_NOT_WIRED`** : une spec attend 422 `RUNTIME_NOT_WIRED` à l'activation,
   mais le runtime EST câblé (`J10_EFFECT_HANDLERS=wired` dans la config E2E) → l'activation
   réussit (200) au lieu d'être refusée. Expectation de test incompatible avec l'env wired.

## Recommandations

### Court terme (cette PR)

- **GitGuardian** : le mot de passe existait sur `main` avant la PR. La PR le supprime, mais
  GitGuardian scanne l'historique des commits et flag le commit intermédiaire. Options :
  (a) squash/force-push pour nettoyer l'historique, (b) ignorer l'incident GitGuardian
  (le secret est supprimé dans l'état final), (c) ajouter un ignore `.gitguardian.yaml`.

### Moyen terme (hors G2-01)

1. **Images Docker CI** : soit pré builder les images `airdd2-python-provisioning` dans le
   runner CI, soit mocker le provisioning Python dans les tests E2E Phase 3.
2. **Specs E2E Phase 3** : revoir les expectations `RUNTIME_NOT_WIRED` — elles supposent un
   env stub mais tournent en env wired. Séparer les specs stub/wired.
3. **Pattern config Playwright** : appliquer la même revue aux autres configs (override
   systematic d'env vars avec des défauts hardcodés). Vérifier `playwright.config.ts` et
   `playwright.live.config.ts`.
4. **Secrets hardcodés** : scanner tout le repo pour d'autres credentials en dur
   (les fallbacks JWT/encryption `not-for-production` sont low-entropy mais à documenter).
