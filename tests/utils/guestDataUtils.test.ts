/**
 * @file guestDataUtils.test.ts
 * @description Tests unitaires US-SEC-08 (J8-SEC) : secrets guest en sessionStorage
 * + migration one-shot depuis localStorage + wipe on pagehide/beforeunload.
 */

import {
  GUEST_SECRET_KEYS,
  GUEST_STORAGE_KEYS,
  checkGuestDataExists,
  getGuestLLMConfigs,
  getGuestSecretKeys,
  hasGuestNonSecretData,
  hasGuestSecrets,
  installGuestSecretsWipeOnPageHide,
  readGuestSecret,
  removeGuestSecret,
  wipeGuestData,
  wipeGuestSecrets,
  writeGuestSecret,
} from '../../utils/guestDataUtils';

describe('guestDataUtils — US-SEC-08 (secrets guest en sessionStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('GUEST_SECRET_KEYS', () => {
    it('liste exactement les 4 clés secrètes (dédupliquées)', () => {
      expect(getGuestSecretKeys().sort()).toEqual(
        ['arc_llm_api_key', 'llmAgentWorkflow_configs', 'llm_configs_guest', 'local_llm_profiles_v1'].sort(),
      );
      expect(GUEST_SECRET_KEYS.ARC_LLM_API_KEY).toBe('arc_llm_api_key');
      expect(GUEST_SECRET_KEYS.LLM_CONFIGS).toBe(GUEST_STORAGE_KEYS.LLM_CONFIGS);
      expect(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES).toBe(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES);
    });
  });

  describe('readGuestSecret / writeGuestSecret / removeGuestSecret', () => {
    it('écrit et lit dans sessionStorage, jamais dans localStorage', () => {
      writeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS, 'payload-secret');

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('payload-secret');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
      expect(readGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('payload-secret');
    });

    it('writeGuestSecret supprime une copie résiduelle dans localStorage (défense en profondeur)', () => {
      localStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'legacy-value');

      writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'new-value');

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBe('new-value');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBeNull();
    });

    it('migre one-shot depuis localStorage : copie en sessionStorage puis suppression de localStorage', () => {
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, 'legacy-json');

      const value = readGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS);

      expect(value).toBe('legacy-json');
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('legacy-json');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();

      // La lecture suivante vient de sessionStorage (plus de migration)
      expect(readGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('legacy-json');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
    });

    it('préfère sessionStorage quand les deux stockages contiennent la clé, et nettoie la copie localStorage', () => {
      sessionStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'session-value');
      localStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'legacy-value');

      expect(readGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBe('session-value');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBeNull();
    });

    it('retourne null si la clé est absente des deux stockages', () => {
      expect(readGuestSecret(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
    });

    it('removeGuestSecret nettoie les deux stockages', () => {
      sessionStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, 'a');
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, 'b');

      removeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS);

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
    });
  });

  describe('wipeGuestSecrets', () => {
    it('wipe toutes les clés secrètes des deux stockages', () => {
      // NB: accès membres GUEST_SECRET_KEYS (et non littéraux de chaînes ni appel
      // getGuestSecretKeys()) pour les setItem de test — sinon CodeQL cleartext-storage
      // flague la boucle comme stockage de données sensibles (faux positif : valeurs
      // factices de test).
      const secretKeys = [
        GUEST_SECRET_KEYS.LLM_CONFIGS,
        GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY,
        GUEST_SECRET_KEYS.ARC_LLM_API_KEY,
        GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES,
      ];
      for (const key of secretKeys) {
        sessionStorage.setItem(key, `session-${key}`);
        localStorage.setItem(key, `legacy-${key}`);
      }

      const result = wipeGuestSecrets();

      expect(result.success).toBe(true);
      expect(result.keysCleared.sort()).toEqual([...secretKeys].sort());
      for (const key of secretKeys) {
        expect(sessionStorage.getItem(key)).toBeNull();
        expect(localStorage.getItem(key)).toBeNull();
      }
    });

    it('ne touche pas aux données non secrètes de localStorage', () => {
      localStorage.setItem(GUEST_STORAGE_KEYS.WORKFLOW, '{"id":"wf-1"}');
      writeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS, 'secret');

      wipeGuestSecrets();

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
      expect(localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW)).toBe('{"id":"wf-1"}');
    });
  });

  describe('installGuestSecretsWipeOnPageHide', () => {
    it('wipe les secrets sessionStorage sur événement pagehide', () => {
      const uninstall = installGuestSecretsWipeOnPageHide();
      writeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS, 'secret');
      writeGuestSecret(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc-secret');
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY, 'legacy-secret');

      window.dispatchEvent(new Event('pagehide'));

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBeNull();
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY)).toBeNull();
      uninstall();
    });

    it('wipe les secrets sessionStorage sur événement beforeunload', () => {
      const uninstall = installGuestSecretsWipeOnPageHide();
      writeGuestSecret(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES, 'profiles-secret');

      window.dispatchEvent(new Event('beforeunload'));

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
      uninstall();
    });

    it('la désinstallation retire les listeners (plus de wipe après uninstall)', () => {
      const uninstall = installGuestSecretsWipeOnPageHide();
      uninstall();
      writeGuestSecret(GUEST_SECRET_KEYS.LLM_CONFIGS, 'secret');

      window.dispatchEvent(new Event('pagehide'));

      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('secret');
    });
  });

  describe('wipeGuestData (login/logout — défense en profondeur)', () => {
    it('nettoie les clés secrètes dans LES DEUX stockages + le reste dans localStorage', () => {
      localStorage.setItem(GUEST_STORAGE_KEYS.WORKFLOW, 'wf');
      localStorage.setItem(GUEST_STORAGE_KEYS.LLM_CONFIGS, 'legacy-llm'); // copie legacy
      sessionStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, 'llm');
      sessionStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'arc');

      const result = wipeGuestData();

      expect(result.success).toBe(true);
      expect(localStorage.getItem(GUEST_STORAGE_KEYS.WORKFLOW)).toBeNull();
      expect(localStorage.getItem(GUEST_STORAGE_KEYS.LLM_CONFIGS)).toBeNull();
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY)).toBeNull();
      expect(result.keysCleared).toContain(GUEST_SECRET_KEYS.LLM_CONFIGS);
      expect(result.keysCleared).toContain(GUEST_SECRET_KEYS.ARC_LLM_API_KEY);
    });
  });

  describe('checkGuestDataExists', () => {
    it('rien trouvé quand les deux stockages sont vides', () => {
      const check = checkGuestDataExists();
      expect(check.hasWorkflow).toBe(false);
      expect(check.hasLLMConfigs).toBe(false);
      expect(check.hasSettings).toBe(false);
      expect(check.totalKeys).toBe(0);
    });

    it('cherche les secrets dans sessionStorage', () => {
      sessionStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '[]');

      const check = checkGuestDataExists();

      expect(check.hasLLMConfigs).toBe(true);
      expect(check.totalKeys).toBe(1);
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
    });

    it('migre une copie legacy localStorage lors du check (hasLLMConfigs true, localStorage nettoyé)', () => {
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '[{"provider":"OpenAI"}]');

      const check = checkGuestDataExists();

      expect(check.hasLLMConfigs).toBe(true);
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBe('[{"provider":"OpenAI"}]');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
    });

    it('détecte la clé legacy llmAgentWorkflow_configs comme configs LLM', () => {
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY, '{}');

      const check = checkGuestDataExists();

      expect(check.hasLLMConfigs).toBe(true);
      expect(sessionStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY)).toBe('{}');
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS_LEGACY)).toBeNull();
    });

    it('cherche le reste (workflow, settings) dans localStorage uniquement', () => {
      localStorage.setItem(GUEST_STORAGE_KEYS.WORKFLOW, 'wf');
      localStorage.setItem(GUEST_STORAGE_KEYS.USER_SETTINGS, '{}');

      const check = checkGuestDataExists();

      expect(check.hasWorkflow).toBe(true);
      expect(check.hasSettings).toBe(true);
      expect(check.hasLLMConfigs).toBe(false);
      expect(check.totalKeys).toBe(2);
    });
  });

  describe('getGuestLLMConfigs', () => {
    it('lit depuis sessionStorage', () => {
      sessionStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '{"Mistral":{"provider":"Mistral"}}');
      expect(getGuestLLMConfigs()).toEqual({ Mistral: { provider: 'Mistral' } });
    });

    it('migre depuis localStorage si absent de sessionStorage', () => {
      localStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '{"OpenAI":{"provider":"OpenAI"}}');
      expect(getGuestLLMConfigs()).toEqual({ OpenAI: { provider: 'OpenAI' } });
      expect(localStorage.getItem(GUEST_SECRET_KEYS.LLM_CONFIGS)).toBeNull();
    });

    it('retourne null si absent', () => {
      expect(getGuestLLMConfigs()).toBeNull();
    });
  });

  describe('hasGuestSecrets / hasGuestNonSecretData (avertissement UI)', () => {
    it('hasGuestSecrets vrai uniquement si un secret est en sessionStorage', () => {
      expect(hasGuestSecrets()).toBe(false);
      sessionStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'k');
      expect(hasGuestSecrets()).toBe(true);
      // Une copie legacy localStorage seule ne compte pas (elle sera migrée à la lecture)
      sessionStorage.clear();
      localStorage.setItem(GUEST_SECRET_KEYS.ARC_LLM_API_KEY, 'k');
      expect(hasGuestSecrets()).toBe(false);
    });

    it('hasGuestNonSecretData vrai si une donnée non secrète est en localStorage', () => {
      expect(hasGuestNonSecretData()).toBe(false);
      localStorage.setItem(GUEST_STORAGE_KEYS.WORKFLOW, 'wf');
      expect(hasGuestNonSecretData()).toBe(true);
      // Un secret en sessionStorage ne fait pas partie des données non secrètes
      localStorage.clear();
      sessionStorage.setItem(GUEST_SECRET_KEYS.LLM_CONFIGS, '[]');
      expect(hasGuestNonSecretData()).toBe(false);
    });
  });
});
