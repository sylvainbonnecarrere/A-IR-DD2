/**
 * @file components/workflow/RunHistoryReleaseBadge.tsx
 * @description Badge d'historique de run (US-J10-09 — ARC-1 #26) : affiche la release
 *   EXACTE portée par le run (`run.releaseId` → snapshot de la release, jamais le
 *   brouillon courant). Rendu read-only, texte React échappé uniquement.
 */

import React, { memo } from 'react';

import { useRunReleaseSnapshot } from '../../hooks/useRunReleaseSnapshot';

interface RunHistoryReleaseBadgeProps {
  runId: string | null;
  workflowId: string | null;
}

const RunHistoryReleaseBadge: React.FC<RunHistoryReleaseBadgeProps> = ({ runId, workflowId }) => {
  const state = useRunReleaseSnapshot(runId, workflowId);

  if (state.status !== 'ready') {
    return null;
  }

  const { release } = state.snapshot;
  if (!release) {
    return (
      <span
        data-testid="run-history-release-badge"
        className="inline-block rounded-full border border-slate-400/40 bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300"
      >
        Run interactif (brouillon)
      </span>
    );
  }

  return (
    <span
      data-testid="run-history-release-badge"
      className="inline-block rounded-full border border-cyan-400/40 bg-cyan-950/70 px-2 py-0.5 text-[10px] text-cyan-200"
    >
      Release v{String(release.version)} — snapshot du run ({release.contentHash.slice(0, 8)}…)
    </span>
  );
};

export default memo(RunHistoryReleaseBadge);
