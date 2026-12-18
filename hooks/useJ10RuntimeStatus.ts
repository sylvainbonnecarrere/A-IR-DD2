/**
 * @file hooks/useJ10RuntimeStatus.ts
 * @description Polling du statut global du runtime J10 (US-EZIM-G1-04 — Gate 1) :
 *   `GET /api/j10/runtime/status` toutes les 30 s + au focus fenêtre + au retour
 *   du backend joignable. Singleton : plusieurs montages ne dupliquent pas les
 *   timers (module-level guard).
 */

import { useEffect } from 'react';

import { useJ10RuntimeStatusStore } from '../stores/useJ10RuntimeStatusStore';

import { subscribeBackendReachability } from '../utils/backendReachability';

export const J10_RUNTIME_STATUS_POLL_MS = 30_000;

let stopPolling: (() => void) | null = null;
let pollingConsumers = 0;

function startPolling(): () => void {
  const refresh = () => void useJ10RuntimeStatusStore.getState().refresh();

  refresh();
  const interval = setInterval(refresh, J10_RUNTIME_STATUS_POLL_MS);
  const onFocus = () => refresh();
  window.addEventListener('focus', onFocus);
  const unsubscribeReachability = subscribeBackendReachability((reachable) => {
    if (reachable) refresh();
  });

  return () => {
    clearInterval(interval);
    window.removeEventListener('focus', onFocus);
    unsubscribeReachability();
  };
}

/** Monte le polling singleton le temps de vie du composant appelant. */
export function useJ10RuntimeStatusPolling(): void {
  useEffect(() => {
    pollingConsumers += 1;
    if (!stopPolling) {
      stopPolling = startPolling();
    }
    return () => {
      pollingConsumers -= 1;
      if (pollingConsumers <= 0 && stopPolling) {
        stopPolling();
        stopPolling = null;
        pollingConsumers = 0;
      }
    };
  }, []);
}

export { useJ10RuntimeStatusStore };
