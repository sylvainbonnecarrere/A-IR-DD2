/**
 * @file sigv4.ts
 * @description Signature AWS Signature Version 4 (SigV4) native `node:crypto` —
 * AUCUNE dépendance SDK ajoutée (US-J9-20 : `@aws-sdk/client-bedrock-runtime`
 * n'est PAS installé ; le signing est déterministe et testé contre le vecteur
 * officiel de la doc AWS). Utilisé UNIQUEMENT côté backend (BFF) pour signer
 * les appels `bedrock-runtime.<region>.amazonaws.com` (Converse) et
 * `bedrock.<region>.amazonaws.com` (ListFoundationModels).
 *
 * RÈGLE ZERO-SECRET : les credentials AWS ne vivent que dans la portée de
 * `signRequest` / `parseBedrockCredential` — jamais stockés ici, jamais loggés.
 */
import { createHash, createHmac } from 'node:crypto';

import { LLMProxyErrorCode, LlmProxyError } from '../../../domain/llm/llmProxyErrors';

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

/** Credential Bedrock telle que stockée (chiffrée) dans le vault : un JSON. */
export interface BedrockCredential extends AwsCredentials {
  region: string;
}

export const BEDROCK_DEFAULT_REGION = 'us-east-1';

const AWS_REGION_RE = /^[a-z]{2}(-gov)?-[a-z-]+-\d$/;

/**
 * Parse la credential Bedrock stockée dans le vault (champ unique `apiKey` du
 * contrat credentials) : JSON `{ accessKeyId, secretAccessKey, sessionToken?,
 * region? }`. Toute valeur mal formée -> `PROVIDER_KEY_INVALID` (jamais de
 * valeur de secret dans le message d'erreur).
 */
export function parseBedrockCredential(apiKey: string): BedrockCredential {
  const fail = (): never => {
    throw new LlmProxyError(
      LLMProxyErrorCode.PROVIDER_KEY_INVALID,
      'Credential Amazon Bedrock invalide (JSON attendu avec accessKeyId + secretAccessKey + region).',
    );
  };
  if (!apiKey || apiKey.includes('…') || apiKey.includes('•')) fail();
  let parsed: unknown;
  try {
    parsed = JSON.parse(apiKey);
  } catch {
    fail();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail();
  const record = parsed as Record<string, unknown>;
  const accessKeyId = record.accessKeyId;
  const secretAccessKey = record.secretAccessKey;
  const sessionToken = record.sessionToken;
  const region = record.region;
  if (typeof accessKeyId !== 'string' || accessKeyId.length < 16 || accessKeyId.length > 128) fail();
  if (typeof secretAccessKey !== 'string' || secretAccessKey.length < 16 || secretAccessKey.length > 128) fail();
  if (sessionToken !== undefined && (typeof sessionToken !== 'string' || sessionToken.length === 0 || sessionToken.length > 4096)) fail();
  if (region !== undefined && region !== '' && (typeof region !== 'string' || !AWS_REGION_RE.test(region))) fail();
  const resolvedRegion = typeof region === 'string' && region !== '' ? region : BEDROCK_DEFAULT_REGION;
  return {
    accessKeyId: accessKeyId as string,
    secretAccessKey: secretAccessKey as string,
    ...(typeof sessionToken === 'string' && sessionToken.length > 0 ? { sessionToken } : {}),
    region: resolvedRegion,
  };
}

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  // codeql[js/insufficient-password-hash]: HMAC-SHA256 keyed with the secret = protocole AWS SigV4 (dérivation de clé signante), PAS un hash de mot de passe.
  return createHmac('sha256', key).update(data, 'utf8').digest(); // codeql[js/insufficient-password-hash]: protocole SigV4, pas un hash de mot de passe
}

/** Encodage RFC 3986 strict d'un segment / d'une valeur de query. */
export function awsUriEncode(value: string, encodeSlash = true): string {
  let encoded = encodeURIComponent(value);
  encoded = encoded.replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  if (!encodeSlash) encoded = encoded.replace(/%2F/g, '/');
  return encoded;
}

function amzDates(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString();
  return {
    amzDate: `${iso.slice(0, 10).replace(/-/g, '')}T${iso.slice(11, 19).replace(/:/g, '')}Z`,
    dateStamp: iso.slice(0, 10).replace(/-/g, ''),
  };
}

export interface SigV4RequestInput {
  method: string;
  /** URL absolue (ex. `https://bedrock-runtime.us-east-1.amazonaws.com/model/x/converse-stream`). */
  url: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  service: string;
  region: string;
  credentials: AwsCredentials;
  /** Horloge injectable (tests déterministes). */
  now?: Date;
  /**
   * Par défaut le header `x-amz-content-sha256` est émis ET signé (obligatoire
   * S3, recommandé partout). `false` = ne pas émettre le header (le hash du
   * payload reste dans la canonical request, comme le vecteur doc AWS IAM).
   */
  includeContentSha256Header?: boolean;
}

export interface SigV4SignedRequest {
  url: string;
  headers: Record<string, string>;
}

/**
 * Signe une requête AWS SigV4 et retourne `{ url, headers }` prêts pour
 * `fetch` (headers = host + x-amz-date + x-amz-content-sha256 +
 * x-amz-security-token? + authorization + headers fournis). Aucun secret
 * n'est loggé : la signature dépend de la secret access key passée en entrée.
 */
export function signRequest(input: SigV4RequestInput): SigV4SignedRequest {
  const url = new URL(input.url);
  const body = input.body ?? '';
  const payloadHash = sha256Hex(body);
  const { amzDate, dateStamp } = amzDates(input.now ?? new Date());

  const headerMap = new Map<string, string>();
  headerMap.set('host', url.host);
  headerMap.set('x-amz-date', amzDate);
  if (input.includeContentSha256Header !== false) headerMap.set('x-amz-content-sha256', payloadHash);
  if (input.credentials.sessionToken) headerMap.set('x-amz-security-token', input.credentials.sessionToken);
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    headerMap.set(name.toLowerCase(), value.trim());
  }

  const signedHeaderNames = [...headerMap.keys()].sort();
  const canonicalHeaders = signedHeaderNames.map((name) => `${name}:${headerMap.get(name)}\n`).join('');
  const signedHeaders = signedHeaderNames.join(';');

  const canonicalUri = awsUriEncode(url.pathname, false) || '/';
  const queryParams = [...url.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalQuery = queryParams.map(([k, v]) => `${awsUriEncode(k)}=${awsUriEncode(v)}`).join('&');

  const canonicalRequest = [input.method.toUpperCase(), canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join(
    '\n',
  );

  const credentialScope = `${dateStamp}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  let key: string | Buffer = `AWS4${input.credentials.secretAccessKey}`;
  key = hmacSha256(key, dateStamp);
  key = hmacSha256(key, input.region);
  key = hmacSha256(key, input.service);
  key = hmacSha256(key, 'aws4_request');
  const signature = createHmac('sha256', key).update(stringToSign, 'utf8').digest('hex'); // codeql[js/insufficient-password-hash]: dérivation de clé AWS4-HMAC-SHA256 (protocole), pas un hash de mot de passe

  const authorization = `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: input.url,
    headers: {
      ...Object.fromEntries(signedHeaderNames.map((name) => [name, headerMap.get(name) as string])),
      authorization,
    },
  };
}

/** URL du endpoint runtime Converse (stream) pour une région + un modelId. */
export function bedrockConverseStreamUrl(region: string, modelId: string): string {
  return `https://bedrock-runtime.${region}.amazonaws.com/model/${awsUriEncode(modelId)}/converse-stream`;
}

/** URL du plan de contrôle ListFoundationModels (service `bedrock`). */
export function bedrockListModelsUrl(region: string): string {
  return `https://bedrock.${region}.amazonaws.com/foundation-models?byOutputModality=TEXT`;
}

// ---------------------------------------------------------------------------
// Décodeur minimal du format binaire Amazon EventStream (réponse ConverseStream)
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Décode les frames EventStream d'un buffer : yield chaque payload JSON.
 * Frame = totalLen(4) + headersLen(4) + preludeCRC(4) + headers + payload + messageCRC(4).
 * Les deux CRC32 sont vérifiés (intégrité de trame) ; buffer consommé = octets lus.
 */
export function decodeEventStreamFrames(buffer: Buffer): { events: Record<string, unknown>[]; consumed: number } {
  const events: Record<string, unknown>[] = [];
  let offset = 0;
  while (buffer.length - offset >= 16) {
    const totalLen = buffer.readUInt32BE(offset);
    if (totalLen < 16 || offset + totalLen > buffer.length) break;
    const headersLen = buffer.readUInt32BE(offset + 4);
    const preludeCrc = buffer.readUInt32BE(offset + 8);
    if (crc32(buffer.subarray(offset, offset + 8)) !== preludeCrc) {
      throw new Error('EventStream: prelude CRC invalide');
    }
    const messageCrc = buffer.readUInt32BE(offset + totalLen - 4);
    if (crc32(buffer.subarray(offset, offset + totalLen - 4)) !== messageCrc) {
      throw new Error('EventStream: message CRC invalide');
    }
    const payloadStart = offset + 12 + headersLen;
    const payloadEnd = offset + totalLen - 4;
    const payload = buffer.subarray(payloadStart, payloadEnd).toString('utf8');
    if (payload.length > 0) {
      events.push(JSON.parse(payload) as Record<string, unknown>);
    }
    offset += totalLen;
  }
  return { events, consumed: offset };
}
