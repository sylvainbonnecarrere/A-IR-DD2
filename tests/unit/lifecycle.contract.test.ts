/**
 * Tests unitaires du contrat de cycle de vie front (US-J10-E02 — Jalon 2).
 * Miroir des tests backend `workflowLifecycle.contract.test.ts`.
 */

import {
  WORKFLOW_LIFECYCLE_STATE_VALUES,
  LIFECYCLE_EDITION_SURFACE,
  LIFECYCLE_UI,
  LIFECYCLE_ATELIER_TOOLTIP,
  isLifecycleEditable,
  isLifecycleReadOnly,
  isLifecycleLocked,
  isLifecycleInactive,
} from '../../types/workflow/lifecycle.contract';
describe('lifecycle.contract — US-J10-E02 (Jalon 2)', () => {
  it('expose exactement 6 états', () => {
    expect(WORKFLOW_LIFECYCLE_STATE_VALUES).toHaveLength(6);
    expect(WORKFLOW_LIFECYCLE_STATE_VALUES).toEqual([
      'workshop',
      'publishing',
      'published',
      'published_partial',
      'publish_failed',
      'disabled',
    ]);
  });

  it('table §3 : surfaces d’édition par état', () => {
    expect(LIFECYCLE_EDITION_SURFACE.workshop).toBe('modifiable');
    expect(LIFECYCLE_EDITION_SURFACE.publish_failed).toBe('modifiable');
    expect(LIFECYCLE_EDITION_SURFACE.publishing).toBe('verrouille_temporaire');
    expect(LIFECYCLE_EDITION_SURFACE.published).toBe('lecture_seule');
    expect(LIFECYCLE_EDITION_SURFACE.published_partial).toBe('lecture_seule');
    expect(LIFECYCLE_EDITION_SURFACE.disabled).toBe('inactif');
  });

  it('isLifecycleEditable : true pour workshop/publish_failed uniquement', () => {
    expect(isLifecycleEditable('workshop')).toBe(true);
    expect(isLifecycleEditable('publish_failed')).toBe(true);
    expect(isLifecycleEditable('publishing')).toBe(false);
    expect(isLifecycleEditable('published')).toBe(false);
    expect(isLifecycleEditable('published_partial')).toBe(false);
    expect(isLifecycleEditable('disabled')).toBe(false);
    expect(isLifecycleEditable(null)).toBe(false);
    expect(isLifecycleEditable(undefined)).toBe(false);
  });

  it('isLifecycleReadOnly : true pour published/published_partial', () => {
    expect(isLifecycleReadOnly('published')).toBe(true);
    expect(isLifecycleReadOnly('published_partial')).toBe(true);
    expect(isLifecycleReadOnly('workshop')).toBe(false);
    expect(isLifecycleReadOnly('publishing')).toBe(false);
  });

  it('isLifecycleLocked : true pour publishing uniquement', () => {
    expect(isLifecycleLocked('publishing')).toBe(true);
    expect(isLifecycleLocked('workshop')).toBe(false);
    expect(isLifecycleLocked('published')).toBe(false);
  });

  it('isLifecycleInactive : true pour disabled uniquement', () => {
    expect(isLifecycleInactive('disabled')).toBe(true);
    expect(isLifecycleInactive('workshop')).toBe(false);
  });

  it('LIFECYCLE_UI : diode + libellé pour chaque état (modèle utilisateur confirmé 2026-12-29)', () => {
    // Modèle : diode Publication = état de publication (jamais « Atelier ») ;
    // workshop → grise (À publier), publishing → orange, published → verte,
    // published_partial → orange, publish_failed → rouge, disabled → grise.
    expect(LIFECYCLE_UI.workshop.diode).toBe('gray');
    expect(LIFECYCLE_UI.workshop.labelFallback).toBe('À publier');
    expect(LIFECYCLE_UI.publishing.diode).toBe('orange');
    expect(LIFECYCLE_UI.published.diode).toBe('green');
    expect(LIFECYCLE_UI.published_partial.diode).toBe('orange');
    expect(LIFECYCLE_UI.publish_failed.diode).toBe('red');
    expect(LIFECYCLE_UI.disabled.diode).toBe('gray');
  });

  it('LIFECYCLE_ATELIER_TOOLTIP : infobulles exactes §5', () => {
    expect(LIFECYCLE_ATELIER_TOOLTIP.published).toBe('Désactiver la publication pour activer l’atelier');
    expect(LIFECYCLE_ATELIER_TOOLTIP.published_partial).toBe('Désactiver pour modifier');
    expect(LIFECYCLE_ATELIER_TOOLTIP.disabled).toBe('Activer l’atelier');
    expect(LIFECYCLE_ATELIER_TOOLTIP.publishing).not.toBe('');
    expect(LIFECYCLE_ATELIER_TOOLTIP.workshop).toBe('');
    expect(LIFECYCLE_ATELIER_TOOLTIP.publish_failed).toBe('');
  });

  it('chaque état a un libellé UI complet', () => {
    for (const state of WORKFLOW_LIFECYCLE_STATE_VALUES) {
      expect(LIFECYCLE_UI[state].labelKey).toBeTruthy();
      expect(LIFECYCLE_UI[state].labelFallback).toBeTruthy();
      expect(['green', 'orange', 'red', 'gray']).toContain(LIFECYCLE_UI[state].diode);
    }
  });
});
