import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import mongoose from 'mongoose';
import { WebSocketManager } from './websocket/WebSocketManager';
import { configureRuntimeEventEmitter } from './services/runtimeEventPublisher.service';
import helmet from 'helmet';
import mongoSanitize from 'express-mongo-sanitize';
import passport from './middleware/auth.middleware';
import { cookieParserLite } from './utils/cookies';
import { connectDatabase, disconnectDatabase } from './config/database';
import config, { validateConfig } from './config/environment';
import { LMSTUDIO_CONFIG } from './config/lmstudio.config';
import lmstudioRoutes from './routes/lmstudio.routes';
import localLLMRoutes from './routes/local-llm.routes';
import authRoutes from './routes/auth.routes';
import workflowsRoutes from './routes/workflows.routes';
import agentPrototypesRoutes from './routes/agent-prototypes.routes';
import agentTemplatesRoutes from './routes/agent-templates.routes';
import agentInstancesRoutes from './routes/agent-instances.routes';
import llmConfigsRoutes from './routes/llm-configs.routes';
import cloudConnectionProfilesRoutes from './routes/cloud-connection-profiles.routes';
import localLLMProfilesRoutes from './routes/local-llm-profiles.routes';
import llmProxyRoutes from './routes/llm-proxy.routes';
import llmCredentialsRoutes from './routes/llm-credentials.routes';
import llmCompletionsRoutes from './routes/llm-completions.routes';
import llmModelsRoutes from './routes/llm-models.routes';
import llmUsageRoutes from './routes/llm-usage.routes';
import userSettingsRoutes from './routes/user-settings.routes';
import userWorkspaceRoutes from './routes/user-workspace.routes';
import workspacesTransitionRoutes from './routes/workspaces.routes';
import workspaceRunsRoutes from './routes/workspaceRuns.routes';
import toolsRoutes from './routes/tools.routes';
import runsRoutes from './routes/runs.routes';
import j10RunsRoutes from './routes/j10Runs.routes';
import j10ArtifactsRoutes from './routes/j10Artifacts.routes';
import j10WorkflowRunsRoutes from './routes/j10WorkflowRuns.routes';
import j10WorkflowDeploymentsRoutes from './routes/j10WorkflowDeployments.routes';
import j10WorkflowTriggersRoutes from './routes/j10WorkflowTriggers.routes';
import j10WebhooksRoutes from './routes/j10Webhooks.routes';
import j10AdminRoutes from './routes/j10Admin.routes';
import j10RuntimeStatusRoutes from './routes/j10RuntimeStatus.routes';
import mediaRoutes from './routes/media.routes';
import sandboxRoutes from './routes/sandbox.routes';
import { initializeDatabase } from './services/databaseInit';
import { createProductionRunWorker } from './services/runtime/productionRunWorker';
import type { DurableRunWorker } from './services/runtime/DurableRunWorker';
import os from 'os';
import { createHash, randomUUID } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { resolve as resolvePath } from 'path';
import {
  activateDockerGatewayWorker,
  closeDockerGatewayWorker,
  isDockerGatewayRequired,
  isDockerGatewayWorkerActive,
} from './services/runtime/DockerGatewayRuntime';
import { DockerGatewayControlClient } from './services/runtime/DockerGatewayControlClient';
import { DockerGatewayFencedAttemptProof } from './services/runtime/DockerGatewayFencedAttemptProof';
import { MongoDockerGatewayAdmission } from './services/runtime/MongoDockerGatewayAdmission';
import { MongoExpiredRunReconciler } from './services/runtime/MongoExpiredRunReconciler';
import { AgentAutoRecoveryService } from './services/runtime/agentAutoRecovery.service';
import { MongoRunVisibilityService } from './services/runtime/runVisibility.service';
import { FenceAndRetryService } from './services/fenceAndRetry.service';
import { configureLogger, logger } from './services/logger';
import { GenericWorkflowWorker } from './services/j10/GenericWorkflowWorker';
import { TriggerScheduler } from './services/j10/triggerScheduler.service';
import { RunEventTailer } from './services/j10/runEventTailer.service';
import { resolveJ10WorkerMode } from './services/j10/workerMode';
import { assertLocalEndpointsAuthEnv } from './services/j10/localEndpointAuthPolicy';
import {
  createRealEffectHandlersFactory,
  isJ10EffectHandlersWired,
  j10EffectHandlersEnvWired,
  setJ10EffectHandlersWired,
} from './services/j10/effectHandlersWiring';
import { WorkflowRuntimeStore } from './services/j10/workflowRuntimeStore';

// SOLID: Valider la configuration au démarrage (fail-fast pattern)
validateConfig();

// US-RC-06: wiring du logger structuré (LOG_LEVEL / NODE_ENV) avant tout log
configureLogger();
logger.info('Logger configuré', { level: logger.level, nodeEnv: process.env.NODE_ENV ?? 'development' });

const isTestEnvironment = process.env.NODE_ENV === 'test';

const app = express();
const PORT = config.port;

// ===== SECURITY MIDDLEWARE =====
// QA 2026-12-04 (vague QA Corrections.md §2a) : les hashes CSP des scripts inline sont
// calculés depuis index.html à la racine du dépôt (aucun hash codé en dur côté serveur,
// donc plus de dérive si index.html évolue) + preamble react-refresh épinglé (injecté
// par @vitejs/plugin-react en DEV uniquement ; inactif en prod build).
const REACT_REFRESH_PREAMBLE_HASH = "'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk='";
const computeInlineScriptHashes = (): string[] => {
  const candidates = [
    // QA 2026-12-04 : le hash doit porter sur le FICHIER SERVÉ (dist/index.html en prod build)
    // avant la source — sinon dérive si le build re-sérialise l'importmap.
    resolvePath(__dirname, '../../../dist/index.html'), // backend/dist/src -> <root>/dist (npm start)
    resolvePath(__dirname, '../../dist/index.html'), // backend/src -> <root>/dist (tsx dev)
    resolvePath(__dirname, '../../../index.html'), // backend/dist/src -> racine dépôt (npm start)
    resolvePath(__dirname, '../../index.html'), // backend/src -> racine dépôt (tsx dev)
    resolvePath(process.cwd(), '../dist/index.html'), // cwd = backend -> <root>/dist
    resolvePath(process.cwd(), '../index.html'), // cwd = backend -> racine dépôt
    resolvePath(process.cwd(), 'index.html'),
  ];
  const htmlPath = candidates.find((candidate) => existsSync(candidate));
  if (!htmlPath) return [];
  const html = readFileSync(htmlPath, 'utf8');
  const hashes: string[] = [];
  const re = /<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    if (match[1].trim().length > 0) {
      hashes.push(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
    }
  }
  return hashes;
};
const SCRIPT_INLINE_HASHES = [...computeInlineScriptHashes(), REACT_REFRESH_PREAMBLE_HASH];

// Helmet: Sécurise les headers HTTP
// US-SEC-07 (J8-SEC) : CSP en **Report-Only uniquement** (jamais bloquante dans cette US —
// le durcissement hors Report-Only est une US séparée, cf. backlog SECURITE §7).
// Le header `Content-Security-Policy-Report-Only` couvre le front servi en prod derrière
// ce backend ; en dev/preview (front Vite sur :4000), le même header est posé par
// vite.config.ts (server.headers / preview.headers) — JAMAIS de <meta> CSP dans
// index.html (interdit par les navigateurs, US-SEC-07).
// Ajustements Monaco (éditeur code) : `worker-src blob:` (workers) + `'wasm-unsafe-eval'`
// (wasm). QA 2026-12-07 : l'importmap CDN inline a été supprimé d'index.html (résidu AI Studio) — plus d'origine externe dans script-src.
// Endpoint de rapport documenté : POST /api/csp-report (voir ci-dessous) — violations
// loguées en métadonnées uniquement, jamais de contenu de prompt stocké.
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      // L3 (chantier sécurité point 5, arbitrage @09 2026-12-31) : CSP **bloquante en
      // PROD uniquement** (`NODE_ENV=production`) — dev/test/preview restent en
      // Report-Only (HMR / react-refresh, header posé par le plugin vite).
      // Jamais 'unsafe-eval' ; Monaco est bundlé ESM (services/monacoSetup.ts), plus
      // de loader AMD CDN (`new Function`/`eval` — erreurs/2026-12-18-qa-ux-atelier-tim-csp.md §0).
      reportOnly: process.env.NODE_ENV !== 'production',
      directives: {
        defaultSrc: ["'self'"],
        // QA 2026-12-03 : scripts inline autorisés par hash (importmap index.html +
        // preamble react-refresh en dev) — pas de 'unsafe-inline'.
        scriptSrc: ["'self'", "'wasm-unsafe-eval'", ...SCRIPT_INLINE_HASHES],
        scriptSrcElem: ["'self'", "'wasm-unsafe-eval'", ...SCRIPT_INLINE_HASHES],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        // L3b (chantier point 5, directive actée @09 + amendement @02, 2026-12-31) :
        // scoping des schémas ws/wss — JAMAIS de schéma nu `ws:`/`wss:` (canal
        // d'exfiltration any-host). Sources ws/wss scopées LOOPBACK uniquement :
        // requis par le client socket.io codé en dur ws://localhost:3001
        // (services/webSocketService.ts:117), que 'self' ne couvre PAS (cross-origin).
        // `http://[::1]:*` comble le gap pré-existant : le front autorise [::1] comme
        // hôte LLM local (utils/localEndpointValidation.ts LOCAL_LOOPBACK_HOSTS).
        // Gate CI anti-régression : scripts/ci/guard-csp-connect-src.mjs
        // (schéma nu ws:/wss:, https: broad ou entrée hors allowlist = FAIL).
        connectSrc: [
          "'self'",
          'ws://localhost:*',
          'ws://127.0.0.1:*',
          'wss://localhost:*',
          'wss://127.0.0.1:*',
          'http://localhost:*',
          'http://127.0.0.1:*',
          'http://[::1]:*',
        ],
        workerSrc: ["'self'", 'blob:'],
        childSrc: ['blob:'],
        frameSrc: ['blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        reportUri: ['/api/csp-report'],
      },
    },
  }),
);

// MongoDB query sanitization (prévention injection NoSQL)
app.use(mongoSanitize());

// Configuration CORS
// In development, accept any localhost port (4000, 5174, 5175, 3000, etc.)
// In production, use FRONTEND_URL env var
const corsOrigin = (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
  if (!origin) {
    // Allow requests with no origin (like mobile apps or curl requests)
    callback(null, true);
    return;
  }

  const isLocalhost = origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:');
  const isProduction = process.env.NODE_ENV === 'production';
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:4000';

  if (isProduction) {
    // Production: strict CORS - only accept configured frontend URL
    if (origin === frontendUrl) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  } else {
    // Development: allow all localhost origins
    if (isLocalhost) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  }
};

app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
    exposedHeaders: ['X-Artifact-Sha256', 'X-Artifact-Destination', 'Content-Disposition'],
  }),
);

// US-J9-00 : limites de body PAR ROUTE (le global passe à 1mb).
// Les uploads média (images base64, jusqu'à 50MB) passent par /api/agent-instances
// (POST /:id/journal, PUT /:id — voir agent-instances.routes.ts) et /api/media :
// limite explicite 50mb sur ces préfixes, enregistrée AVANT le parser global
// (body-parser saute quand req._body est déjà posé par un parser amont).
const MEDIA_BODY_LIMIT = '50mb';
const DEFAULT_BODY_LIMIT = '1mb';
for (const mediaPrefix of ['/api/media', '/api/agent-instances', '/api/workflows/:workflowId/instances']) {
  app.use(mediaPrefix, express.json({ limit: MEDIA_BODY_LIMIT }));
  app.use(mediaPrefix, express.urlencoded({ limit: MEDIA_BODY_LIMIT, extended: true }));
}
// US-J10-08 (Phase 5 — Tim) : webhooks HMAC — body lu EN RAW (Buffer) AVANT le
// parser JSON global : la signature porte sur le corps brut `<ts>.<rawBody>`.
app.use('/api/j10/webhooks', express.raw({ type: () => true, limit: '256kb' }));
app.use(express.json({ limit: DEFAULT_BODY_LIMIT }));
app.use(express.urlencoded({ limit: DEFAULT_BODY_LIMIT, extended: true }));

// ===== COOKIE PARSER (lot L2 : JWT en cookie HttpOnly) =====
// Parsing maison minimal (aucune nouvelle dépendance, locks non touchés) :
// attache req.cookies pour la lecture des cookies d'auth par les middlewares.
app.use(cookieParserLite);

// ===== PASSPORT INITIALIZATION =====
app.use(passport.initialize());

// ===== ROUTES =====
// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Backend is running' });
});

// US-SEC-07 (J8-SEC) : endpoint de rapport CSP (Report-Only), documenté.
// Reçoit les rapports navigateur `POST /api/csp-report` (content-type application/csp-report),
// logue les métadonnées de violation (jamais de contenu) et répond 204.
app.post('/api/csp-report', express.json({ type: ['application/csp-report', 'application/json'], limit: '100kb' }), (req, res) => {
  const report = (req.body as Record<string, unknown> | undefined)?.['csp-report'] as Record<string, unknown> | undefined;
  logger.warn('[CSP-Report-Only] violation', {
    documentUri: report?.['document-uri'],
    violatedDirective: report?.['violated-directive'],
    effectiveDirective: report?.['effective-directive'],
    blockedUri: report?.['blocked-uri'],
    disposition: report?.['disposition'],
  });
  res.status(204).end();
});

app.get('/api/health/ready', (_req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  const workerState = runWorker?.getState() ?? (isTestEnvironment ? 'disabled' : 'not_started');
  const workerReady = isTestEnvironment || workerState === 'running';
  const gatewayReady = !isDockerGatewayRequired() || isDockerGatewayWorkerActive();
  const ready = databaseReady && workerReady && gatewayReady;

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    components: {
      database: databaseReady ? 'connected' : 'unavailable',
      durableRunWorker: workerState,
      dockerGateway: gatewayReady ? (isDockerGatewayRequired() ? 'active' : 'optional') : 'unavailable',
    },
    ...(runWorker?.getFailure() ? { workerFailure: runWorker.getFailure() } : {}),
  });
});

// Auth routes (Jalon 2)
app.use('/api/auth', authRoutes);

// Workflow routes (Jalon 3 - Phase 1)
// ⭐ FIX: Monter agentInstancesRoutes AVANT workflowsRoutes pour éviter le conflit /:id/*
// Le chemin spécifique /workflows/:workflowId/instances doit être prioritaire
app.use('/api/workflows/:workflowId/instances', agentInstancesRoutes);
// ⭐ JALON 4.9 FIX: Mount also on /api/agent-instances for direct access (PUT, GET by ID)
// Routes that require workflowId will return 400 if missing (see agent-instances.routes.ts)
app.use('/api/agent-instances', agentInstancesRoutes);
app.use('/api/workflows', workflowsRoutes);
app.use('/api/agent-prototypes', agentPrototypesRoutes);
app.use('/api/agent-templates', agentTemplatesRoutes);

// LLM routes (Jalon 3 - Phase 2)
app.use('/api/llm-configs', llmConfigsRoutes);
app.use('/api/cloud-connection-profiles', cloudConnectionProfilesRoutes);
app.use('/api/local-llm-profiles', localLLMProfilesRoutes);
app.use('/api/llm/credentials', llmCredentialsRoutes);
app.use('/api/llm/usage', llmUsageRoutes);
// J8-SEC / US-SEC-03 : proxy LLM unifié SSE (avant llm-proxy.routes, qui ne gère plus que validate-provider + 410)
app.use('/api/llm', llmCompletionsRoutes);
// J9-LLM / US-J9-02 : catalogue de modèles hybride (avant llm-proxy.routes)
app.use('/api/llm', llmModelsRoutes);
app.use('/api/llm', llmProxyRoutes);

// Local LLM detection routes (new architecture - Option C Hybrid)
app.use('/api/local-llm', localLLMRoutes);

// User settings routes (Jalon 4 - Phase 3)
app.use(userSettingsRoutes);

// User workspace composite routes (Jalon 4 - Phase 4: Hydration)
app.use('/api/user', userWorkspaceRoutes);
app.use('/api/workspaces', workspacesTransitionRoutes);
app.use('/api/workspaces', workspaceRunsRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/runs', runsRoutes);
// J10-RUNTIME (US-J10-17) : métriques minimales du worker (admin uniquement) —
// monté AVANT les routers `/api/j10` génériques pour éviter tout shadowing
app.use('/api/j10/admin', j10AdminRoutes);
// J10-RUNTIME (US-EZIM-G1-04, Gate 1) : statut global du runtime réel (lecture
// seule, requireAuth) — monté AVANT les routers `/api/j10` génériques pour éviter
// tout shadowing de `/runtime/status`
app.use('/api/j10', j10RuntimeStatusRoutes);
// J10-RUNTIME (US-J10-04) : artefacts de run — références relatives uniquement
app.use('/api/j10/runs', j10RunsRoutes);
app.use('/api/j10/workspaces', j10ArtifactsRoutes);
// J10-RUNTIME (US-J10-05) : déclenchement manuel + lecture run interactif
app.use('/api/j10', j10WorkflowRunsRoutes);
// J10-RUNTIME (US-J10-07) : releases immuables + activation transactionnelle + kill switch
app.use('/api/j10', j10WorkflowDeploymentsRoutes);
app.use('/api/j10', j10WorkflowTriggersRoutes);
// J10-RUNTIME (US-J10-08, Phase 5 — Tim) : webhooks HMAC `POST /api/j10/webhooks/:triggerKey`
app.use('/api/j10', j10WebhooksRoutes);

// ⭐ NOUVEAU: Routes média (stockage images, fichiers générés par agents)
app.use('/api/media', mediaRoutes);

// ⭐ Tools V2 — Bibliothèque de fonctions personnalisées (Phil Robot)
app.use('/api/sandbox', sandboxRoutes);

// Routes proxy LMStudio (legacy)
app.use('/api/lmstudio', lmstudioRoutes);

// Créer le serveur HTTP
const httpServer = createServer(app);
const lmStudioRequestTimeoutMs = LMSTUDIO_CONFIG.STREAM_FIRST_BYTE_TIMEOUT_MS + 10_000;

// Align HTTP server timeouts with local LLM long-running streaming paths.
httpServer.headersTimeout = Math.max(httpServer.headersTimeout, lmStudioRequestTimeoutMs + 1_000);
httpServer.requestTimeout = Math.max(httpServer.requestTimeout, lmStudioRequestTimeoutMs);
httpServer.keepAliveTimeout = Math.max(httpServer.keepAliveTimeout, 65_000);

let wsManager: WebSocketManager | null = null;
let isShuttingDown = false;
let runWorker: DurableRunWorker | null = null;
let j10Worker: GenericWorkflowWorker | null = null;
let j10Scheduler: TriggerScheduler | null = null;
let j10EventTailer: RunEventTailer | null = null;

function ensureWebSocketManager(): WebSocketManager {
  if (!wsManager) {
    wsManager = new WebSocketManager(httpServer);
    configureRuntimeEventEmitter({
      emitRuntimeEvent: (workspaceId, event) => wsManager?.emitRuntimeEvent(workspaceId, event) ?? false,
    });
  }

  return wsManager;
}

let serverStarted = false;

// ===== DÉMARRAGE DU SERVEUR =====
async function startServer() {
  if (serverStarted) {
    return httpServer;
  }

  // L1-3b (chantier sécurité 2026-12-31) : fail-closed au bootstrap — en mode
  // `dedicated`, LOCAL_ENDPOINTS_REQUIRE_AUTH=true est obligatoire (routes
  // endpoints locaux en requireAuth). En cas de violation : log + exit(1).
  try {
    assertLocalEndpointsAuthEnv();
  } catch (error) {
    logger.error('[Security L1-3b] Bootstrap refusé (LOCAL_ENDPOINTS_REQUIRE_AUTH) :', error);
    process.exit(1);
  }

  try {
    ensureWebSocketManager();
    let databaseInitialized = false;

    // Tentative connexion MongoDB (non-bloquante pour Jalon 1)
    try {
      await connectDatabase();

      // Initialize database schema, collections, and indexes (Code-First approach)
      // This runs AFTER successful MongoDB connection
      await initializeDatabase();
      databaseInitialized = true;
    } catch {
      logger.warn('⚠️  MongoDB non disponible - Mode Guest uniquement');
      logger.warn('   Pour activer le mode Authenticated, démarrer MongoDB :');
      logger.warn('   - Windows: Installer MongoDB Community Server');
      logger.warn('   - Docker: docker run -d -p 27017:27017 --name mongodb mongo:6');
      logger.warn('');
    }

    if (!isTestEnvironment && databaseInitialized) {
      const gatewaySocket = process.env.DOCKER_GATEWAY_SOCKET?.trim();
      if (isDockerGatewayRequired() && !gatewaySocket) {
        throw new Error('DOCKER_GATEWAY_SOCKET is required in production; direct Docker access is disabled');
      }
      if (gatewaySocket) {
        await activateDockerGatewayWorker(gatewaySocket, `backend:${os.hostname()}:${process.pid}:${randomUUID()}`);
        const gatewayAdmission = new MongoDockerGatewayAdmission();
        const gatewayControl = new DockerGatewayControlClient({ socketPath: gatewaySocket });
        const runVisibility = new MongoRunVisibilityService();
        const fenceAndRetryService = new FenceAndRetryService(
          gatewayControl,
          gatewayAdmission,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          runVisibility,
        );
        const recovery = await new MongoExpiredRunReconciler(
          new DockerGatewayFencedAttemptProof(gatewayAdmission, gatewayControl),
          undefined,
          undefined,
          new AgentAutoRecoveryService(fenceAndRetryService),
          runVisibility,
        ).reconcile();
        if (recovery.unresolved > 0 || recovery.lockCleanupPending > 0 || recovery.autoRecovered > 0) {
          logger.warn('[Backend startup] Some expired runs remain quarantined after Docker reconciliation', recovery);
        }
      }
      runWorker = createProductionRunWorker();
      runWorker.start();
      // US-J10-17 : relais socket des events J10 depuis le PROCESS API — dans
      // les deux modes (embedded OU dedicated) c'est l'API qui porte le relais
      // (le worker dédié n'a aucun câblage socket). Le tailer ne démarre que si
      // le wsManager existe ; sinon il n'émet rien. Démarre/arrête proprement
      // avec le serveur (comme TriggerScheduler.start()).
      j10EventTailer = new RunEventTailer({
        emitter: {
          emitRuntimeEvent: (workspaceId, event) => wsManager?.emitRuntimeEvent(workspaceId, event) ?? false,
        },
      });
      j10EventTailer.start();
      // US-J10-03 : worker J10 embedded (décision 2026-12-08) — tâche async de
      // fond, ne bloque jamais la boucle Express ; en J10_WORKER_MODE=dedicated
      // (prod) le worker tourne dans son propre process (scripts/j10WorkerMain).
      if (resolveJ10WorkerMode() === 'embedded') {
        // US-J10-21 (C1) : câblage des VRAIS handlers d'effets quand le process
        // démarre avec `J10_EFFECT_HANDLERS=wired` — fabrique par run (provider/
        // model/ownerUserId résolus depuis le run, llmCaller = proxy BFF).
        // Sinon le stub borné reste en place ET le garde-fou fail-closed
        // (prod + stub → failed/security) reste en backstop ; l'activation d'un
        // déploiement est refusée 422 RUNTIME_NOT_WIRED tant que non câblé.
        const wired = j10EffectHandlersEnvWired();
        setJ10EffectHandlersWired(wired);
        const j10Store = new WorkflowRuntimeStore();
        // US-J10-08 : le scheduler de triggers (CRON persisté Mongo + admission
        // concurrence bornée + circuit breaker) partage le store du worker ; le
        // hook `onRunSettled` alimente le circuit breaker des triggers.
        j10Scheduler = new TriggerScheduler({ store: j10Store });
        j10Worker = new GenericWorkflowWorker({
          store: j10Store,
          ...(wired ? { effectHandlersFactory: createRealEffectHandlersFactory({ store: j10Store }) } : {}),
          onRunSettled: (runId, status) => {
            void j10Scheduler?.recordRunOutcome(runId, status).catch(() => undefined);
          },
        });
        if (wired) {
          logger.info("[J10 worker] vrais handlers d'effets CÂBLÉS (J10_EFFECT_HANDLERS=wired)", {
            workerId: j10Worker.id,
            runtimeWired: isJ10EffectHandlersWired(),
          });
        }
        j10Worker.start();
        j10Scheduler.start();
      }
    }

    // Démarrer le serveur HTTP (même sans MongoDB)
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen({ port: PORT, ...(process.env.HOST ? { host: process.env.HOST } : {}) }, () => {
        serverStarted = true;

        if (!isTestEnvironment) {
          logger.debug('\n✨ ===== A-IR-DD2 BACKEND DÉMARRÉ ===== ✨');
          logger.debug(`🚀 Serveur HTTP: http://localhost:${PORT}`);
          logger.debug('📡 WebSocket prêt pour les connexions');
          logger.debug(`🔐 Mode: ${process.env.NODE_ENV || 'development'}`);
          logger.debug('✅ Jalon 1: Infrastructure prête (MongoDB + Encryption)');
          logger.debug('✅ Jalon 2: Authentification JWT (Passport + Zod)');
          logger.debug('🔓 Mode Guest: OPÉRATIONNEL (Python tools, WebSocket)');
          logger.debug('🔐 Mode Auth: DISPONIBLE (/api/auth/*)');
          logger.debug('═══════════════════════════════════════════\n');
        }

        resolve();
      });
    });

    return httpServer;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'EADDRINUSE') {
      logger.error(`❌ Port ${PORT} is already in use.`);
      logger.error('   Another backend process is likely still running.');
      logger.error('   Windows check: Get-NetTCPConnection -LocalPort 3001 -State Listen');
      logger.error('   Then stop it with: Stop-Process -Id <PID>');
    }
    logger.error('💀 Erreur critique au démarrage:', error);
    process.exit(1);
  }
}

async function stopServer() {
  const shutdownErrors: string[] = [];

  if (serverStarted) {
    try {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          serverStarted = false;
          resolve();
        });
      });
    } catch (error) {
      shutdownErrors.push(`HTTP server: ${describeShutdownError(error)}`);
    }
  }

  if (runWorker) {
    try {
      await runWorker.stop();
    } catch (error) {
      shutdownErrors.push(`Durable run worker: ${describeShutdownError(error)}`);
    } finally {
      runWorker = null;
    }
  }

  if (j10Worker) {
    try {
      await j10Worker.stop();
    } catch (error) {
      shutdownErrors.push(`J10 worker: ${describeShutdownError(error)}`);
    } finally {
      j10Worker = null;
    }
  }

  if (j10Scheduler) {
    try {
      await j10Scheduler.stop();
    } catch (error) {
      shutdownErrors.push(`J10 scheduler: ${describeShutdownError(error)}`);
    } finally {
      j10Scheduler = null;
    }
  }

  if (j10EventTailer) {
    try {
      await j10EventTailer.stop();
    } catch (error) {
      shutdownErrors.push(`J10 event tailer: ${describeShutdownError(error)}`);
    } finally {
      j10EventTailer = null;
    }
  }

  if (isDockerGatewayWorkerActive()) {
    try {
      await closeDockerGatewayWorker();
    } catch (error) {
      shutdownErrors.push(`Docker gateway worker epoch: ${describeShutdownError(error)}`);
    }
  }

  if (wsManager) {
    try {
      await wsManager.close();
    } catch (error) {
      shutdownErrors.push(`WebSocket manager: ${describeShutdownError(error)}`);
    } finally {
      wsManager = null;
      configureRuntimeEventEmitter(null);
    }
  }

  try {
    await disconnectDatabase();
  } catch (error) {
    shutdownErrors.push(`MongoDB connection: ${describeShutdownError(error)}`);
  }

  if (shutdownErrors.length > 0) {
    throw new Error(`Backend shutdown did not complete cleanly: ${shutdownErrors.join('; ')}`);
  }
}

function describeShutdownError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function shutdown(signal: string) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  if (!isTestEnvironment) {
    logger.debug(`\n🛑 Received ${signal}. Shutting down backend gracefully...`);
  }

  try {
    await stopServer();
    process.exit(0);
  } catch (error) {
    logger.error('💥 Graceful shutdown failed:', error);
    process.exit(1);
  }
}

function registerShutdownHandlers() {
  const shutdownSignals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
  if (process.platform === 'win32') {
    shutdownSignals.push('SIGBREAK');
  }

  shutdownSignals.forEach((signal) => {
    process.on(signal, () => {
      void shutdown(signal);
    });
  });
}

// Lancer le serveur uniquement en exécution directe
if (require.main === module) {
  registerShutdownHandlers();
  void startServer();
}

export { app, startServer, stopServer, httpServer };
