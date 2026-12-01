/**
 * @file J8-SEC-08-guest-secrets-sessionStorage.test.ts
 * @description Test d'intégration US-SEC-08 (J8-SEC) : en mode guest, aucune clé
 * secrète n'est présente en localStorage ; les secrets vivent en sessionStorage,
 * sont wipés au pagehide/beforeunload, et les données non secrètes du workflow
 * restent en localStorage (reprise de session). wipeGuestData (login/logout)
 * nettoie les deux stockages.
 */

import { upsertLLMConfig } from '../../services/llmConfigService';
import { createProfile } from '../../services/localLLMProfileService';
import { saveWorkflow } from '../../services/persistenceService';
import {
  GUEST_SECRET_KEYS,
  GUEST_STORAGE_KEYS,
  checkGuestDataExists,
  getAllGuestKeys,
  getGuestSecretKeys,
  hasGuestNonSecretData,
  hasGuestSecrets,
  installGuestSecretsWipeOnPageHide,
  readGuestSecret,
  wipeGuestData,
  writeGuestSecret,
} from '../../utils/guestDataUtils';

const GUEST = { useApi: false };
const GUEST_PERSIST = { isAuthenticated: false };

describe('US-SEC-08 — intégration : aucun secret guest en localStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('scénario guest complet : secrets en sessionStorage, workflow en localStorage', async () => {
    // 1. L'utilisateur guest configure une clé LLM cloud
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST);
    // 2. Un profil de modèle local (peut contenir un token)
    await createProfile({ name: 'Ollama', endpoint: 'http://localhost:11434', enabled: true }, GUEST);
    // 3. La clé Arc-LLM
    writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-guest-test-key-placeholder');
    // 4. Le workflow (donnée non secrète) reste en localStorage pour la reprise de session
    const saveResult = await saveWorkflow({ id: 'guest-workflow', name: 'Guest WF', nodes: [], edges: [] }, GUEST_PERSIST);
    expect(saveResult.success).toBe(true);

    // ✅ INVARIANT : aucune clé secrète en localStorage
    for (const key of getGuestSecretKeys()) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    // ✅ Les secrets sont bien en sessionStorage
    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).not.toBeNull();
    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES)).not.toBeNull();
    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBe('arc-guest-test-key-placeholder');
    // ✅ Les données non secrètes restent en localStorage
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW)).not.toBeNull();

    // ✅ checkGuestDataExists cohérent : secrets cherchés en sessionStorage, le reste en localStorage
    const check = checkGuestDataExists();
    expect(check.hasLLMConfigs).toBe(true);
    expect(check.hasWorkflow).toBe(true);
    expect(check.totalKeys).toBeGreaterThan(0);
    expect(hasGuestSecrets()).toBe(true);
    expect(hasGuestNonSecretData()).toBe(true);
  });

  it('pagehide (handler posé par App.tsx) wipe les secrets sessionStorage, garde le workflow localStorage', async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST);
    writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-guest-test-key-placeholder');
    await saveWorkflow({ id: 'guest-workflow', name: 'Guest WF', nodes: [], edges: [] }, GUEST_PERSIST);

    const uninstall = installGuestSecretsWipeOnPageHide();
    window.dispatchEvent(new Event('pagehide'));
    uninstall();

    for (const key of getGuestSecretKeys()) {
      expect(sessionStorage.getItem(key)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    }
    expect(hasGuestSecrets()).toBe(false);
    // Reprise dans un nouvel onglet : données non secrètes là, secrets absents
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW)).not.toBeNull();
    expect(hasGuestNonSecretData()).toBe(true);
  });

  it('beforeunload wipe aussi les secrets', () => {
    writeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS, 'secret');

    const uninstall = installGuestSecretsWipeOnPageHide();
    window.dispatchEvent(new Event('beforeunload'));
    uninstall();

    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
  });

  it('migration legacy : secrets en localStorage migrés vers sessionStorage puis supprimés du localStorage', () => {
    localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '[{"provider":"OpenAI"}]');
    localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY, '{}');
    localStorage.setItem('arc_llm_api_key', 'legacy-arc-key-placeholder');
    localStorage.setItem(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES, '[]');

    // Toute lecture déclenche la migration one-shot
    expect(readGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('[{"provider":"OpenAI"}]');
    const check = checkGuestDataExists(); // migre aussi la clé legacy + profils via le scan
    expect(check.hasLLMConfigs).toBe(true);

    expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('[{"provider":"OpenAI"}]');
    for (const key of getGuestSecretKeys()) {
      expect(localStorage.getItem(key)).toBeNull();
    }
  });

  it('wipeGuestData (login/logout) nettoie les secrets dans les deux stockages et le reste dans localStorage', async () => {
    await upsertLLMConfig('OpenAI', { apiKey: 'guest-test-key-placeholder', enabled: true }, GUEST);
    writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-guest-test-key-placeholder');
    localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY, 'legacy'); // double stockage à nettoyer
    await saveWorkflow({ id: 'guest-workflow', name: 'Guest WF', nodes: [], edges: [] }, GUEST_PERSIST);

    const result = wipeGuestData();

    expect(result.success).toBe(true);
    for (const key of getAllGuestKeys()) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    for (const key of getGuestSecretKeys()) {
      expect(sessionStorage.getItem(key)).toBeNull();
    }
  });
});
