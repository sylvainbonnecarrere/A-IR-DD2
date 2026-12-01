/**
 * @file arcLLMService.test.ts
 * @description Tests US-SEC-08 (J8-SEC) : Arc-LLM ne lit plus `arc_llm_api_key`
 * en clair dans localStorage — lecture via `readGuestSecret` (sessionStorage +
 * migration one-shot legacy).
 */

import { generateVideo } from '../../services/arcLLMService';
import { GUEST_SECRET_KEYS, GUEST_STORAGE_KEYS, writeGuestSecret } from '../../utils/guestDataUtils';

describe('arcLLMService — US-SEC-08 (arc_llm_api_key via sessionStorage)', () => {
  beforeEach(() => {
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
