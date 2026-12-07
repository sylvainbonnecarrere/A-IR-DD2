import { io, Socket } from 'socket.io-client';
import { ChatMessage } from '../types';
import { authSessionStorage } from '../utils/authSessionStorage';
import { refreshStoredSessionAccessToken } from '../utils/authSessionService';
import { isBackendDown, subscribeBackendReachability } from '../utils/backendReachability';
import { isRuntimeEventEnvelope } from './runtimeEventGuard';

interface ServerToClientEvents {
  'agent:position:updated': (data: { nodeId: string; position: { x: number; y: number }; userId: string }) => void;
  'agent:message:added': (data: { nodeId: string; message: ChatMessage; userId: string }) => void;
  'agent:toggle:minimized': (data: { nodeId: string; userId: string }) => void;
  'workspace:user:joined': (data: { userId: string; userInfo: ConnectedUser['userInfo'] }) => void;
  'workspace:user:left': (data: { userId: string }) => void;
  'user:cursor:updated': (data: { x: number; y: number; userId: string }) => void;
  // US-RC-10 : données réseau non sûres — validées par isRuntimeEventEnvelope au handler
  'runtime:event': (data: unknown) => void;
  'connection:status': (status: 'connected' | 'disconnected' | 'error') => void;
}

interface ClientToServerEvents {
  'agent:position:update': (data: { nodeId: string; position: { x: number; y: number } }) => void;
  'agent:message:add': (data: { nodeId: string; message: ChatMessage }) => void;
  'agent:toggle:minimize': (data: { nodeId: string }) => void;
  'workspace:join': (workspaceId: string) => void;
  'workspace:leave': (workspaceId: string) => void;
  'user:cursor:update': (data: { x: number; y: number; userId: string }) => void;
}

export interface ConnectedUser {
  userId: string;
  // ⭐ US-RC-02 lot 3 : userInfo typé — name/color requis, champs additionnels autorisés
  userInfo: {
    name: string;
    color: string;
  } & Record<string, unknown>;
}

export interface ConnectionState {
  isConnected: boolean;
  isConnecting: boolean;
  error: string | null;
  userId: string | null;
  workspaceId: string | null;
  connectedUsers: ConnectedUser[];
}

// ⭐ US-RC-02 lot 3 : stockage interne en unknown[] ; on/off acceptent tout callback typé via never[]
type EventCallback = (...args: unknown[]) => void;

class WebSocketService {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private currentWorkspaceId: string | null = null;
  private lastHandshakeToken: string | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private isManualDisconnect = false;
  // QA 2026-12-07 : dédoublonnage des warns de connexion (session longue / backend down =
  // sinon une erreur console par tentative de reconnexion interne socket.io).
  private lastConnectErrorWarn = { message: '', at: 0 };
  private wasConnectedBeforeOutage = false;

  // État de connexion
  private connectionState: ConnectionState = {
    isConnected: false,
    isConnecting: false,
    error: null,
    userId: null,
    workspaceId: null,
    connectedUsers: [],
  };

  // Event listeners
  private eventListeners: Map<string, Set<EventCallback>> = new Map();

  constructor() {
    // QA 2026-12-07 : quand le backend redevient joignable (sonde reachability), relancer le WS
    // si on était connecté avant la panne — sans spammer de tentatives tant qu'il est down.
    subscribeBackendReachability((reachable) => {
      if (reachable && this.wasConnectedBeforeOutage && !this.isManualDisconnect && !this.socket?.connected && this.readAccessToken()) {
        this.reconnectAttempts = 0;
        this.connect();
      }
    });
    this.connect();
  }

  private connect() {
    if (this.socket?.connected) {
      return;
    }

    // QA 2026-12-07 : backend connu comme down -> ne PAS tenter (zéro requête = zéro erreur
    // console navigateur) ; la sonde reachability rappellera connect() au retour.
    if (isBackendDown()) {
      return;
    }

    const accessToken = this.readAccessToken();
    this.lastHandshakeToken = accessToken;

    // US-J7-12: le backend exige un JWT strict au handshake.
    // Sans token, aucune tentative de connexion n'est faite (deny by default).
    if (!accessToken) {
      this.connectionState.isConnected = false;
      this.connectionState.isConnecting = false;
      this.connectionState.error = 'Authentification requise pour le canal temps reel';
      this.emit('connectionStateChanged', this.connectionState);
      return;
    }

    this.connectionState.isConnecting = true;
    this.connectionState.error = null;
    this.emit('connectionStateChanged', this.connectionState);

    try {
      this.socket = io('http://localhost:3001', {
        auth: { token: accessToken },
        transports: ['websocket', 'polling'],
        timeout: 5000,
        forceNew: true,
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        reconnectionAttempts: 5,
      });

      this.setupEventHandlers();
    } catch (error) {
      console.warn('[WebSocket] Erreur lors de la création du socket:', error);
      this.connectionState.isConnecting = false;
      this.connectionState.error = 'Échec de création du socket';
      this.emit('connectionStateChanged', this.connectionState);
    }
  }

  private setupEventHandlers() {
    if (!this.socket) return;

    // === CONNEXION/DÉCONNEXION ===
    this.socket.on('connect', () => {
      console.debug('[WebSocket] Connecté au serveur');
      this.wasConnectedBeforeOutage = true;
      this.connectionState.isConnected = true;
      this.connectionState.isConnecting = false;
      this.connectionState.error = null;
      this.reconnectAttempts = 0;

      // Rejoindre le workspace si nécessaire
      if (this.currentWorkspaceId) {
        this.joinWorkspace(this.currentWorkspaceId);
      }

      this.emit('connectionStateChanged', this.connectionState);
    });

    this.socket.on('disconnect', (reason) => {
      console.debug('[WebSocket] Déconnecté:', reason);
      this.connectionState.isConnected = false;
      this.connectionState.isConnecting = false;
      this.connectionState.connectedUsers = [];

      if (!this.isManualDisconnect && this.reconnectAttempts < this.maxReconnectAttempts) {
        this.scheduleReconnect();
      }

      this.emit('connectionStateChanged', this.connectionState);
    });

    this.socket.on('connect_error', (error) => {
      const message = error?.message || 'Erreur de connexion';
      // QA 2026-12-07 : warn dédoublonné (même message < 30 s = silencieux) pour éviter la
      // cascade console lors d'une longue session (token expiré) ou d'un backend down.
      const now = Date.now();
      if (message !== this.lastConnectErrorWarn.message || now - this.lastConnectErrorWarn.at > 30_000) {
        console.warn('[WebSocket] Erreur de connexion:', message);
        this.lastConnectErrorWarn = { message, at: now };
      }
      this.connectionState.isConnecting = false;
      this.connectionState.error = message;
      this.emit('connectionStateChanged', this.connectionState);

      // US-J7-12 + QA 2026-12-07 : erreur d'auth (SOCKET_AUTH_INVALID en session longue) ->
      // arrêter les retries internes socket.io avec le token périmé, tenter UN refresh ; si OK
      // on reconnecte avec le token frais, sinon la session est dégradée (event émis par
      // authSessionService) et on s'arrête proprement (un seul warn, plus de spam).
      const isAuthError = /SOCKET_AUTH|authentication/i.test(message);
      if (isAuthError) {
        this.socket?.disconnect();
        this.reconnectAttempts = this.maxReconnectAttempts;
        void refreshStoredSessionAccessToken()
          .then(() => {
            this.reconnectAttempts = 0;
            this.connect();
          })
          .catch(() => {
            // refresh_failed : emitAuthSessionDegraded déjà émis par authSessionService —
            // on reste déconnecté, sans retenter.
          });
        return;
      }

      if (this.reconnectAttempts < this.maxReconnectAttempts && !isBackendDown()) {
        this.scheduleReconnect();
      }
    });

    // === GESTION DES ERREURS DE PORT ===
    // ⭐ US-RC-02 lot 3 : cast structurel typé (événement 'error' hors de la carte typée Socket)
    const errorSocket = this.socket as unknown as { on(event: string, listener: (error: Error) => void): void };
    errorSocket.on('error', (error: Error) => {
      console.warn('[WebSocket] Erreur socket:', error);
      // Ne pas propager - l'erreur est gérée
    });

    // === ÉTAT DE CONNEXION ===
    this.socket.on('connection:status', (status) => {
      try {
        if (status === 'connected') {
          // US-J7-12: le userId cote serveur provient du JWT verifie.
          // On ne stocke plus l'id socket comme identite utilisateur.
          this.emit('connectionStateChanged', this.connectionState);
        }
      } catch (error) {
        console.warn('[WebSocket] Erreur dans connection:status:', error);
      }
    });

    // === GESTION DES UTILISATEURS ===
    this.socket.on('workspace:user:joined', (data) => {
      try {
        const existingUser = this.connectionState.connectedUsers.find((u) => u.userId === data.userId);
        if (!existingUser) {
          this.connectionState.connectedUsers.push(data);
          this.emit('connectionStateChanged', this.connectionState);
          this.emit('userJoined', data);
        }
      } catch (error) {
        console.warn('[WebSocket] Erreur dans workspace:user:joined:', error);
      }
    });

    this.socket.on('workspace:user:left', (data) => {
      try {
        this.connectionState.connectedUsers = this.connectionState.connectedUsers.filter((u) => u.userId !== data.userId);
        this.emit('connectionStateChanged', this.connectionState);
        this.emit('userLeft', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans workspace:user:left:', error);
      }
    });

    // === SYNCHRONISATION AGENTS ===
    this.socket.on('agent:position:updated', (data) => {
      try {
        this.emit('agentPositionUpdated', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans agent:position:updated:', error);
      }
    });

    this.socket.on('agent:message:added', (data) => {
      try {
        this.emit('agentMessageAdded', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans agent:message:added:', error);
      }
    });

    this.socket.on('agent:toggle:minimized', (data) => {
      try {
        this.emit('agentToggleMinimized', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans agent:toggle:minimized:', error);
      }
    });

    // === CURSEUR COLLABORATIF ===
    this.socket.on('user:cursor:updated', (data) => {
      try {
        this.emit('userCursorUpdated', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans user:cursor:updated:', error);
      }
    });

    this.socket.on('runtime:event', (data) => {
      // US-RC-10 : fail-closed — enveloppe invalide = drop + warn, jamais propagée
      if (!isRuntimeEventEnvelope(data)) {
        console.warn('[WebSocket] runtime:event rejeté (enveloppe invalide):', data);
        return;
      }
      try {
        this.emit('runtimeEvent', data);
      } catch (error) {
        console.warn('[WebSocket] Erreur dans runtime:event:', error);
      }
    });
  }

  private scheduleReconnect() {
    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);

    setTimeout(() => {
      // QA 2026-12-07 : backend down -> ne pas tenter ; la sonde reachability relancera.
      if (isBackendDown()) {
        this.wasConnectedBeforeOutage = true;
        return;
      }
      console.debug(`[WebSocket] Tentative de reconnexion ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
      this.connect();
    }, delay);
  }

  // === MÉTHODES PUBLIQUES ===

  public joinWorkspace(workspaceId: string) {
    this.currentWorkspaceId = workspaceId;
    this.connectionState.workspaceId = workspaceId;

    const accessToken = this.readAccessToken();
    if (accessToken && accessToken !== this.lastHandshakeToken) {
      this.reconnectWithFreshAuthToken();
      this.emit('connectionStateChanged', this.connectionState);
      return;
    }

    if (this.socket?.connected) {
      this.socket.emit('workspace:join', workspaceId);
      this.emit('connectionStateChanged', this.connectionState);
    }
  }

  public leaveWorkspace() {
    if (this.socket?.connected && this.currentWorkspaceId) {
      this.socket.emit('workspace:leave', this.currentWorkspaceId);
      this.currentWorkspaceId = null;
      this.connectionState.workspaceId = null;
      this.connectionState.connectedUsers = [];
      this.emit('connectionStateChanged', this.connectionState);
    }
  }

  // Synchronisation agents
  public updateAgentPosition(nodeId: string, position: { x: number; y: number }) {
    if (this.socket?.connected) {
      this.socket.emit('agent:position:update', { nodeId, position });
    }
  }

  public addAgentMessage(nodeId: string, message: ChatMessage) {
    if (this.socket?.connected) {
      this.socket.emit('agent:message:add', { nodeId, message });
    }
  }

  public toggleAgentMinimize(nodeId: string) {
    if (this.socket?.connected) {
      this.socket.emit('agent:toggle:minimize', { nodeId });
    }
  }

  // Curseur collaboratif
  public updateCursor(x: number, y: number) {
    if (this.socket?.connected && this.connectionState.userId) {
      this.socket.emit('user:cursor:update', { x, y, userId: this.connectionState.userId });
    }
  }

  // === EVENT MANAGEMENT ===

  public on(event: string, callback: (...args: never[]) => void) {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(callback);
  }

  public off(event: string, callback: (...args: never[]) => void) {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(callback);
    }
  }

  private emit(event: string, ...args: unknown[]) {
    try {
      const listeners = this.eventListeners.get(event);
      if (listeners) {
        listeners.forEach((callback) => {
          try {
            callback(...args);
          } catch (error) {
            console.warn(`[WebSocket] Erreur dans callback '${event}':`, error);
          }
        });
      }
    } catch (error) {
      console.warn(`[WebSocket] Erreur lors de l'émission '${event}':`, error);
    }
  }

  // === ÉTAT ET NETTOYAGE ===

  public getConnectionState(): ConnectionState {
    return { ...this.connectionState };
  }

  public disconnect() {
    this.isManualDisconnect = true;
    this.leaveWorkspace();
    this.socket?.disconnect();
    this.connectionState.isConnected = false;
    this.connectionState.isConnecting = false;
    this.emit('connectionStateChanged', this.connectionState);
  }

  public reconnect() {
    this.isManualDisconnect = false;
    this.reconnectAttempts = 0;
    this.connect();
  }

  private readAccessToken(): string | null {
    const storedSession = authSessionStorage.read();
    if (storedSession.status !== 'ok') {
      return null;
    }

    return storedSession.data.accessToken || null;
  }

  private reconnectWithFreshAuthToken() {
    if (this.socket) {
      this.isManualDisconnect = true;
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
      this.isManualDisconnect = false;
    }

    this.connectionState.isConnected = false;
    this.connectionState.isConnecting = false;
    this.connect();
  }
}

// Instance singleton
export const webSocketService = new WebSocketService();
export default webSocketService;
