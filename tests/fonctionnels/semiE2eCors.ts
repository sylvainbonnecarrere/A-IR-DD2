// Helper CORS pour les semi-E2E mockés (page.route sur le masque API).
//
// Lot L2 (JWT en cookie HttpOnly) : `withCredentials` (axios) et
// `credentials: 'include'` (fetch) rendent les requêtes API **credentialed**.
// En CORS credentialed, `Access-Control-Allow-Origin: '*'` est INTERDIT par le
// navigateur : il faut echo l'origin de la requête + `Access-Control-Allow-Credentials: true`,
// et répondre explicitement au preflight OPTIONS — sinon tout appel API échoue
// en semi-E2E mocké et l'app reste bloquée en chargement.

import type { Route } from '@playwright/test';

export function corsHeadersFor(route: Route): Record<string, string> {
  const origin = route.request().headers()['origin'];
  return {
    'access-control-allow-origin': origin ?? '*',
    'access-control-allow-credentials': 'true',
  };
}

// À appeler en PREMIÈRE ligne du handler de route API : répond au preflight OPTIONS (204).
export async function handleCorsPreflight(route: Route): Promise<boolean> {
  if (route.request().method() !== 'OPTIONS') return false;
  await route.fulfill({
    status: 204,
    headers: {
      ...corsHeadersFor(route),
      'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers':
        route.request().headers()['access-control-request-headers'] ?? 'content-type,authorization,x-robot-id',
      'access-control-max-age': '600',
    },
  });
  return true;
}

// Lot R1 (point 5-bis) : JWT factice NON signé avec sub = userId.
// Le front vérifie au restore (GET /api/auth/me) que sub(accessToken) === user.id ;
// les mocks /me doivent donc renvoyer un vrai JWT décodable, pas une chaîne opaque.
export function fakeAccessTokenFor(userId: string): string {
  const b64 = (value: unknown): string => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: userId, role: 'user', iat: 0, exp: 4_000_000_000 })}.fake-signature`;
}
