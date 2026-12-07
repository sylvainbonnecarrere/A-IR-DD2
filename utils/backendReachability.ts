/**
 * utils/backendReachability.ts
 *
 * QA 2026-12-07 (session longue) : quand le backend est injoignable (process down / restart) ou
 * la session expirée, chaque XHR/WS manquant produisait UNE erreur console navigateur — la cascade
 * observée dans `erreurs/2026-12-07-j9-waiting-console-error.md`. Ce module centralise l'état
 * « backend joignable » pour que les hooks/polls NE FASSENT PLUS de requête tant qu'il est down
 * (zéro requête = zéro erreur console), avec une sonde lente (1/60 s) pour détecter le retour.
 *
 * Contrat :
 * - `noteBackendNetworkError()` : appelé par l'intercepteur apiClient quand `error.response` est
 *   absent (pas de réponse HTTP = réseau/serveur down).
 * - `noteBackendResponse()` : appelé dès qu'une réponse HTTP (même 401/500) est reçue.
 * - `isBackendDown()` : état courant.
 * - `subscribeBackendReachability(cb)` : notifié à chaque transition (utile pour relancer polls/WS).
 */

export type BackendReachabilityListener = (reachable: boolean) => void;

let reachable = true;
let probeTimer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<BackendReachabilityListener>();

/** Sonde : une requête /api/health/ready toutes les 60 s tant que down (1 ligne console max/min). */
const PROBE_INTERVAL_MS = 60_000;
const PROBE_URL = '/api/health/ready';

function emit() {
  for (const listener of listeners) {
    try {
      listener(reachable);
    } catch {
      // un listener défaillant ne doit pas casser les autres
    }
  }
}

async function probe(fetchImpl: typeof fetch): Promise<void> {
  try {
    const response = await fetchImpl(PROBE_URL, { signal: AbortSignal.timeout(5_000) });
    if (response.ok) {
      noteBackendResponse();
    }
  } catch {
    // toujours down — on retentera à la prochaine période
  }
}

function ensureProbeRunning(): void {
  if (probeTimer || typeof window === 'undefined') {
    return;
  }
  probeTimer = setInterval(() => {
    void probe(fetch.bind(window));
  }, PROBE_INTERVAL_MS);
}

export function noteBackendNetworkError(): void {
  if (!reachable) {
    return;
  }
  reachable = false;
  ensureProbeRunning();
  emit();
}

export function noteBackendResponse(): void {
  if (reachable) {
    return;
  }
  reachable = true;
  if (probeTimer) {
    clearInterval(probeTimer);
    probeTimer = null;
  }
  emit();
}

export function isBackendDown(): boolean {
  return !reachable;
}

export function subscribeBackendReachability(listener: BackendReachabilityListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reset pour tests. */
export function __resetBackendReachabilityForTests(): void {
  reachable = true;
  if (probeTimer) {
    clearInterval(probeTimer);
    probeTimer = null;
  }
  listeners.clear();
}
