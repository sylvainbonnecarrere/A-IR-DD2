/**
 * Lot R1 (chantier point 5-bis) : décodage SANS vérification de signature du
 * payload d'un JWT. Usage unique : comparer l'identité (`sub`) d'un token avec
 * un `user.id` reçu du backend (couple `/api/auth/me`) — jamais pour faire
 * confiance au token (la vérification reste du ressort du backend).
 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) {
      return null;
    }
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** `sub` du token si décodable, sinon null. */
export function decodeJwtSub(token: string): string | null {
  const payload = decodeJwtPayload(token);
  return payload && typeof payload.sub === 'string' ? payload.sub : null;
}
