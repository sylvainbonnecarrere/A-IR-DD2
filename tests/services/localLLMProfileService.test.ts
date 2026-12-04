import { createProfile, getAllProfiles, updateProfile } from '../../services/localLLMProfileService';
import { GUEST_STORAGE_KEYS } from '../../utils/guestDataUtils';
import type { LocalLLMProfile } from '../../types';

const GUEST_OPTIONS = { useApi: false };

describe('localLLMProfileService — US-SEC-06 (marquage isLocalEndpoint + validation loopback) + US-SEC-08 (sessionStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('crée un profil local valide avec isLocalEndpoint === true (persisté en sessionStorage, US-SEC-08)', async () => {
    const created = await createProfile(
      { name: 'Ollama', endpoint: 'http://localhost:11434', capabilities: {}, enabled: true },
      GUEST_OPTIONS,
    );

    expect(created.isLocalEndpoint).toBe(true);
    expect(created.endpoint).toBe('http://localhost:11434');

    const stored = JSON.parse(sessionStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES) || '[]') as LocalLLMProfile[];
    expect(stored).toHaveLength(1);
    expect(stored[0].isLocalEndpoint).toBe(true);
    // US-SEC-08 : aucun profil (secret potentiel) en localStorage
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
  });

  it('rejette à la création tout endpoint non local (evil.com, sous-domaine, IP publique, file:, sans port, avec credential)', async () => {
    const invalidEndpoints = [
      'http://evil.com:1234',
      'http://localhost.evil.com:1234',
      'file:///etc/passwd',
      'http://localhost',
      'http://user:pass@localhost:1234',
      'http://8.8.8.8:443',
      'http://2130706433:1234',
      'http://user:pass@10.0.0.5:1234',
      'http://ollama.lan:11434',
    ];

    for (const endpoint of invalidEndpoints) {
      await expect(createProfile({ name: 'X', endpoint }, GUEST_OPTIONS)).rejects.toThrow(/Endpoint local invalide/);
    }

    expect(sessionStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
  });

  it('US-J9-19 : accepte à la création un endpoint LAN privé littéral (192.168.56.1:1234 — grief QA §3b)', async () => {
    const created = await createProfile({ name: 'Ollama LAN', endpoint: 'http://192.168.56.1:1234' }, GUEST_OPTIONS);
    expect(created.isLocalEndpoint).toBe(true);

    const all = await getAllProfiles(GUEST_OPTIONS);
    expect(all[0].isLocalEndpoint).toBe(true);
  });

  it('rejette à la mise à jour un endpoint devenu non loopback', async () => {
    const created = await createProfile({ name: 'LMStudio', endpoint: 'http://127.0.0.1:1234' }, GUEST_OPTIONS);

    await expect(updateProfile(created.id, { name: 'LMStudio', endpoint: 'http://evil.com:1234' }, GUEST_OPTIONS)).rejects.toThrow(
      /Endpoint local invalide/,
    );

    const all = await getAllProfiles(GUEST_OPTIONS);
    expect(all[0].endpoint).toBe('http://127.0.0.1:1234');
    expect(all[0].isLocalEndpoint).toBe(true);
  });

  it('recalcule isLocalEndpoint à la lecture : un profil stocké avec un endpoint externe est marqué false (jamais en direct)', async () => {
    sessionStorage.setItem(
      GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES,
      JSON.stringify([{ id: 'p1', name: 'Hostile', endpoint: 'http://evil.com:1234', capabilities: {}, enabled: true }]),
    );

    const all = await getAllProfiles(GUEST_OPTIONS);
    expect(all).toHaveLength(1);
    expect(all[0].isLocalEndpoint).toBe(false);
  });

  it('US-SEC-08 : migre une copie legacy localStorage vers sessionStorage à la lecture', async () => {
    localStorage.setItem(
      GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES,
      JSON.stringify([{ id: 'p1', name: 'Legacy', endpoint: 'http://127.0.0.1:1234', capabilities: {}, enabled: true }]),
    );

    const all = await getAllProfiles(GUEST_OPTIONS);

    expect(all).toHaveLength(1);
    expect(all[0].isLocalEndpoint).toBe(true);
    expect(sessionStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES)).not.toBeNull();
    expect(localStorage.getItem(GUEST_STORAGE_KEYS.LOCAL_LLM_PROFILES)).toBeNull();
  });

  it('accepte [::1] avec port explicite', async () => {
    const created = await createProfile({ name: 'IPv6', endpoint: 'http://[::1]:11434' }, GUEST_OPTIONS);
    expect(created.isLocalEndpoint).toBe(true);
  });
});
