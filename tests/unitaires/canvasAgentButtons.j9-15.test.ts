/**
 * US-J9-15 — matrice de visibilité des boutons du bloc agent canvas
 * (`computeCanvasAgentButtonVisibility`) × (cloud proxied / local / capability on-off).
 *
 * Règles : médias natifs masqués en cloud proxied (décision Q2) ; tools web natifs =
 * descripteur ∩ serverHas en cloud proxied. La visibilité ne se base jamais sur le provider seul.
 */
import { LLMCapability } from '../../types';
import { computeCanvasAgentButtonVisibility } from '../../utils/llm/canvasAgentButtons';

const ALL_OFF = {
  extendedThinking: false,
  fileUpload: false,
  image: false,
  video: false,
  maps: false,
  webSearchGrounding: false,
  webFetch: false,
  webSearchTool: false,
  pdfAccepted: false,
};

describe('US-J9-15 computeCanvasAgentButtonVisibility — local (non cloud proxied)', () => {
  const local = (capabilities: LLMCapability[]) =>
    computeCanvasAgentButtonVisibility({ cloudProxied: false, serverCapabilities: [], capabilities });

  it('aucune capability → aucun bouton', () => {
    expect(local([])).toEqual(ALL_OFF);
    expect(local([LLMCapability.Chat])).toEqual(ALL_OFF);
  });

  it('capability on → bouton visible en local (médias inclus)', () => {
    expect(local([LLMCapability.ImageGeneration])).toMatchObject({ image: true });
    expect(local([LLMCapability.ImageModification])).toMatchObject({ image: true });
    expect(local([LLMCapability.VideoGeneration])).toMatchObject({ video: true });
    expect(local([LLMCapability.MapsGrounding])).toMatchObject({ maps: true });
    expect(local([LLMCapability.ExtendedThinking])).toMatchObject({ extendedThinking: true });
    expect(local([LLMCapability.FileUpload])).toMatchObject({ fileUpload: true });
    expect(local([LLMCapability.PDFSupport])).toMatchObject({ pdfAccepted: true });
  });

  it('tools web natifs visibles en local dès la capability (pas besoin de serverHas)', () => {
    expect(local([LLMCapability.WebSearchGrounding])).toMatchObject({ webSearchGrounding: true });
    expect(local([LLMCapability.WebFetchTool])).toMatchObject({ webFetch: true });
    expect(local([LLMCapability.WebSearchToolAnthropic])).toMatchObject({ webSearchTool: true });
  });

  it('capability off → bouton masqué même si tout le reste est on', () => {
    const allCaps = Object.values(LLMCapability);
    const withoutVideo = allCaps.filter((c) => c !== LLMCapability.VideoGeneration);
    expect(local(withoutVideo).video).toBe(false);
    expect(local(withoutVideo).image).toBe(true);
  });
});

describe('US-J9-15 computeCanvasAgentButtonVisibility — cloud proxied', () => {
  const cloud = (serverCapabilities: string[], capabilities: LLMCapability[]) =>
    computeCanvasAgentButtonVisibility({ cloudProxied: true, serverCapabilities, capabilities });

  it('médias natifs TOUJOURS masqués en cloud proxied, même capability on (décision Q2)', () => {
    const caps = [LLMCapability.ImageGeneration, LLMCapability.VideoGeneration, LLMCapability.MapsGrounding];
    const visibility = cloud(['web_search', 'web_fetch'], caps);
    expect(visibility.image).toBe(false);
    expect(visibility.video).toBe(false);
    expect(visibility.maps).toBe(false);
  });

  it('web natifs = descripteur ∩ serverHas : cap on + serverHas → visible ; cap on sans serverHas → masqué', () => {
    expect(cloud(['web_search'], [LLMCapability.WebSearchGrounding]).webSearchGrounding).toBe(true);
    expect(cloud([], [LLMCapability.WebSearchGrounding]).webSearchGrounding).toBe(false);
    expect(cloud(['web_fetch'], [LLMCapability.WebFetchTool]).webFetch).toBe(true);
    expect(cloud([], [LLMCapability.WebFetchTool]).webFetch).toBe(false);
    expect(cloud(['web_search'], [LLMCapability.WebSearchToolAnthropic]).webSearchTool).toBe(true);
    expect(cloud(['web_search'], []).webSearchTool).toBe(false);
  });

  it('capability off → bouton web masqué même si serverHas', () => {
    expect(cloud(['web_search', 'web_fetch'], []).webSearchGrounding).toBe(false);
    expect(cloud(['web_search', 'web_fetch'], []).webFetch).toBe(false);
  });

  it('boutons non-média non-web suivent la capability résolue aussi en cloud', () => {
    expect(cloud([], [LLMCapability.ExtendedThinking]).extendedThinking).toBe(true);
    expect(cloud([], [LLMCapability.FileUpload]).fileUpload).toBe(true);
    expect(cloud([], []).extendedThinking).toBe(false);
  });
});
