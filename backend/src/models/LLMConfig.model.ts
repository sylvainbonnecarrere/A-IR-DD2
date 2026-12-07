import { logger } from '../services/logger';
import mongoose, { Document, Schema } from 'mongoose';
import { encrypt, decrypt } from '../utils/encryption';
import { buildMaskedHint, MaskedHintSchema } from '../domain/llm/credentials.contract';
import { credentialProviderKeyPrefix } from '../utils/providerUtils';

export interface ILLMConfig extends Document {
  userId: mongoose.Types.ObjectId;
  provider: string;
  enabled: boolean;
  apiKeyEncrypted?: string; // For providers with API keys (OpenAI, Google, etc)
  // J8-SEC / US-SEC-10 : indice masqué stocké à l'écriture (jamais plus de 4
  // derniers caractères, contrat `buildMaskedHint`) — permet de masquer les
  // réponses SANS déchiffrer : le vault reste le seul déchiffreur.
  apiKeyMaskedHint?: string;
  localEndpoint?: string; // For local providers (LMStudio, Jan, Ollama) - NOT encrypted
  capabilities: Record<string, boolean>;
  createdAt: Date;
  updatedAt: Date;
  getDecryptedApiKey(): string;
  setApiKey(plainKey: string): void;
  getLocalEndpoint(): string;
  setLocalEndpoint(endpoint: string): void;
  hasApiKey(): boolean;
  hasLocalEndpoint(): boolean;
}

const LLMConfigSchema = new Schema<ILLMConfig>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
      enum: [
        'Gemini',
        'OpenAI',
        'Mistral',
        'Anthropic',
        'Grok',
        'Perplexity',
        'Qwen',
        'Kimi K2',
        'DeepSeek',
        'GLM', // US-J9-07 : 10e provider (Zhipu) — parité providerUtils / routes
        'Amazon Bedrock', // US-J9-20 : 11e provider (AWS SigV4 via proxy uniquement)
        'LLM local (on premise)',
        'Arc-LLM',
      ],
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    apiKeyEncrypted: {
      type: String,
      required: false, // Optional: added via setApiKey()
    },
    apiKeyMaskedHint: {
      type: String,
      required: false, // Optional: écrit avec setApiKey() (US-SEC-10), jamais de valeur de clé
      maxlength: 24, // MaskedHintSchema (contrat US-SEC-00)
    },
    localEndpoint: {
      type: String,
      required: false, // Optional: for local providers (LMStudio, Jan, Ollama)
      trim: true, // Remove whitespace
    },
    capabilities: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'llm_configs',
  },
);

// Unique constraint: 1 config par provider par user
LLMConfigSchema.index({ userId: 1, provider: 1 }, { unique: true });
// Index simple pour filtrage enabled (listing configs actives)
LLMConfigSchema.index({ enabled: 1 });

// Method: Decrypt API key
LLMConfigSchema.methods.getDecryptedApiKey = function (): string {
  // Guard: If no encrypted key stored, return empty
  if (!this.apiKeyEncrypted || this.apiKeyEncrypted.trim() === '') {
    logger.warn(`[LLMConfig] ⚠️ No apiKeyEncrypted for provider ${this.provider} (user ${this.userId})`);
    return '';
  }
  return decrypt(this.apiKeyEncrypted, this.userId.toString());
};

// Method: Encrypt and store API key (+ indice masqué stocké à l'écriture,
// US-SEC-10 : les routes de lecture masquent depuis cet indice, jamais en
// déchiffrant — `CredentialVaultService` reste le seul déchiffreur).
LLMConfigSchema.methods.setApiKey = function (plainKey: string): void {
  if (!plainKey || plainKey.trim() === '') {
    this.apiKeyEncrypted = '';
    this.apiKeyMaskedHint = undefined;
    return;
  }

  this.apiKeyEncrypted = encrypt(plainKey, this.userId.toString());
  const hint = buildMaskedHint(credentialProviderKeyPrefix(this.provider), plainKey);
  this.apiKeyMaskedHint = MaskedHintSchema.parse(hint);
};

// Method: Get local endpoint (NOT encrypted - it's a public URL)
LLMConfigSchema.methods.getLocalEndpoint = function (): string {
  return this.localEndpoint || '';
};

// Method: Set local endpoint (NO encryption)
LLMConfigSchema.methods.setLocalEndpoint = function (endpoint: string): void {
  this.localEndpoint = endpoint || '';
};

// Method: Check if has API key
LLMConfigSchema.methods.hasApiKey = function (): boolean {
  return !!this.apiKeyEncrypted;
};

// Method: Check if has local endpoint
LLMConfigSchema.methods.hasLocalEndpoint = function (): boolean {
  return !!this.localEndpoint;
};

export const LLMConfig = mongoose.model<ILLMConfig>('LLMConfig', LLMConfigSchema);
