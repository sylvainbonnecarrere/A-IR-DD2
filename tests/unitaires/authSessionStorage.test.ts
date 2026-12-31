import { authSessionStorage, AUTH_STORAGE_KEY } from '../../utils/authSessionStorage';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
});

describe('authSessionStorage (lot L2 — holder mémoire, zero-secret navigateur)', () => {
  beforeEach(() => {
    localStorage.clear();
    authSessionStorage.clear();
    jest.restoreAllMocks();
  });

  test('returns missing when no auth payload is stored', () => {
    expect(authSessionStorage.read()).toEqual({ status: 'missing' });
  });

  test('writes and reads a valid auth payload — JAMAIS en localStorage', () => {
    const payload = {
      user: { id: 'user-1', email: 'test@example.com', role: 'user' as const },
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    };

    authSessionStorage.write(payload);

    // Lot L2 : aucun secret persisté côté navigateur.
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(authSessionStorage.read()).toEqual({ status: 'ok', data: payload });
  });

  test('purge une copie legacy localStorage (migration one-shot) et retourne missing', () => {
    localStorage.setItem(AUTH_STORAGE_KEY, '{invalid-json');

    expect(authSessionStorage.read()).toEqual({ status: 'missing' });
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  test('tolère un localStorage indisponible (lecture qui throw)', () => {
    const getItemSpy = jest.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('Storage read error');
    });

    expect(authSessionStorage.read()).toEqual({ status: 'missing' });

    getItemSpy.mockRestore();
  });

  test('clear vide le holder mémoire et purge la copie legacy', () => {
    authSessionStorage.write({ user: { id: 'u', email: 'u@test.local', role: 'user' as const }, accessToken: 'a', refreshToken: 'r' });
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ accessToken: 'a', refreshToken: 'r' }));

    authSessionStorage.clear();

    expect(authSessionStorage.read()).toEqual({ status: 'missing' });
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });
});
