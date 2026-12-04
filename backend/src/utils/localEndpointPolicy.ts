import { isAllowedLocalHostname, validateLocalEndpointUrl } from '../services/urlValidator';

/**
 * US-J9-19 (option A, 2026-12-04) — politique « endpoints locaux » côté serveur,
 * miroir de `utils/localEndpointValidation.ts` (front) via les helpers partagés
 * de `services/urlValidator.ts` : loopback + IP littérales privées/loopback
 * (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, ::1, fc00::/7, fe80::/10)
 * + hostnames de l'allowlist serveur `LOCAL_ENDPOINT_ALLOWED_HOSTS` (documentée
 * dans backend/.env.example — jamais un secret) + `host.docker.internal`
 * (backend uniquement). Parsing strict : formes déguisées refusées. Les IP
 * PUBLIQUES restent refusées (SSRF externe bloquée).
 */

export { isAllowedLocalHostname };

export function isAllowedLocalEndpoint(endpoint: string): boolean {
  // Politique stricte partagée (schéma http(s), aucun credential, port
  // explicite requis, hôte local littéral/allowlist uniquement).
  if (!validateLocalEndpointUrl(endpoint).valid) {
    return false;
  }

  try {
    const url = new URL(endpoint);

    if (url.search || url.hash) {
      return false;
    }

    if (url.pathname && url.pathname !== '/') {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export const LOCAL_ENDPOINT_POLICY_ERROR =
  'Only localhost, loopback, private/link-local IP literals, Docker host, or allowlisted hostnames (LOCAL_ENDPOINT_ALLOWED_HOSTS) are allowed for local LLM access.';
