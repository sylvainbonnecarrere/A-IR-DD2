import { resolveCanvasViewMode, isCanvasReadOnly, useCanvasViewStore } from '../../stores/useCanvasViewStore';

describe('useCanvasViewStore — aiguillage Atelier/Supervision (US-J10-09, ARC-1 #16–#20)', () => {
  beforeEach(() => {
    useCanvasViewStore.getState().reset();
  });

  it('workflow sans trigger → Atelier (#16)', () => {
    expect(resolveCanvasViewMode({ hasTriggers: false, deploymentStatus: null })).toBe('atelier');
    expect(resolveCanvasViewMode({ hasTriggers: false, deploymentStatus: 'inactive' })).toBe('atelier');
  });

  it('triggers inactifs (pas de déploiement active) → Atelier sans rien déclencher (#17)', () => {
    expect(resolveCanvasViewMode({ hasTriggers: true, deploymentStatus: null })).toBe('atelier');
    expect(resolveCanvasViewMode({ hasTriggers: true, deploymentStatus: 'inactive' })).toBe('atelier');
    expect(resolveCanvasViewMode({ hasTriggers: true, deploymentStatus: 'not_configured' })).toBe('atelier');
    expect(resolveCanvasViewMode({ hasTriggers: true, deploymentStatus: 'paused_error' })).toBe('atelier');
  });

  it('déploiement active → Supervision sur la release active (#18)', () => {
    expect(resolveCanvasViewMode({ hasTriggers: true, deploymentStatus: 'active' })).toBe('supervision');
    expect(resolveCanvasViewMode({ hasTriggers: false, deploymentStatus: 'active' })).toBe('supervision');
  });

  it('read-only uniquement en Supervision (#20)', () => {
    expect(isCanvasReadOnly('supervision')).toBe(true);
    expect(isCanvasReadOnly('atelier')).toBe(false);
  });

  it('openForWorkflow pose la vue + release active ; passer en Atelier ne touche pas à la release (#19)', () => {
    useCanvasViewStore.getState().openForWorkflow({ hasTriggers: true, deploymentStatus: 'active' }, 'release-1');
    expect(useCanvasViewStore.getState().viewMode).toBe('supervision');
    expect(useCanvasViewStore.getState().activeReleaseId).toBe('release-1');

    useCanvasViewStore.getState().setViewMode('atelier');
    expect(useCanvasViewStore.getState().viewMode).toBe('atelier');
    // La release active est conservée (non modifiée, non arrêtée) — rebascule possible sans re-fetch.
    expect(useCanvasViewStore.getState().activeReleaseId).toBe('release-1');

    useCanvasViewStore.getState().setViewMode('supervision');
    expect(useCanvasViewStore.getState().viewMode).toBe('supervision');
  });
});
