/**
 * L1-3b (chantier sécurité L1-L4/H6, 2026-12-31) : authentification des routes
 * endpoints locaux (`/api/local-llm/*`, `/api/lmstudio/*` — requireAuth).
 *
 * En mode `dedicated` (production, worker séparé), la variable
 * `LOCAL_ENDPOINTS_REQUIRE_AUTH=true` est **obligatoire** : le bootstrap
 * refuse de démarrer sinon (fail-closed). En mode `embedded` (dev), la variable
 * n'est pas exigée — l'auth requireAuth reste appliquée dans tous les modes.
 *
 * Fonction pure testable (env injectable), appelée au bootstrap de `server.ts`.
 */
import { resolveJ10WorkerMode } from './workerMode';

export function assertLocalEndpointsAuthEnv(env: NodeJS.ProcessEnv = process.env): void {
  const mode = resolveJ10WorkerMode(env);
  // Accès direct `env.LOCAL_ENDPOINTS_REQUIRE_AUTH` : la gate
  // `guard-env-example.mjs` (parité J10_* + LOCAL_ENDPOINTS_REQUIRE_AUTH)
  // impose sa documentation dans `backend/.env.example`.
  const required = env.LOCAL_ENDPOINTS_REQUIRE_AUTH?.trim().toLowerCase();
  if (mode === 'dedicated' && required !== 'true') {
    throw new Error(
      `LOCAL_ENDPOINTS_REQUIRE_AUTH=true est obligatoire en mode ${mode} ` +
        '(routes endpoints locaux authentifiées — lot L1 sécurité). ' +
        'Positionner la variable à true ou repasser en mode embedded.',
    );
  }
}
