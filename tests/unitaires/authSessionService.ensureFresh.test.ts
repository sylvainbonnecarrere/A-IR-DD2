import { ensureFreshAccessToken } from '../../utils/authSessionService';
import * as authSessionService from '../../utils/authSessionService';

const AUTH_KEY = 'auth_data_v1';

function jwtWithExp(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('ensureFreshAccessToken (QA wave 5 — 401 en session longue)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('retourne le token courant s\u2019il expire dans plus de 30 s, sans refresh', async () => {
    const token = jwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id: 'u1' }, accessToken: token, refreshToken: 'rt' }));
    const refreshSpy = jest.spyOn(authSessionService, 'refreshStoredSessionAccessToken');
    // spy sur le même module : ensureFreshAccessToken interne appelle la ref locale, on vérifie via le storage
    const result = await ensureFreshAccessToken();
    expect(result).toBe(token);
    expect(localStorage.getItem(AUTH_KEY)).toContain(token);
    refreshSpy.mockRestore();
  });

  it('refresh proactivement si le token expire dans moins de 30 s', async () => {
    const oldToken = jwtWithExp(Math.floor(Date.now() / 1000) + 10);
    const freshToken = jwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id: 'u1' }, accessToken: oldToken, refreshToken: 'rt' }));
    jest.spyOn(authSessionService, 'requestAccessTokenRefresh').mockResolvedValue(freshToken);
    const result = await ensureFreshAccessToken();
    expect(result).toBe(freshToken);
    expect(JSON.parse(localStorage.getItem(AUTH_KEY) || '{}').accessToken).toBe(freshToken);
    jest.restoreAllMocks();
  });

  it('retourne null sans session (guest)', async () => {
    expect(await ensureFreshAccessToken()).toBeNull();
  });

  it('token non décodable = conservé tel quel (pas de refresh parasite)', async () => {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ user: { id: 'u1' }, accessToken: 'not-a-jwt', refreshToken: 'rt' }));
    expect(await ensureFreshAccessToken()).toBe('not-a-jwt');
  });
});
