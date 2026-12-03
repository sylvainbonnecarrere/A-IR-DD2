/**
 * @file llmPricing.ts
 * @description Grille tarifaire INDICATIVE (USD par 1M tokens) utilis\u00e9e
 * UNIQUEMENT c\u00f4t\u00e9 client pour estimer un co\u00fbt \u00e0 partir des compteurs
 * `usage` renvoy\u00e9s par `GET /api/llm/usage/summary` (J8-SEC / US-SEC-09/10,
 * insight-09 \u00a74) : le `cost` n'est JAMAIS stock\u00e9 c\u00f4t\u00e9 serveur ni dans le
 * chunk `usage` du contrat fig\u00e9 — il est calcul\u00e9 ici, \u00e0 l'affichage.
 *
 * Grille éditable : tarifs publics indicatifs, arrondis ; un mod\u00e8le inconnu
 * retombe sur le tarif par d\u00e9faut de son provider, puis sur un tarif global
 * par d\u00e9faut. Aucun secret ici.
 */

export interface PricingEntry {
  /** USD par 1M tokens en entr\u00e9e (prompt). */
  inputUsdPer1M: number;
  /** USD par 1M tokens en sortie (completion). */
  outputUsdPer1M: number;
}

/** Tarif par d\u00e9faut par provider (id logique normalis\u00e9, minuscules). */
const PROVIDER_DEFAULT_PRICING: Record<string, PricingEntry> = {
  openai: { inputUsdPer1M: 2.5, outputUsdPer1M: 10 },
  anthropic: { inputUsdPer1M: 3, outputUsdPer1M: 15 },
  gemini: { inputUsdPer1M: 0.3, outputUsdPer1M: 2.5 },
  mistral: { inputUsdPer1M: 0.5, outputUsdPer1M: 1.5 },
  grok: { inputUsdPer1M: 3, outputUsdPer1M: 15 },
  qwen: { inputUsdPer1M: 0.2, outputUsdPer1M: 0.6 },
  perplexity: { inputUsdPer1M: 1, outputUsdPer1M: 1 },
  kimi: { inputUsdPer1M: 0.6, outputUsdPer1M: 2.5 },
  deepseek: { inputUsdPer1M: 0.27, outputUsdPer1M: 1.1 },
};

/** Tarif global par d\u00e9faut (provider inconnu). */
const FALLBACK_PRICING: PricingEntry = { inputUsdPer1M: 1, outputUsdPer1M: 3 };

/** Tarifs sp\u00e9cifiques par mod\u00e8le, cl\u00e9 `<provider>/<model>` (ids du catalogue `GET /api/llm/models`). */
const MODEL_PRICING: Record<string, PricingEntry> = {
  'openai/gpt-4o': { inputUsdPer1M: 2.5, outputUsdPer1M: 10 },
  'openai/gpt-4-turbo': { inputUsdPer1M: 10, outputUsdPer1M: 30 },
  'openai/gpt-3.5-turbo': { inputUsdPer1M: 0.5, outputUsdPer1M: 1.5 },
  'anthropic/claude-sonnet-4-5-20250929': { inputUsdPer1M: 3, outputUsdPer1M: 15 },
  'anthropic/claude-haiku-4-5-20251001': { inputUsdPer1M: 0.8, outputUsdPer1M: 4 },
  'anthropic/claude-opus-4-5-20251101': { inputUsdPer1M: 15, outputUsdPer1M: 75 },
  'gemini/gemini-2.5-flash': { inputUsdPer1M: 0.3, outputUsdPer1M: 2.5 },
  'gemini/gemini-2.5-pro': { inputUsdPer1M: 1.25, outputUsdPer1M: 10 },
  'mistral/mistral-large-latest': { inputUsdPer1M: 2, outputUsdPer1M: 6 },
  'mistral/mistral-small-latest': { inputUsdPer1M: 0.2, outputUsdPer1M: 0.6 },
  'grok/grok-1': { inputUsdPer1M: 3, outputUsdPer1M: 15 },
  'deepseek/deepseek-chat': { inputUsdPer1M: 0.27, outputUsdPer1M: 1.1 },
};

/** Normalise un id provider (peut arriver en nom affich\u00e9 ex. "Kimi K2", "Gemini"). */
export function normalizePricingProvider(provider: string): string {
  const p = (provider ?? '').trim().toLowerCase();
  const aliases: Record<string, string> = {
    google: 'gemini',
    claude: 'anthropic',
    xai: 'grok',
    'kimi k2': 'kimi',
    'llm local (on premise)': 'local',
    lmstudio: 'local',
    ollama: 'local',
    jan: 'local',
  };
  return aliases[p] ?? p;
}

/** Tarif effectif d'un (provider, model) : mod\u00e8le > provider > fallback. */
export function getPricing(provider: string, model: string): PricingEntry {
  const p = normalizePricingProvider(provider);
  const modelKey = `${p}/${(model ?? '').trim().toLowerCase()}`;
  return MODEL_PRICING[modelKey] ?? PROVIDER_DEFAULT_PRICING[p] ?? FALLBACK_PRICING;
}

/** Co\u00fbt estim\u00e9 en USD pour un couple (tokensIn, tokensOut) et un tarif. */
export function estimateCostUsd(tokensIn: number, tokensOut: number, pricing: PricingEntry): number {
  const inTokens = Number.isFinite(tokensIn) && tokensIn > 0 ? tokensIn : 0;
  const outTokens = Number.isFinite(tokensOut) && tokensOut > 0 ? tokensOut : 0;
  return (inTokens * pricing.inputUsdPer1M + outTokens * pricing.outputUsdPer1M) / 1_000_000;
}

export interface UsageCostLine {
  date: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  calls: number;
  /** Co\u00fbt estim\u00e9 c\u00f4t\u00e9 client (jamais stock\u00e9 c\u00f4t\u00e9 serveur) — USD. */
  estimatedCostUsd: number;
}

/** Ajoute le co\u00fbt estim\u00e9 \u00e0 une ligne de compteurs (mapping pur). */
export function withEstimatedCost<T extends { provider: string; model: string; tokensIn: number; tokensOut: number }>(
  item: T,
): T & { estimatedCostUsd: number } {
  return { ...item, estimatedCostUsd: estimateCostUsd(item.tokensIn, item.tokensOut, getPricing(item.provider, item.model)) };
}

export interface UsageCostSummary {
  days: number;
  since: string;
  totals: { tokensIn: number; tokensOut: number; totalTokens: number; calls: number; estimatedCostUsd: number };
  items: UsageCostLine[];
}

/**
 * Mappe la r\u00e9ponse `GET /api/llm/usage/summary` (compteurs) vers un r\u00e9sum\u00e9 avec
 * co\u00fbt estim\u00e9 c\u00f4t\u00e9 client. Le total estim\u00e9 est la somme des lignes (pas un
 * re-calcul depuis les totaux, pour rester coh\u00e9rent ligne par ligne).
 */
export function buildUsageCostSummary(input: {
  days: number;
  since: string;
  totals: { tokensIn: number; tokensOut: number; totalTokens: number; calls: number };
  items: Array<{ date: string; provider: string; model: string; tokensIn: number; tokensOut: number; totalTokens: number; calls: number }>;
}): UsageCostSummary {
  const items = input.items.map((item) => withEstimatedCost(item) as UsageCostLine);
  const totalEstimated = items.reduce((acc, item) => acc + item.estimatedCostUsd, 0);
  return {
    days: input.days,
    since: input.since,
    totals: { ...input.totals, estimatedCostUsd: totalEstimated },
    items,
  };
}

/** Formate un montant USD estim\u00e9 pour l'affichage (ex. "$0.0123"). */
export function formatUsd(amountUsd: number): string {
  if (!Number.isFinite(amountUsd)) return '$0';
  if (amountUsd >= 1) return `$${amountUsd.toFixed(2)}`;
  if (amountUsd >= 0.01) return `$${amountUsd.toFixed(3)}`;
  return `$${amountUsd.toFixed(4)}`;
}
