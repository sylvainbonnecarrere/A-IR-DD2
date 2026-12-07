/**
 * US-J9-15 — Visibilité des boutons du bloc agent canvas, mappée par capability EFFECTIVE
 * (résolue via `resolveAgentCapabilities`, US-J9-14) — jamais sur le provider seul.
 *
 * Règles (décision Q2 2026-12-04) :
 * - médias natifs (image/vidéo/maps) : restent masqués en cloud proxied (`!cloudProxied`,
 *   spec J10 préparée dans `backlog/capabilities-specifiques.md`) ;
 * - tools web natifs (web_search/web_fetch) : `descripteur ∩ serverHas` en cloud proxied
 *   (`!cloudProxied || serverHas`), c'est-à-dire capability résolue ET déclarée par l'adapter.
 *
 * Fonction PURE (aucun I/O) — testée en matrice (cloud proxied / local / capability on-off).
 */

import { LLMCapability } from '../../types';

export interface CanvasAgentButtonVisibilityInput {
  /** Provider cloud servi via le proxy BFF (contrat text-only en J9). */
  cloudProxied: boolean;
  /** Capabilities déclarées par l'adapter serveur (`/credentials/status`). */
  serverCapabilities: string[];
  /** Capabilities effectives résolues (instance ?? prototype ?? descripteur ?? [Chat]). */
  capabilities: LLMCapability[];
}

export interface CanvasAgentButtonVisibility {
  extendedThinking: boolean;
  fileUpload: boolean;
  image: boolean;
  video: boolean;
  maps: boolean;
  webSearchGrounding: boolean;
  webFetch: boolean;
  webSearchTool: boolean;
  pdfAccepted: boolean;
}

export function computeCanvasAgentButtonVisibility(input: CanvasAgentButtonVisibilityInput): CanvasAgentButtonVisibility {
  const { cloudProxied, serverCapabilities, capabilities } = input;
  const has = (capability: LLMCapability): boolean => capabilities.includes(capability);
  const serverHas = (capability: string): boolean => serverCapabilities.includes(capability);

  // J9 : médias natifs hors contrat text-only du proxy → non dispo en cloud proxied.
  const mediaActionsAvailable = !cloudProxied;
  // Tools web natifs : descripteur ∩ adapter serveur en cloud proxied, libres en local.
  const webServerToolAvailable = (serverCapability: string): boolean => !cloudProxied || serverHas(serverCapability);

  return {
    extendedThinking: has(LLMCapability.ExtendedThinking),
    fileUpload: has(LLMCapability.FileUpload),
    image: mediaActionsAvailable && (has(LLMCapability.ImageGeneration) || has(LLMCapability.ImageModification)),
    video: mediaActionsAvailable && has(LLMCapability.VideoGeneration),
    maps: mediaActionsAvailable && has(LLMCapability.MapsGrounding),
    webSearchGrounding: webServerToolAvailable('web_search') && has(LLMCapability.WebSearchGrounding),
    webFetch: webServerToolAvailable('web_fetch') && has(LLMCapability.WebFetchTool),
    webSearchTool: webServerToolAvailable('web_search') && has(LLMCapability.WebSearchToolAnthropic),
    pdfAccepted: has(LLMCapability.PDFSupport),
  };
}
