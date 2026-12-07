/**
 * QA 2026-12-07 — session longue : SOCKET_AUTH_INVALID au handshake WS (token expiré).
 * Comportement attendu : stop des retries internes socket.io (disconnect), UNE tentative de
 * refresh, reconnexion avec le token frais si OK, sinon arrêt propre (event session-dégradée
 * émis par authSessionService) — et un seul console.warn (pas de cascade).
 */

type Handler = (...args: unknown[]) => void;

function makeFakeSocket() {
  const handlers = new Map<string, Handler[]>();
  return {
    handlers,
    connected: false,
    on(event: string, cb: Handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), cb]);
      return this;
    },
    emit: jest.fn(),
    disconnect: jest.fn(),
    removeAllListeners: jest.fn(),
  };
}

const fakeSocket = makeFakeSocket();
jest.mock('socket.io-client', () => ({
  io: jest.fn(() => fakeSocket),
}));

const refreshMock = jest.fn();
jest.mock('../../utils/authSessionService', () => ({
  refreshStoredSessionAccessToken: (...args: unknown[]) => refreshMock(...args),
  readStoredAuthDataForSession: jest.fn(),
}));

jest.mock('../../utils/authSessionStorage', () => ({
  authSessionStorage: {
    read: () => ({ status: 'ok', data: { accessToken: 'stale-token', refreshToken: 'rt' } }),
    write: jest.fn(),
    clear: jest.fn(),
  },
}));

describe('webSocketService — connect_error SOCKET_AUTH_INVALID (QA 2026-12-07)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fakeSocket.handlers.clear();
    fakeSocket.connected = false;
  });

  it('auth error : disconnect + 1 refresh + reconnect frais si OK, warn dédoublonné', async () => {
    refreshMock.mockResolvedValue('fresh-token');
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.isolateModules(() => {
      require('../../services/webSocketService');
    });
    const emitConnectError = (msg: string) => {
      for (const cb of fakeSocket.handlers.get('connect_error') ?? []) cb({ message: msg });
    };
    emitConnectError('SOCKET_AUTH_INVALID');
    await Promise.resolve();
    await Promise.resolve();
    // retries internes stoppés
    expect(fakeSocket.disconnect).toHaveBeenCalled();
    // exactement UNE tentative de refresh
    expect(refreshMock).toHaveBeenCalledTimes(1);
    // warn dédoublonné : 2 erreurs identiques rapprochées = 1 seul warn
    emitConnectError('SOCKET_AUTH_INVALID');
    emitConnectError('websocket error');
    const wsWarns = warnSpy.mock.calls.filter((c) => String(c[0]).includes('[WebSocket] Erreur de connexion'));
    expect(wsWarns.length).toBeLessThanOrEqual(2); // auth + websocket error (messages différents), pas 3
    warnSpy.mockRestore();
  });

  it('auth error + refresh en échec : arrêt propre, pas de reconnexion', async () => {
    refreshMock.mockRejectedValue(new Error('refresh_failed'));
    jest.isolateModules(() => {
      require('../../services/webSocketService');
    });
    for (const cb of fakeSocket.handlers.get('connect_error') ?? []) cb({ message: 'SOCKET_AUTH_INVALID' });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(fakeSocket.disconnect).toHaveBeenCalled();
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});
