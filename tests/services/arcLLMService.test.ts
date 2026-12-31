/**
 * @file arcLLMService.test.ts
 * @description Tests US-SEC-08 (J8-SEC) : Arc-LLM ne lit plus `arc_llm_api_key`
 * en clair dans localStorage — lecture via `readGuestSecret` (sessionStorage +
 * migration one-shot legacy).
 */

import { generateVideo } from '../../services/arcLLMService';
import { GUEST_SECRET_KEYS, GUEST_STORAGE_KEYS, writeGuestSecret } from '../../utils/guestDataUtils';
import { authSessionStorage } from '../../utils/authSessionStorage';

describe('arcLLMService — US-SEC-08 (arc_llm_api_key via sessionStorage)', () => {
  beforeEach(() => {
    authSessionStorage.clear();
    localStorage.clear();
    sessionStorage.clear();
    window.alert = jest.fn();
  });

  it('sans clé : generateVideo é FAILED (Arc-LLM API key required), aucun secret en localStorage', async () => {
    const result = await generateVideo('', { prompt: 'test', mode: 'text-to-video' });

    expect(result.status).toBe('FAILED');
    expect(result.error).toBe('Arc-LLM API key required');
    expect(localStorage.getItem('arc_llm_api_key')).toBeNull();
  });

  it('avec clé en sessionStorage : generateVideo démarre (PROCESSING)', async () => {
    writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-guest-test-key-placeholder');

    const result = await generateVideo('', { prompt: 'test', mode: 'text-to-video' });

    expect(result.status).toBe('PROCESSING');
    expect(result.operationId).toMatch(/^arc-video-/);
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.ARC_LLM_API_KEY)).toBeNull();
  });

  it('migre une copie legacy localStorage arc_llm_api_key (lecture puis suppression du localStorage)', async () => {
    localStorage.setItem('arc_llm_api_key', 'legacy-arc-key-placeholder');

    const result = await generateVideo('', { prompt: 'test', mode: 'text-to-video' });

    expect(result.status).toBe('PROCESSING');
    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBe('legacy-arc-key-placeholder');
    expect(localStorage.getItem('arc_llm_api_key')).toBeNull();
  });
});

describe('arcLLMService — US-SEC-10 (mode authentifié : aucune lecture du stockage navigateur)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.alert = jest.fn();
  });

  it('session auth active (auth_data_v1) : aucune clé lue, même si un secret guest existe encore', async () => {
    // Session authentifiée persistée (même signal que AuthContext).
    // Lot L2 : session authentifiée en mémoire (plus de localStorage).
    authSessionStorage.write({
      accessToken: 'test-access-token',
      refreshToken: 'test-refresh-token',
      user: { id: 'u1', email: 'u1@test.local', role: 'user' as const },
    });
    // Copie résiduelle en sessionStorage + copie legacy en localStorage.
    sessionStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-residual-key-placeholder');
    localStorage.setItem('arc_llm_api_key', 'arc-legacy-key-placeholder');

    const result = await generateVideo('', { prompt: 'test', mode: 'text-to-video' });

    // En mode auth, le vault est write-only : aucune lecture navigateur, donc FAILED.
    expect(result.status).toBe('FAILED');
    expect(result.error).toBe('Arc-LLM API key required');
    // Aucun des deux stockages n'a été touché par le service (pas de migration en auth).
    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBe('arc-residual-key-placeholder');
    expect(localStorage.getItem('arc_llm_api_key')).toBe('arc-legacy-key-placeholder');
  });
});
