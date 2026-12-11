/**
 * @file hooks/useRunReleaseSnapshot.ts
 * @description Historique d'un run (US-J10-09 — ARC-1 #26) : l'observation d'un run
 *   utilise EXACTEMENT la release portée par le run (`run.releaseId`) →
 *   `GET /api/j10/runs/:runId` puis `GET /api/j10/workflows/:workflowId/releases`,
 *   jamais le brouillon courant. Le snapshot rendu est celui de la release (read-only).
 *
 * Gating : backend down → zéro requête ; mode invité → aucun résultat.
 */

import { useEffect, useState } from 'react';

import { j10RuntimeService, type J10ReleaseSummary, type J10Result, type J10RunDetail } from '../services/j10RuntimeService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';
import { readStoredAuthDataForSession } from '../utils/authSessionService';

export interface RunReleaseSnapshot {
  run: J10RunDetail;
  /** Release exacte portée par le run (null si run interactif sur brouillon). */
  release: J10ReleaseSummary | null;
}

export type RunReleaseSnapshotState =
  { status: 'idle' } | { status: 'loading' } | { status: 'ready'; snapshot: RunReleaseSnapshot } | { status: 'error'; message: string };

export function useRunReleaseSnapshot(runId: string | null, workflowId: string | null): RunReleaseSnapshotState {
  const [state, setState] = useState<RunReleaseSnapshotState>({ status: 'idle' });

  useEffect(() => {
    if (!runId || !workflowId) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;

    const load = async () => {
      if (isBackendDown() || !readStoredAuthDataForSession()?.accessToken) {
        return;
      }
      setState({ status: 'loading' });
      const runResult = await j10RuntimeService.getRun(runId);
      if (!runResult.ok) {
        const failure = runResult as Extract<J10Result<J10RunDetail>, { ok: false }>;
        if (!cancelled) setState({ status: 'error', message: failure.message ?? failure.kind });
        return;
      }
      const run = runResult.data;
      // #26 : la release du run fait autorité — jamais le brouillon courant.
      const releaseId = run.releaseId ?? null;
      let release: J10ReleaseSummary | null = null;
      if (releaseId) {
        const releasesResult = await j10RuntimeService.listReleases(workflowId);
        if (releasesResult.ok) {
          release = releasesResult.data.releases.find((candidate) => candidate.releaseId === releaseId) ?? null;
        }
      }
      if (!cancelled) {
        setState({ status: 'ready', snapshot: { run, release } });
      }
    };

    void load();
    const unsubscribe = subscribeBackendReachability((reachable) => {
      if (reachable) void load();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [runId, workflowId]);

  return state;
}

export default useRunReleaseSnapshot;
