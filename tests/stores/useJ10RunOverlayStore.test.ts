import { useJ10RunOverlayStore, getNodeOverlayState } from '../../stores/useJ10RunOverlayStore';
import type { RuntimeEventEnvelope } from '../../types/runtimeEvent.generated';

const WORKSPACE_ID = '507f1f77bcf86cd799439011';

const runEvent = (
  runId: string,
  seq: number,
  payload: Record<string, unknown>,
  type: RuntimeEventEnvelope['type'] = 'run:progressed',
): RuntimeEventEnvelope => ({
  id: `evt-${runId}-${seq}`,
  type,
  version: 1,
  aggregateType: 'run',
  aggregateId: runId,
  workspaceId: WORKSPACE_ID,
  occurredAt: '2026-12-10T00:00:00.000Z',
  payload: { seq, ...payload },
});

describe('useJ10RunOverlayStore (US-J10-09 — overlay keyed runId+nodeId, dé-dup seq)', () => {
  beforeEach(() => {
    useJ10RunOverlayStore.getState().resetAll();
  });

  it('applique un run:progressed et expose le statut du nœud par nodeId', () => {
    const applied = useJ10RunOverlayStore
      .getState()
      .applyEvent(runEvent('run-1', 1, { nodeId: 'node-a', status: 'running', stage: 'llm-turn' }));
    expect(applied).toBe(true);
    expect(getNodeOverlayState('run-1', 'node-a')).toEqual({
      status: 'running',
      stage: 'llm-turn',
      errorCode: null,
      message: null,
      lastSeq: 1,
    });
  });

  it('dé-dup par seq : un event avec seq <= lastSeq est ignoré (rejeu socket)', () => {
    useJ10RunOverlayStore.getState().applyEvent(runEvent('run-1', 5, { nodeId: 'node-a', status: 'running' }));
    const replayed = useJ10RunOverlayStore.getState().applyEvent(runEvent('run-1', 5, { nodeId: 'node-a', status: 'completed' }));
    const older = useJ10RunOverlayStore.getState().applyEvent(runEvent('run-1', 3, { nodeId: 'node-a', status: 'failed' }));
    expect(replayed).toBe(false);
    expect(older).toBe(false);
    expect(getNodeOverlayState('run-1', 'node-a')?.status).toBe('running');
    expect(getNodeOverlayState('run-1', 'node-a')?.lastSeq).toBe(5);
  });

  it('ignore les events sans seq valide ou non-run', () => {
    expect(useJ10RunOverlayStore.getState().applyEvent(runEvent('run-1', Number.NaN as unknown as number, { nodeId: 'n' }))).toBe(false);
    const taskEvent: RuntimeEventEnvelope = { ...runEvent('task-1', 1, { status: 'running' }), aggregateType: 'task' };
    expect(useJ10RunOverlayStore.getState().applyEvent(taskEvent)).toBe(false);
  });

  it('hydrateRun reconstitue par seq et est idempotent (reconnexion socket)', () => {
    const events = [
      { seq: 1, type: 'run:started', payload: { seq: 1, status: 'running' } },
      { seq: 2, type: 'run:progressed', payload: { seq: 2, nodeId: 'node-a', status: 'running', stage: 'tool' } },
      { seq: 3, type: 'run:completed', payload: { seq: 3, status: 'completed' } },
    ];
    const applied = useJ10RunOverlayStore.getState().hydrateRun('run-9', events);
    expect(applied).toBe(3);
    expect(getNodeOverlayState('run-9', 'node-a')).toEqual({
      status: 'running',
      stage: 'tool',
      errorCode: null,
      message: null,
      lastSeq: 2,
    });
    // Re-hydratation (2e reconnexion) : aucun event réappliqué.
    const reapplied = useJ10RunOverlayStore.getState().hydrateRun('run-9', events);
    expect(reapplied).toBe(0);
    // Un event socket arrivé entre-temps avec seq 4 est accepté, seq 2 ignoré.
    expect(useJ10RunOverlayStore.getState().applyEvent(runEvent('run-9', 4, { status: 'failed' }))).toBe(true);
    expect(useJ10RunOverlayStore.getState().applyEvent(runEvent('run-9', 2, { status: 'running' }))).toBe(false);
  });

  it('US-J10-10 : expose errorCode + message whitelistés du payload (badge failed / tooltip)', () => {
    useJ10RunOverlayStore
      .getState()
      .applyEvent(runEvent('run-1', 7, { nodeId: 'node-a', status: 'failed', errorCode: 'tool', message: 'échec outil send_email' }));
    expect(getNodeOverlayState('run-1', 'node-a')).toEqual({
      status: 'failed',
      stage: null,
      errorCode: 'tool',
      message: 'échec outil send_email',
      lastSeq: 7,
    });
  });

  it('setActiveRunId et clearRun', () => {
    useJ10RunOverlayStore.getState().setActiveRunId('run-1');
    expect(useJ10RunOverlayStore.getState().activeRunId).toBe('run-1');
    useJ10RunOverlayStore.getState().applyEvent(runEvent('run-1', 1, { nodeId: 'n', status: 'running' }));
    useJ10RunOverlayStore.getState().clearRun('run-1');
    expect(useJ10RunOverlayStore.getState().runs['run-1']).toBeUndefined();
  });
});
