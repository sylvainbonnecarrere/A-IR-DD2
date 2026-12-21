// types.ts
import React from 'react';

import type { LLMExecutionConfig } from './types/llm/modelDescriptor.types';

export enum LLMProvider {
  Gemini = 'Gemini',
  OpenAI = 'OpenAI',
  Mistral = 'Mistral',
  Anthropic = 'Anthropic',
  Grok = 'Grok',
  Perplexity = 'Perplexity',
  Qwen = 'Qwen',
  Kimi = 'Kimi K2',
  DeepSeek = 'DeepSeek',
  GLM = 'GLM', // US-J9-07 : 10e provider (Zhipu) — parité backend providerUtils
  AmazonBedrock = 'Amazon Bedrock', // US-J9-20 : 11e provider (AWS SigV4, proxy uniquement)
  LMStudio = 'LLM local (on premise)',
  ArcLLM = 'Arc-LLM',
}

export enum LLMCapability {
  Chat = 'Chat',
  FileUpload = 'File Analysis',
  URLAnalysis = 'URL Analysis',
  ImageGeneration = 'Image Generation',
  ImageModification = 'Image Modification',
  WebSearch = 'Web Search',
  FunctionCalling = 'Function Calling',
  OutputFormatting = 'Output Formatting',
  Embedding = 'Embedding',
  OCR = 'OCR',
  Reasoning = 'Reasoning Mode',
  CacheOptimization = 'Cache Optimization',
  CodeSpecialization = 'Code Specialization',
  // Arc-LLM specific capabilities
  VideoGeneration = 'Video Generation',
  MapsGrounding = 'Maps Grounding',
  WebSearchGrounding = 'Web Search Grounding', // Distinct from basic WebSearch

  // 🆕 Anthropic Claude 4 - Core Capabilities
  ExtendedThinking = 'Extended Thinking', // Raisonnement étendu avec thinking blocks
  PDFSupport = 'PDF Support', // Support natif des documents PDF
  StructuredOutputs = 'Structured Outputs', // Sorties structurées avec validation JSON Schema

  // 🆕 Anthropic Claude 4 - Tools (natifs côté Anthropic)
  WebFetchTool = 'Web Fetch Tool', // Récupération de contenu web (Anthropic exécute)
  WebSearchToolAnthropic = 'Web Search Tool (Anthropic)', // Recherche web native (Anthropic exécute)
}

export interface LLMConfig {
  provider: LLMProvider;
  enabled: boolean;
  apiKey?: string; // For cloud providers (encrypted on backend) — J8-SEC: jamais rempli côté client en mode authentifié (zero-secret)
  localEndpoint?: string; // For local providers (plaintext URL, not encrypted)
  capabilities: { [key in LLMCapability]?: boolean };
  hasApiKey?: boolean; // Flag: API key exists (J8-SEC: statut /api/llm/credentials/status, jamais la valeur)
  hasLocalEndpoint?: boolean; // Flag: local endpoint exists
  isLocalProvider?: boolean; // Flag: provider is local (not cloud)
  needsReconfig?: boolean; // True when backend decryption failed (encryption key mismatch)
  serverCapabilities?: string[]; // J8-SEC / US-SEC-05: capabilities brutes déclarées par l'adapter serveur (/credentials/status, ex. ['chat','tools','web_search'])
  maskedHint?: string; // J8-SEC / US-SEC-05: empreinte masquée de la clé stockée côté serveur (jamais la clé)
}

export type HistoryLimitKey = 'char' | 'word' | 'token' | 'sentence' | 'message';

export type HistoryLimitValues = Record<HistoryLimitKey, number>;

export type HistoryLimitEnabledMap = Record<HistoryLimitKey, boolean>;

export interface HistoryConfig {
  enabled: boolean;
  llmProvider: LLMProvider;
  model: string;
  role: string;
  systemPrompt: string;
  limits: HistoryLimitValues;
  enabledLimits: HistoryLimitEnabledMap;
}

export interface InvisibleHistorySummaryState {
  summary: string;
  coveredThroughMessageId: string;
  updatedAt: string;
}

// ⭐ US-RC-02 lot 1 : contrat JSON Schema (frontière tools/providers) à la place de `any`
export type JsonSchema = {
  type?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
  enum?: unknown[];
  [key: string]: unknown;
};

export interface Tool {
  name: string;
  description: string;
  parameters: JsonSchema; // JSON Schema object
  outputSchema?: JsonSchema; // JSON Schema for the tool's return value
}

export type OutputFormat =
  | 'json'
  | 'xml'
  | 'yaml'
  | 'shell'
  | 'powershell'
  | 'python'
  | 'html'
  | 'css'
  | 'javascript'
  | 'typescript'
  | 'php'
  | 'sql'
  | 'mysql'
  | 'mongodb';

export interface OutputConfig {
  enabled: boolean;
  format: OutputFormat;
  useCodestralCompletion?: boolean;
  // JSON Schema validation for structured outputs
  schema?: object;
}

export type WebSearchEngine = 'duckduckgo.com' | 'bing.com' | 'google.com' | 'baidu.com' | 'qwant.com';

export type WebSearchRerankStrategy = 'Fast' | 'Deep';

export const DEFAULT_WEB_SEARCH_MAX_CONTEXT_TOKENS = 4000;

export interface WebSearchParams {
  nb_request_transformation: number;
  request_list: boolean;
  max_uses: number;
  cross_lingual_search: boolean;
  web_engine_search: boolean;
  web_engine: WebSearchEngine;
  web_engine_nb_result_select: number;
  dig_snippet: boolean;
  allowed_domains: string[];
  query_transformation: string;
  reranking_prompt: string;
  relevance_threshold: number;
  rerank_strategy: WebSearchRerankStrategy;
  max_context_tokens?: number;
}

export const defaultWebSearchQueryTransformationPrompt = `Transforme la demande utilisateur en requête web concise.
Retourne uniquement une ligne de mots-clés utiles, sans phrase ni commentaire.
Résous date, lieu et spécialisation à partir du contexte si disponible.
CONTEXTE={{system_context}}
INPUT={{user_query}}`;

export const defaultWebSearchRerankingPrompt = `# ROLE
Tu es le "Information Juror", un expert en analyse de pertinence et en vérification de faits. Ta mission est de classer des sources web en fonction de leur utilité réelle pour répondre à une intention spécifique.

# PARAMÈTRES D'ENTRÉE
- INTENTION_INITIALE : {{user_query}}

# CRITÈRES D'ÉVALUATION (Score sur 10)
1. ADÉQUATION : La source contient-elle une réponse directe ou des données pivots pour l'intention ?
2. FRAÎCHEUR : La date de la source est-elle cohérente avec la temporalité de la demande ?
3. DENSITÉ : Ratio informations utiles / bruit publicitaire ou remplissage.

# FORMAT DE SORTIE (STRICT JSON)
{
  "relevance_score": [0-10],
  "reasoning": "Explication en 10 mots max",
  "critical_fragment": "Le passage exact contenant l'info clé"
}`;

export const defaultWebSearchParams: WebSearchParams = {
  nb_request_transformation: 1,
  request_list: false,
  max_uses: 5,
  cross_lingual_search: false,
  web_engine_search: true,
  web_engine: 'duckduckgo.com',
  web_engine_nb_result_select: 3,
  dig_snippet: false,
  allowed_domains: [],
  query_transformation: defaultWebSearchQueryTransformationPrompt,
  reranking_prompt: defaultWebSearchRerankingPrompt,
  relevance_threshold: 7,
  rerank_strategy: 'Fast',
};

/**
 * Configuration granulaire de persistance par agent.
 * `workspace` est le vocabulaire produit cible.
 * `local` reste un alias legacy accepte uniquement aux bords de compatibilite.
 */
export type MediaStorageType = 'db' | 'workspace' | 'cloud';
export type LegacyMediaStorageType = 'local';
export type AcceptedMediaStorageType = MediaStorageType | LegacyMediaStorageType;

export function normalizeMediaStorageType(value?: AcceptedMediaStorageType | 'database' | null): MediaStorageType {
  switch (value) {
    case 'workspace':
    case 'cloud':
    case 'db':
      return value;
    case 'local':
      return 'workspace';
    case 'database':
    default:
      return 'db';
  }
}

export function toPersistedMediaStorageType(value?: AcceptedMediaStorageType | 'database' | null): 'db' | 'local' | 'cloud' {
  const normalized = normalizeMediaStorageType(value);

  switch (normalized) {
    case 'workspace':
      return 'local';
    case 'cloud':
      return 'cloud';
    case 'db':
    default:
      return 'db';
  }
}

export function normalizePersistenceConfig(config?: Partial<PersistenceConfig> | null): PersistenceConfig {
  const {
    cloudConnectionProfileId: rawCloudConnectionProfileId,
    cloudStorageConfig: rawCloudStorageConfig,
    ...remainingConfig
  } = (config || {}) as Partial<PersistenceConfig> & {
    cloudConnectionProfileId?: string | null;
    cloudStorageConfig?: CloudStorageConfig | null;
  };
  const saveMedia = config?.saveMedia ?? defaultPersistenceConfig.saveMedia;
  const mediaStorage = normalizeMediaStorageType(config?.mediaStorage);
  const allowWorkspaceWrite = !saveMedia ? false : mediaStorage === 'workspace' ? true : (config?.allowWorkspaceWrite ?? true);
  const cloudConnectionProfileId =
    typeof rawCloudConnectionProfileId === 'string' && rawCloudConnectionProfileId.trim().length > 0
      ? rawCloudConnectionProfileId
      : undefined;
  const cloudStorageConfig =
    rawCloudStorageConfig && typeof rawCloudStorageConfig === 'object' && typeof rawCloudStorageConfig.provider === 'string'
      ? rawCloudStorageConfig
      : undefined;

  return {
    ...defaultPersistenceConfig,
    ...remainingConfig,
    saveMedia,
    mediaStorage,
    allowWorkspaceWrite,
    ...(cloudConnectionProfileId ? { cloudConnectionProfileId } : {}),
    ...(cloudStorageConfig ? { cloudStorageConfig } : {}),
  };
}

export interface PersistenceConfigApiPayload {
  saveChat?: boolean;
  saveChatHistory?: boolean;
  saveErrors?: boolean;
  saveHistorySummary?: boolean;
  saveLinks?: boolean;
  saveTasks?: boolean;
  saveTaskExecution?: boolean;
  saveMedia?: boolean;
  mediaStorage?: MediaStorageType;
  allowWorkspaceWrite?: boolean;
  cloudConnectionProfileId?: string;
  retentionDays?: number;
}

export function sanitizePersistenceConfigForApi(
  config?:
    | (Partial<PersistenceConfig> & {
        saveChatHistory?: boolean | null;
        saveTaskExecution?: boolean | null;
        retentionDays?: number | null;
        cloudConnectionProfileId?: string | null;
        cloudStorageConfig?: CloudStorageConfig | null;
      })
    | null,
): PersistenceConfigApiPayload | undefined {
  if (!config) {
    return undefined;
  }

  const normalized = normalizePersistenceConfig(config);
  const retentionDays =
    typeof config.retentionDays === 'number' && Number.isInteger(config.retentionDays) && config.retentionDays > 0
      ? config.retentionDays
      : undefined;

  return {
    saveChat: normalized.saveChat,
    ...(typeof config.saveChatHistory === 'boolean' ? { saveChatHistory: config.saveChatHistory } : {}),
    saveErrors: normalized.saveErrors,
    saveHistorySummary: normalized.saveHistorySummary,
    saveLinks: normalized.saveLinks,
    saveTasks: normalized.saveTasks,
    ...(typeof config.saveTaskExecution === 'boolean' ? { saveTaskExecution: config.saveTaskExecution } : {}),
    saveMedia: normalized.saveMedia,
    mediaStorage: normalized.mediaStorage,
    allowWorkspaceWrite: normalized.allowWorkspaceWrite,
    ...(typeof normalized.cloudConnectionProfileId === 'string' ? { cloudConnectionProfileId: normalized.cloudConnectionProfileId } : {}),
    ...(retentionDays !== undefined ? { retentionDays } : {}),
  };
}

export function summarizePersistenceConfig(config?: Partial<PersistenceConfig> | null) {
  const normalized = normalizePersistenceConfig(config);

  return {
    saveChat: normalized.saveChat,
    saveErrors: normalized.saveErrors,
    saveMedia: normalized.saveMedia,
    mediaStorage: normalized.mediaStorage,
    allowWorkspaceWrite: normalized.allowWorkspaceWrite,
    cloudConnectionProfileId: normalized.cloudConnectionProfileId ?? null,
    hasCloudStorageConfig: !!normalized.cloudStorageConfig,
    cloudProvider: normalized.cloudStorageConfig?.provider ?? null,
  };
}

/**
 * Types pour le stockage cloud (S3/GCS)
 */
export type CloudProvider = 's3' | 'gcs';

/** Configuration Amazon S3 / MinIO */
export interface S3StorageConfig {
  accessKeyId: string;
  secretAccessKey: string; // Chiffré côté backend avant stockage
  region: string;
  bucketName: string;
  endpoint?: string; // Pour MinIO / LocalStack
  forcePathStyle?: boolean;
  keyPrefix?: string;
}

/** Configuration Google Cloud Storage */
export interface GCSStorageConfig {
  projectId: string;
  bucketName: string;
  serviceAccountKey?: string; // JSON stringifié, chiffré backend
  location?: string;
  keyPrefix?: string;
}

/** Configuration cloud complète (discriminated union) */
export interface CloudStorageConfig {
  provider: CloudProvider;
  s3?: S3StorageConfig;
  gcs?: GCSStorageConfig;
}

export type CloudConnectionStatusState = 'configured' | 'invalid' | 'missing_secret' | 'never_tested' | 'disabled';

export interface CloudConnectionProfileStatus {
  state: CloudConnectionStatusState;
  lastValidatedAt?: string | null;
  lastErrorCode?: string | null;
  lastValidationMessage?: string | null;
}

export interface CloudConnectionProfileTarget {
  bucketName: string;
  region?: string | null;
  endpoint?: string | null;
  forcePathStyle?: boolean;
  keyPrefix?: string | null;
  projectId?: string | null;
  location?: string | null;
}

export interface CloudConnectionProfileSecretSummary {
  accessKeyIdMasked?: string | null;
  secretAccessKeyPresent?: boolean;
  serviceAccountEmailMasked?: string | null;
  serviceAccountKeyPresent?: boolean;
}

export interface CloudConnectionProfile {
  id: string;
  displayName: string;
  provider: CloudProvider;
  enabled: boolean;
  hasSecretMaterial: boolean;
  target: CloudConnectionProfileTarget;
  status: CloudConnectionProfileStatus;
  secretSummary: CloudConnectionProfileSecretSummary;
  createdAt?: string;
  updatedAt?: string;
}

export interface CloudConnectionProfileSecretInput {
  accessKeyId?: string;
  secretAccessKey?: string;
  serviceAccountKey?: string;
}

export interface CloudConnectionProfileDraft extends CloudConnectionProfile {
  secretInput?: CloudConnectionProfileSecretInput;
}

/** Régions AWS S3 disponibles */
export const S3_REGIONS = [
  { value: 'us-east-1', label: 'US East (N. Virginia)' },
  { value: 'us-east-2', label: 'US East (Ohio)' },
  { value: 'us-west-1', label: 'US West (N. California)' },
  { value: 'us-west-2', label: 'US West (Oregon)' },
  { value: 'eu-west-1', label: 'EU (Ireland)' },
  { value: 'eu-west-2', label: 'EU (London)' },
  { value: 'eu-west-3', label: 'EU (Paris)' },
  { value: 'eu-central-1', label: 'EU (Frankfurt)' },
  { value: 'ap-northeast-1', label: 'Asia Pacific (Tokyo)' },
  { value: 'ap-southeast-1', label: 'Asia Pacific (Singapore)' },
] as const;

export interface PersistenceConfig {
  saveChat: boolean; // Défaut: true - Sauvegarder les messages de chat
  saveErrors: boolean; // Défaut: true - Sauvegarder les erreurs rencontrées
  saveHistorySummary: boolean; // Défaut: false - Générer et stocker un résumé périodique (économie tokens)
  saveLinks: boolean; // Défaut: false - Sauvegarder les liens entre agents
  saveTasks: boolean; // Défaut: false - Sauvegarder les tâches assignées
  saveMedia: boolean; // Default: false
  mediaStorage: MediaStorageType; // Défaut: 'db' - Mode de stockage des médias
  allowWorkspaceWrite: boolean; // Autorise aussi une publication workspace si demandée
  cloudConnectionProfileId?: string;
  cloudStorageConfig?: CloudStorageConfig; // Cloud storage config
}

export type AgentDeletionMediaPolicy = 'delete_media' | 'orphan_media';

export interface AgentBatchDeleteResult {
  success: boolean;
  error?: string;
  failedInstanceIds?: string[];
}

export const defaultPersistenceConfig: PersistenceConfig = {
  saveChat: true,
  saveErrors: true,
  saveHistorySummary: false,
  saveLinks: false,
  saveTasks: false,
  saveMedia: false, // Disabled by default
  mediaStorage: 'db',
  allowWorkspaceWrite: false,
};

export interface ToolVersionRef {
  versionTag?: string;
  versionNumber?: number;
  workspaceId?: string | null;
}

export interface ToolSelection {
  toolId: string;
  versionRef?: ToolVersionRef;
}

export interface Agent {
  id: string;
  name: string;
  role: string;
  systemPrompt: string;
  llmProvider: LLMProvider;
  model: string;
  capabilities: LLMCapability[];
  historyConfig?: HistoryConfig;
  tools?: Tool[];
  functionIds?: string[]; // Alias legacy transitoire avant convergence complète sur toolSelections
  toolSelections?: ToolSelection[]; // Références canoniques versionnées vers user_tools
  outputConfig?: OutputConfig;
  webSearchParams?: WebSearchParams;
  persistenceConfig?: PersistenceConfig;
  localLLMProfileId?: string; // Only set when llmProvider === LLMProvider.LMStudio
  // J9-LLM / US-J9-08 : config d'exécution résolue via le descripteur (optionnelle, rétrocompatible)
  llmExecutionConfig?: LLMExecutionConfig;
  // V2 Governance: Robot creator validation
  creator_id: RobotId;
  created_at: string; // ISO timestamp
  updated_at: string; // ISO timestamp
  // V2 Workflow: Optional custom instance name when added to workflow
  instanceName?: string;
}

export type AgentDraft = Omit<Agent, 'id' | 'creator_id' | 'created_at' | 'updated_at'>;

/**
 * Local LLM Profile - represents one local LLM server instance
 * (Ollama, LMStudio, Jan, etc.)
 */
export interface LocalLLMProfile {
  id: string;
  name: string;
  endpoint: string;
  capabilities: { [key in LLMCapability]?: boolean };
  enabled: boolean;
  detectedModel?: string; // Model ID returned by last successful capability detection
  /**
   * J8-SEC / US-SEC-06 : `true` UNIQUEMENT si `endpoint` est une URL loopback
   * strictement validée (`utils/localEndpointValidation.ts` : http(s), hôte
   * localhost/127.0.0.1/[::1], port explicite, aucun credential). Seuls les
   * profils marqués `isLocalEndpoint === true` peuvent passer en direct
   * navigateur (sans clé). Recalculé à chaque lecture côté front.
   */
  isLocalEndpoint?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// V2 Governance: Other prototype types by robot specialization

export interface ConnectionPrototype {
  id: string;
  name: string;
  type: 'api' | 'webhook' | 'database' | 'external_service';
  endpoint: string;
  authentication: {
    type: 'bearer' | 'api_key' | 'oauth' | 'basic' | 'none';
    credentials?: Record<string, string>;
  };
  configuration: Record<string, unknown>;
  creator_id: RobotId; // Must be RobotId.Com
  created_at: string;
  updated_at: string;
}

export interface FilePrototype {
  id: string;
  name: string;
  type: 'upload' | 'transformation' | 'validation' | 'output';
  format: string; // 'json', 'csv', 'pdf', etc.
  validation_rules: Record<string, unknown>;
  transformation_config?: Record<string, unknown>;
  creator_id: RobotId; // Must be RobotId.Phil
  created_at: string;
  updated_at: string;
}

export interface EventPrototype {
  id: string;
  name: string;
  type: 'trigger' | 'scheduler' | 'webhook' | 'conditional';
  schedule?: string; // cron expression
  conditions?: Record<string, unknown>;
  rate_limit?: {
    max_calls: number;
    time_window: number; // seconds
  };
  creator_id: RobotId; // Must be RobotId.Tim
  created_at: string;
  updated_at: string;
}

// Nouvelle distinction : Instance d'un agent dans un workflow
export interface AgentInstance {
  id: string; // ID unique de l'instance
  prototypeId: string; // Référence vers l'Agent prototype
  // J9-LLM / US-J9-09 : detach-on-edit (champs optionnels, rétrocompatibles)
  prototypeVersion?: string; // Version du prototype (updated_at) à l'instanciation / dernière synchro
  // US-J10-27 (insight-30 A4) : 'orphaned' = instance legacy sans prototypeId valide
  // (marquée par la migration 015 back). Le nœud canvas s'affiche cassé avec CTA
  // « rattacher un prototype » — jamais supprimé silencieusement à l'hydratation.
  snapshotStatus?: 'ok' | 'orphaned';
  customizedFields?: string[]; // Champs personnalisés sur l'instance vs prototype (ex. 'model', 'llmExecutionConfig.temperature')
  workflowId?: string; // Workflow ID containing this instance (for journal persistence)
  name: string; // Peut être différent du prototype (personnalisation)
  position: { x: number; y: number };
  isMinimized: boolean;
  isMaximized: boolean; // Mode agrandissement plein écran workflow

  persistenceConfig?: PersistenceConfig;

  // 🆕 Configuration enrichie (clone du prototype au moment de l'instanciation)
  // null = fallback vers prototype (rétrocompatibilité)
  configuration_json: {
    // Configuration métier (clonée du prototype)
    role: string;
    model: string;
    llmProvider: LLMProvider;
    systemPrompt: string;
    tools: Tool[];
    outputConfig?: OutputConfig;
    webSearchParams?: WebSearchParams;
    capabilities?: LLMCapability[];
    historyConfig?: HistoryConfig;
    localLLMProfileId?: string; // Which local LLM profile is used for this instance
    // J9-LLM / US-J9-08 : config d'exécution résolue via le descripteur (optionnelle, rétrocompatible)
    llmExecutionConfig?: LLMExecutionConfig;
    // J9-LLM / US-J9-15 : options spécifiques par modèle, indexées par capability (champ optionnel, rétrocompatible).
    // Lus par les panneaux capability du canvas (image/vidéo/maps/web) avec défauts du descripteur.
    capabilityConfig?: Partial<Record<LLMCapability, Record<string, unknown>>>;
    // J9-LLM / US-J9-16 : plafond de coût USD par instance (optionnel, rétrocompatible ;
    // enforcement hard côté proxy au dépassement)
    maxCostUsd?: number;

    // V2: Function Inheritance (J6)
    functionInheritance?: {
      inheritFromPrototype: boolean;
      overrideFunctionIds?: string[];
      overrideToolSelections?: ToolSelection[];
    };

    toolSelections?: ToolSelection[];

    // Métadonnées d'instance
    position: { x: number; y: number };

    // 🔮 Sections futures (préparation) — unknown[] : contenu non encore contractualisé
    links?: unknown[]; // Connexions entre agents
    tasks?: unknown[]; // Tâches assignées
    logs?: unknown[]; // Historique d'exécution
    errors?: unknown[]; // Erreurs rencontrées
  } | null;
}

// Interface pour accéder aux données complètes d'une instance
export interface ResolvedAgentInstance {
  instance: AgentInstance;
  prototype: Agent;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string; // JSON string of arguments
}

// LMStudio Dynamic Route Detection
export interface LMStudioRoutes {
  models: boolean; // GET /v1/models
  chatCompletions: boolean; // POST /v1/chat/completions
  completions: boolean; // POST /v1/completions
  embeddings: boolean; // POST /v1/embeddings
  images: boolean; // POST /v1/images/generations
  audio: boolean; // POST /v1/audio/transcriptions
}

export interface LMStudioModelDetection {
  modelId: string; // Ex: "Mistral-7B-Instruct-v0.2"
  routes: LMStudioRoutes; // Routes HTTP disponibles
  capabilities: LLMCapability[]; // Capacités A-IR-DD2 déduites
  contextWindow?: number; // Longueur contexte (tokens)
  detectedAt: string; // ISO timestamp de la détection
}

// ─── J9 — Tool Call Record (Tools V2) ────────────────────────────────────────

/**
 * Persisted record of a single function invocation by an agent.
 * Stored in ChatMessage.toolCallRecord for sender === 'tool'.
 */
export interface ToolCallRecord {
  id: string; // UUID (generated by AgentLoop)
  toolId?: string; // Canonical user_tools id
  functionId?: string; // Legacy compatibility alias of the executed tool
  functionName: string; // Denormalized for display
  arguments: Record<string, unknown>; // Input JSON
  result: unknown; // Output from sandbox
  status: 'success' | 'error';
  durationMs?: number; // Execution duration
  executionId?: string;
  runner?: string;
  exitCode?: number;
  failureKind?: string;
  errorCode?: string;
  errorSubsystem?: string;
  retryable?: boolean;
  deterministicFailure?: boolean;
  duplicateSuppressed?: boolean;
  persistedRunStatus?: import('./types/function.types').FunctionRunStatus;
  persistedRunUpdatedAt?: string;
  artifacts?: Array<{
    path: string;
    kind: 'file' | 'json' | 'log';
  }>;
  timestamp: Date;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'agent' | 'tool' | 'tool_result';
  text: string;
  timestamp: Date; // Used for persistence and deduplication
  image?: string; // base64 encoded image
  mimeType?: string;
  filename?: string;
  fileContent?: string; // For Mistral text file content
  citations?: { title: string; uri: string }[];
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  status?: 'executing_tool';
  isError?: boolean;
  // Maps & Web Search Grounding (Arc-LLM, Gemini)
  mapsGrounding?: MapSource[];
  webSearchGrounding?: WebSearchSource[];
  // Video Generation (Veo 3.1)
  videoGeneration?: {
    operationId: string;
    videoUrl?: string; // Available when completed
    thumbnailUrl?: string;
    prompt: string;
    status: 'processing' | 'completed' | 'failed';
    error?: string;
  };

  // 🆕 Anthropic Claude 4 fields
  thinking?: string; // Extended thinking content
  document?: string; // Base64 encoded document (PDF)
  documentType?: 'image' | 'pdf'; // Type de document uploadé

  // 🆕 J9 — Tools V2 function call record (sender === 'tool')
  toolCallRecord?: ToolCallRecord;
}

export interface PendingNodeAttachment {
  id: string;
  file?: File;
  fileName: string;
  mimeType: string;
  base64Content: string;
  textContent?: string;
  origin: 'llm_file_upload';
  createdAt: Date;
  draftPersisted?: boolean;
  persistedAt?: Date;
}

export interface WorkflowNode {
  id: string;
  agent: Agent;
  position: { x: number; y: number };
  messages: ChatMessage[];
  isMinimized: boolean;
  isMaximized?: boolean;
  instanceId?: string; // 🆕 Lié à AgentInstance dans le DesignStore
}

// V2 Robot Navigation Interfaces
export enum RobotId {
  Archi = 'AR_001',
  Bos = 'BO_002',
  Com = 'CO_003',
  Phil = 'PH_004',
  Tim = 'TI_005',
}

export interface RobotMenuItem {
  id: RobotId;
  name: string;
  // ⭐ US-RC-02 lot 1 : les icônes du menu sont des SVG recevant les props SVG standard
  iconComponent: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  path: string;
  description: string;
  nestedItems?: RobotMenuItem[];
}

export interface RobotCapability {
  id: string;
  name: string;
  description: string;
  requiresAuth?: boolean;
}

export interface NodePositionUpdateOptions {
  persist?: boolean;
}

// V2 React Flow Types - Architecture Prototype vs Instance
export interface V2WorkflowNode {
  id: string;
  type: 'agent' | 'connection' | 'event' | 'file' | 'trigger';
  position: { x: number; y: number };
  data: {
    robotId: RobotId;
    label: string;
    agent?: Agent; // Agent prototype (default model, systemPrompt)
    agentInstance?: AgentInstance; // Reference to the agent instance for agent nodes
    // US-EZIM-G1-05 (insight-29 A4) : exposé par GET /:id/v2/graph sur les nœuds agent
    // (toReactFlowNode) — déclare le champ pour éviter les intersections de type locales.
    instanceId?: string;
    workflowId?: string; // Workflow ID for journal persistence
    isMinimized?: boolean;
    isMaximized?: boolean; // Mode agrandissement plein écran workflow
    triggerKey?: string;
    triggerKind?: 'cron' | 'webhook';
    enabled?: boolean;
    name?: string;
    schedule?: string;
    timezone?: string;
    missedRuns?: 'skip' | 'runOnce';
  };
}

export interface V2WorkflowEdge {
  id: string;
  source: string;
  target: string;
  type?: 'default' | 'step' | 'smoothstep' | 'straight';
  // US-EZIM-G1-01 : handles React Flow persistés (optionnels, additif — n'altèrent
  // pas le hash de révision serveur qui ne lit pas ces champs).
  sourceHandle?: string;
  targetHandle?: string;
  // US-EZIM-G1-01 : clé d'idempotence client (uuid) envoyée à POST /v2/edges ;
  // optionnelle, sans défaut — le hash de révision reste stable si absente.
  clientEdgeId?: string;
  data?: {
    label?: string;
    conditions?: string[];
  };
}

// V2 Governance System - Robot Creation Rights

export type PrototypeType = 'agent' | 'connection' | 'file' | 'event';

export interface RobotCapabilities {
  canCreate: PrototypeType[];
  canModify: PrototypeType[];
  canDelete: PrototypeType[];
}

export const ROBOT_CREATION_RIGHTS: Record<RobotId, RobotCapabilities> = {
  [RobotId.Archi]: {
    canCreate: ['agent'],
    canModify: ['agent'],
    canDelete: ['agent'],
  },
  [RobotId.Com]: {
    canCreate: ['connection'],
    canModify: ['connection'],
    canDelete: ['connection'],
  },
  [RobotId.Phil]: {
    canCreate: ['file'],
    canModify: ['file'],
    canDelete: ['file'],
  },
  [RobotId.Tim]: {
    canCreate: ['event'],
    canModify: ['event'],
    canDelete: ['event'],
  },
  [RobotId.Bos]: {
    canCreate: [], // Bos supervise mais ne crée pas
    canModify: [], // Seulement lecture pour monitoring
    canDelete: [], // Pas de suppression directe
  },
};

export interface GovernanceValidationResult {
  isValid: boolean;
  error?: string;
  robotId: RobotId;
  prototypeType: PrototypeType;
  operation: 'create' | 'modify' | 'delete';
}

// ============================================
// Arc-LLM Specific Types
// ============================================

/**
 * Options pour la génération de vidéo Arc-LLM (Gemini Veo 3.1)
 */
export interface VideoGenerationOptions {
  prompt: string;
  negativePrompt?: string; // Exclude unwanted elements

  // Mode selection
  mode: 'text-to-video' | 'image-to-video' | 'interpolation' | 'extension' | 'with-references';

  // Image-to-video (animate single image as first frame)
  firstFrame?: { mimeType: string; data: string };

  // Interpolation (first + last frame)
  lastFrame?: { mimeType: string; data: string };

  // Extension (continue existing video)
  existingVideo?: { uri: string; operationId: string };

  // Reference images (max 3) for style/content guidance
  referenceImages?: Array<{
    image: { mimeType: string; data: string };
    referenceType: 'asset'; // Gemini uses 'asset' for style references
  }>;

  // Parameters
  resolution?: '720p' | '1080p';
  aspectRatio?: '16:9' | '9:16';
  durationSeconds?: 4 | 6 | 8;
  personGeneration?: 'allow_all' | 'allow_adult' | 'dont_allow';
  seed?: number; // Improves determinism slightly
}

/**
 * Statut d'une génération vidéo (polling asynchrone)
 */
export interface VideoGenerationStatus {
  operationId: string;
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED';
  videoUrl?: string; // Disponible si status = COMPLETED
  progress?: number; // 0-100
  error?: string; // Disponible si status = FAILED
}

/**
 * Source cartographique extraite par Maps Grounding
 * Structure similaire à groundingMetadata de Gemini
 */
export interface MapSource {
  uri: string; // Lien Google Maps
  placeTitle: string;
  placeId: string;
  coordinates: { latitude: number; longitude: number };
  reviewExcerpts?: string[]; // Extraits d'avis utilisateurs
}

/**
 * Source web extraite par Web Search Grounding
 * Structure similaire aux citations Gemini
 */
export interface WebSearchSource {
  uri: string;
  webTitle: string;
  snippet?: string; // Extrait de la source
}

/**
 * Résultat Maps Grounding (pattern similaire à Gemini)
 */
export interface MapsGroundingResponse {
  text: string;
  mapSources: MapSource[];
}

export interface MapsPanelPreloadedResults extends MapsGroundingResponse {
  query?: string;
}

/**
 * Résultat Web Search Grounding (pattern similaire à Gemini)
 */
export interface WebSearchGroundingResponse {
  text: string;
  webSources: WebSearchSource[];
}

// ============================================
// LLM Config UI Types
// ============================================

/**
 * Interface UI pour les configurations LLM
 * Utilisée par le hook useLLMConfigs et les composants React
 *
 * DUAL STORAGE MODEL:
 * - Cloud providers: use apiKey (encrypted on backend)
 * - Local providers: use localEndpoint (plaintext URL)
 *
 * NOTE: En mode authentifié, les API keys sont chiffrées côté backend
 * En mode guest (localStorage), aucun chiffrement (mode de développement)
 */
export interface ILLMConfigUI {
  id: string;
  provider: string; // 'OpenAI', 'Anthropic', 'Gemini', 'LLM local (on premise)', etc.
  enabled: boolean;
  // US-J9-11 : champ provider-level conservé en lecture (rétrocompat base) mais plus
  // jamais édité ni envoyé par le front — les capabilities dépendent du modèle.
  capabilities?: Record<string, boolean>;
  hasApiKey: boolean; // Flag: API key exists
  hasLocalEndpoint?: boolean; // Flag: local endpoint exists
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  // ⚠️ ONLY in localStorage mode (guest):
  apiKeyPlaintext?: string; // Non-sécurisé, développement uniquement
  // Optional fields for compatibility with SettingsModal state
  // In guest mode: contains actual API key or endpoint
  // In auth mode: empty/undefined (data stored server-side)
  apiKey?: string; // API key (cloud providers) — J8-SEC: jamais rempli en mode auth (zero-secret)
  localEndpoint?: string; // Endpoint URL (local providers, not encrypted)
  maskedHint?: string; // J8-SEC: empreinte masquée renvoyée par /credentials (ex. "sk-…4f2a"), jamais la clé
  serverCapabilities?: string[]; // J8-SEC / US-SEC-05: capacités brutes déclarées par l'adapter serveur (/credentials/status) — lecture seule
}

/**
 * Configuration LLM enrichie avec métadonnées utilisateur
 */
export interface LLMConfigWithUser extends ILLMConfigUI {
  userId: string; // Propriétaire de la config
  lastUsedAt?: string; // Tracking usage
}

// ============================================
// BACKWARD COMPATIBILITY ALIASES
// Mapping ancien code vers V2 types
// ============================================

/** @deprecated Utiliser V2WorkflowEdge */
export type WorkflowEdge = V2WorkflowEdge;

/** Alias pour WorkflowNode ancien vers V2WorkflowNode moderne */
export type V2_WorkflowNodeAlias = V2WorkflowNode;

/**
 * @deprecated Utiliser V2WorkflowNode[]
 * Alias pour backward compatibility avec workflowService.ts
 */
export interface Workflow {
  _id?: string;
  name?: string;
  description?: string;
  nodes: V2WorkflowNode[];
  edges: V2WorkflowEdge[];
  createdAt?: Date;
  updatedAt?: Date;
}
