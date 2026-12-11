/**
 * @file hooks/useJ10RuntimeEvents.ts
 * @description Abonnement temps réel `runtime:event` (US-J10-09 — ARC-1 #8) :
 *   - alimente `useJ10RunOverlayStore` via `applyEvent` (dé-dup `seq` côté store) ;
 *   - à la reconnexion socket, reconstitue les runs connus par `GET /api/j10/runs/:runId`
 *     (events séquencés `seq`, replay idempotent grâce au dé-dup) ;
 *   - gating backend-down : aucune requête tant que `isBackendDown()`.
 */

import { useEffect, useRef } from 'react';

import { webSocketService } from '../services/webSocketService';
import { j10RuntimeService } from '../services/j10RuntimeService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';
import { useJ10RunOverlayStore } from '../stores/useJ10RunOverlayStore';
import type { RuntimeEventEnvelope } from '../types/runtimeEvent.generated';

/**
 * Reconstitue un run après reconnexion : GET /api/j10/runs/:runId puis hydrateRun (seq dé-dup).
 * Ne fait AUCUNE requête si le backend est down ou si le run est inconnu du store.
 */
async function reconstituteRun(runId: string): Promise<void> {
  if (isBackendDown()) return;
  const result = await j10RuntimeService.getRun(runId);
  if (!result.ok) return;
  if (result.data.events && Array.isArray(result.data.events)) {
    useJ10RunOverlayStore.getState().hydrateRun(runId, result.data.events);
  }
}

export function useJ10RuntimeEvents(): void {
  const knownRunIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const handleRuntimeEvent = (raw: unknown) => {
      const event = raw as RuntimeEventEnvelope;
      // Defense en profondeur : le webSocketService valide déjà via runtimeEventGuard (fail-closed),
      // on re-vérifie la structure minimale avant de consommer.
      if (!event || typeof event !== 'object' || event.aggregateType !== 'run' || typeof event.aggregateId !== 'string') {
        return;
      }
      const applied = useJ10RunOverlayStore.getState().applyEvent(event);
      if (applied) {
        knownRunIdsRef.current.add(event.aggregateId);
      }
    };

    const handleConnectionState = (state: { isConnected?: boolean }) => {
      // Reconnexion : reconstituer tous les runs connus par seq (ARC-1 #8).
      if (state?.isConnected) {
        for (const runId of knownRunIdsRef.current) {
          void reconstituteRun(runId);
        }
      }
    };

    webSocketService.on('runtimeEvent', handleRuntimeEvent as never);
    webSocketService.on('connectionStateChanged', handleConnectionState as never);

    // Si le backend revient up, reconstituer aussi (la sonde reachability a pu manquer la reconnexion).
    const unsubscribeReachability = subscribeBackendReachability((reachable) => {
      if (reachable) {
        for (const runId of knownRunIdsRef.current) {
          void reconstituteRun(runId);
        }
      }
    });

    return () => {
      webSocketService.off('runtimeEvent', handleRuntimeEvent as never);
      webSocketService.off('connectionStateChanged', handleConnectionState as never);
      unsubscribeReachability();
    };
  }, []);

  // US-J10-10 : fallback REST — si le socket est down (mais le backend joignable),
  // poller `GET /api/j10/runs/:runId` pour le run actif et hydrater le store par
  // `seq` (dé-dup fail-closed côté store). Gated `isBackendDown()` : zéro requête
  // tant que le backend est down.
  useEffect(() => {
    const POLL_MS = 5_000;
    const timer = setInterval(() => {
      if (isBackendDown()) return;
      if (webSocketService.getConnectionState().isConnected) return;
      const runId = useJ10RunOverlayStore.getState().activeRunId;
      if (!runId) return;
      void reconstituteRun(runId);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, []);
}

export default useJ10RuntimeEvents;
