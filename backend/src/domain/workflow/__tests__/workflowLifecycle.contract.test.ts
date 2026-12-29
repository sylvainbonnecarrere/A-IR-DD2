import {
  WORKFLOW_LIFECYCLE_ALLOWED_TRANSITIONS,
  WORKFLOW_LIFECYCLE_STATE_VALUES,
  canTransitionLifecycle,
  deriveLifecycleStateFromDeploymentStatus,
  resolveLifecycleState,
} from '../workflowLifecycle.contract';

/**
 * US-J10-E01 (Jalon 2, audit v3 §3/§7) — contrat pur du cycle de vie UX :
 * 6 états, transitions autorisées, dérivation depuis la machine de déploiement.
 */
describe('workflowLifecycle.contract (US-J10-E01)', () => {
  it('expose exactement les 6 états du cycle de vie (v3 §3)', () => {
    expect(WORKFLOW_LIFECYCLE_STATE_VALUES).toEqual([
      'workshop',
      'publishing',
      'published',
      'published_partial',
      'publish_failed',
      'disabled',
    ]);
  });

  it('transitions autorisées du cycle de vie', () => {
    expect(canTransitionLifecycle('workshop', 'publishing')).toBe(true);
    expect(canTransitionLifecycle('publishing', 'published')).toBe(true);
    expect(canTransitionLifecycle('publishing', 'published_partial')).toBe(true);
    expect(canTransitionLifecycle('publishing', 'publish_failed')).toBe(true);
    expect(canTransitionLifecycle('publishing', 'workshop')).toBe(true);
    expect(canTransitionLifecycle('published', 'publishing')).toBe(true); // republication
    expect(canTransitionLifecycle('published', 'disabled')).toBe(true); // désactivation
    expect(canTransitionLifecycle('published_partial', 'publishing')).toBe(true);
    expect(canTransitionLifecycle('publish_failed', 'publishing')).toBe(true); // réessayer
    expect(canTransitionLifecycle('publish_failed', 'workshop')).toBe(true);
    expect(canTransitionLifecycle('disabled', 'workshop')).toBe(true); // Activer l'atelier
    expect(canTransitionLifecycle('disabled', 'publishing')).toBe(true);
  });

  it('transitions interdites : pas de saut direct published ↔ workshop', () => {
    expect(canTransitionLifecycle('published', 'workshop')).toBe(false);
    expect(canTransitionLifecycle('published_partial', 'workshop')).toBe(false);
    expect(canTransitionLifecycle('disabled', 'published')).toBe(false);
    expect(canTransitionLifecycle('workshop', 'published')).toBe(false);
    expect(canTransitionLifecycle('workshop', 'disabled')).toBe(false);
    // La table est exhaustive sur les 6 états.
    for (const state of WORKFLOW_LIFECYCLE_STATE_VALUES) {
      expect(Array.isArray(WORKFLOW_LIFECYCLE_ALLOWED_TRANSITIONS[state])).toBe(true);
    }
  });

  it('dérivation depuis la machine de déploiement existante (pas de migration)', () => {
    expect(deriveLifecycleStateFromDeploymentStatus('active')).toBe('published');
    expect(deriveLifecycleStateFromDeploymentStatus('paused_error')).toBe('published_partial');
    expect(deriveLifecycleStateFromDeploymentStatus('inactive')).toBe('disabled');
    expect(deriveLifecycleStateFromDeploymentStatus('not_configured')).toBe('workshop');
  });

  it('resolveLifecycleState : le champ persisté prime, repli déterministe sinon', () => {
    expect(resolveLifecycleState('publish_failed', 'active')).toBe('publish_failed'); // WF-08
    expect(resolveLifecycleState('publishing', 'active')).toBe('publishing'); // WF-06
    expect(resolveLifecycleState(undefined, 'active')).toBe('published');
    expect(resolveLifecycleState(null, 'inactive')).toBe('disabled');
  });
});
