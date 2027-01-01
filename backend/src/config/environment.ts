import { logger } from '../services/logger';
import dotenv from 'dotenv';
import path from 'path';

const isTestEnvironment = process.env.NODE_ENV === 'test';
const legacyEnvWarnings: string[] = [];

// Charger .env - chercher à partir du répertoire src et remonter
// src est à src/, donc ../ = backend/, ../../ = racine du projet
const envPath = path.resolve(__dirname, '../../.env');
if (!isTestEnvironment) {
  logger.debug(`📁 Loading .env from: ${envPath}`);
}

const result = dotenv.config({
  path: envPath,
});

if (result.error) {
  if (!isTestEnvironment) {
    logger.warn('⚠️  .env file not found - using environment variables');
  }
}

function readCanonicalEnv(key: string, legacyKeys: string[] = []): string {
  const directValue = process.env[key]?.trim();
  if (directValue) {
    return directValue;
  }

  for (const legacyKey of legacyKeys) {
    const legacyValue = process.env[legacyKey]?.trim();
    if (legacyValue) {
      legacyEnvWarnings.push(`${legacyKey} is deprecated. Rename it to ${key}.`);
      return legacyValue;
    }
  }

  return '';
}

/**
 * Configuration centralisée
 * Principe: Single Responsibility - une source de vérité pour la config
 */
export const config = {
  // Application
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3001', 10),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:4000',

  // Database
  mongodbUri: process.env.MONGODB_URI || '',
  mongodbTestUri: process.env.MONGODB_TEST_URI || '',

  // Security - Secrets (Dependency Injection pattern)
  jwt: {
    secret: readCanonicalEnv('JWT_SECRET'),
    // Lot R1 (point 5-bis) : défaut aligné sur la durée de vie du cookie
    // access_token (1h, utils/cookies.ts) et sur `.env.example` — 24h créait un
    // écart JWT vs cookie. Refresh 7j inchangé.
    expiration: readCanonicalEnv('JWT_EXPIRATION', ['JWT_EXPIRY']) || '1h',
    refreshSecret: readCanonicalEnv('REFRESH_TOKEN_SECRET', ['JWT_REFRESH_SECRET']),
    refreshExpiration: process.env.REFRESH_TOKEN_EXPIRATION || '7d',
  },

  encryption: {
    key: process.env.ENCRYPTION_KEY || '',
  },

  bcrypt: {
    rounds: parseInt(process.env.BCRYPT_ROUNDS || '10', 10),
  },

  // J10-RUNTIME (US-J10-04) : racine de stockage filesystem des RunWorkspace
  // (`<storageRoot>/runs/<runId>/`). Ne JAMAIS exposer tel quel au navigateur.
  // US-EZIM-G0-01 (Gate 0) : default inchangé — `backend/storage/j10` ; la variable
  // `J10_STORAGE_ROOT` est documentée par mode dans `.env.example` et doit rester
  // writable par le process (sonde `runtime:check`). Aucun changement de valeur ici.
  j10: {
    storageRoot: process.env.J10_STORAGE_ROOT?.trim() || path.resolve(__dirname, '../../storage/j10'),
  },

  runtime: {
    nodeExecutable: process.env.RUNTIME_NODE_EXECUTABLE || process.execPath || 'node',
    pythonExecutables: (process.env.RUNTIME_PYTHON_EXECUTABLES || 'python3,python')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    dockerExecutable: process.env.RUNTIME_DOCKER_EXECUTABLE || 'docker',
    nodeRuntimeImage: process.env.RUNTIME_NODE_IMAGE || 'airdd2-runtime-node:24.19.0-ubuntu-noble',
    pythonRuntimeImage: process.env.RUNTIME_PYTHON_IMAGE || 'airdd2-runtime-python:3.12-ubuntu-noble',
    pythonProvisioningImage: process.env.RUNTIME_PYTHON_PROVISIONING_IMAGE || 'airdd2-python-provisioning:3.12-ubuntu-noble',
    probeTimeoutMs: parseInt(process.env.RUNTIME_PROBE_TIMEOUT_MS || '8000', 10),
    provisionTimeoutMs: parseInt(process.env.RUNTIME_PROVISION_TIMEOUT_MS || '120000', 10),
    nativePythonProvisionOnStartup: (process.env.RUNTIME_NATIVE_PYTHON_PROVISION_ON_STARTUP || 'true').toLowerCase() !== 'false',
  },
};

/**
 * Valider les secrets critiques au démarrage
 * Principe: Fail-fast - détecter les erreurs de configuration au démarrage
 */
export function validateConfig(): void {
  const required = [
    { key: 'MONGODB_URI', value: config.mongodbUri },
    { key: 'JWT_SECRET', value: config.jwt.secret },
    { key: 'ENCRYPTION_KEY', value: config.encryption.key },
  ];

  if (!isTestEnvironment) {
    required.push({ key: 'REFRESH_TOKEN_SECRET', value: config.jwt.refreshSecret });
  }

  const missing = required.filter((r) => !r.value);

  if (missing.length > 0) {
    logger.error('❌ CRITICAL: Missing required environment variables:');
    missing.forEach((m) => logger.error(`   - ${m.key}`));
    logger.error('\nPlease check your .env file or environment variables');
    process.exit(1);
  }

  if (!isTestEnvironment && config.jwt.refreshSecret === config.jwt.secret) {
    logger.error('❌ CRITICAL: REFRESH_TOKEN_SECRET must be configured and different from JWT_SECRET');
    process.exit(1);
  }

  if (config.bcrypt.rounds < 10) {
    logger.error('❌ CRITICAL: BCRYPT_ROUNDS must be at least 10');
    process.exit(1);
  }

  if (!isTestEnvironment) {
    if (legacyEnvWarnings.length > 0) {
      logger.warn('⚠️  Legacy environment variables detected:');
      legacyEnvWarnings.forEach((warning) => logger.warn(`   - ${warning}`));
    }
    logger.debug('✅ Configuration validated');
  }
}

export default config;
