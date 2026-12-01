/**
 * Tests unitaires US-SEC-10 (J8-SEC) — utils/llmPricing.ts : mapping compteurs
 * `usage` -> coût estimé CÔTÉ CLIENT (insight-09 §4 : jamais de `cost` stocké
 * ni renvoyé par l'API, calcul uniquement à l'affichage, panneau Bos).
 */
import {
  buildUsageCostSummary,
  estimateCostUsd,
  formatUsd,
  getPricing,
  normalizePricingProvider,
  withEstimatedCost,
} from '../../utils/llmPricing';

describe('llmPricing — grille tarifaire (coût calculé côté client uniquement)', () => {
  it('normalizePricingProvider gère les alias de noms affichés', () => {
    expect(normalizePricingProvider('OpenAI')).toBe('openai');
    expect(normalizePricingProvider('Google')).toBe('gemini');
    expect(normalizePricingProvider('Kimi K2')).toBe('kimi');
    expect(normalizePricingProvider('xAI')).toBe('grok');
    expect(normalizePricingProvider('Anthropic')).toBe('anthropic');
  });

  it('getPricing : modèle spécifique > défaut provider > fallback global', () => {
    expect(getPricing('openai', 'gpt-4o')).toEqual({ inputUsdPer1M: 2.5, outputUsdPer1M: 10 });
    expect(getPricing('openai', 'modele-inconnu')).toEqual({ inputUsdPer1M: 2.5, outputUsdPer1M: 10 });
    expect(getPricing('qwen', 'nimporte-quoi')).toEqual({ inputUsdPer1M: 0.2, outputUsdPer1M: 0.6 });
    expect(getPricing('provider-inconnu', 'x')).toEqual({ inputUsdPer1M: 1, outputUsdPer1M: 3 });
  });

  it('estimateCostUsd calcule (tokensIn*in + tokensOut*out) / 1M, tolérant aux valeurs invalides', () => {
    // 1M in à 2.5$ + 1M out à 10$ = 12.5$
    expect(estimateCostUsd(1_000_000, 1_000_000, { inputUsdPer1M: 2.5, outputUsdPer1M: 10 })).toBeCloseTo(12.5, 10);
    expect(estimateCostUsd(1000, 500, { inputUsdPer1M: 2.5, outputUsdPer1M: 10 })).toBeCloseTo(0.0075, 10);
    expect(estimateCostUsd(Number.NaN, -5, { inputUsdPer1M: 2.5, outputUsdPer1M: 10 })).toBe(0);
  });

  it('withEstimatedCost ajoute estimatedCostUsd sans modifier les compteurs', () => {
    const line = withEstimatedCost({
      provider: 'anthropic',
      model: 'claude-sonnet-4-5-20250929',
      tokensIn: 2_000_000,
      tokensOut: 1_000_000,
    });
    // 2M*3$ + 1M*15$ = 21$
    expect(line.estimatedCostUsd).toBeCloseTo(21, 10);
    expect(line.tokensIn).toBe(2_000_000);
    expect(line.tokensOut).toBe(1_000_000);
  });

  it('buildUsageCostSummary mappe items + totaux, coût total = somme des lignes, aucun champ cost en entrée', () => {
    const summary = buildUsageCostSummary({
      days: 30,
      since: '2026-11-01T00:00:00.000Z',
      totals: { tokensIn: 3_000_000, tokensOut: 1_000_000, totalTokens: 4_000_000, calls: 3 },
      items: [
        { date: '2026-12-01', provider: 'openai', model: 'gpt-4o', tokensIn: 1_000_000, tokensOut: 0, totalTokens: 1_000_000, calls: 1 },
        {
          date: '2026-12-01',
          provider: 'anthropic',
          model: 'claude-sonnet-4-5-20250929',
          tokensIn: 2_000_000,
          tokensOut: 1_000_000,
          totalTokens: 3_000_000,
          calls: 2,
        },
      ],
    });

    expect(summary.items).toHaveLength(2);
    expect(summary.items[0].estimatedCostUsd).toBeCloseTo(2.5, 10);
    expect(summary.items[1].estimatedCostUsd).toBeCloseTo(21, 10);
    expect(summary.totals.estimatedCostUsd).toBeCloseTo(23.5, 10);
    expect(summary.totals.totalTokens).toBe(4_000_000);
    // Le résumé ne transporte que des compteurs + le coût dérivé côté client.
    expect(JSON.stringify(summary)).not.toMatch(/"cost"/i);
  });

  it('formatUsd formate les montants', () => {
    expect(formatUsd(12.5)).toBe('$12.50');
    expect(formatUsd(0.5)).toBe('$0.500');
    expect(formatUsd(0.0075)).toBe('$0.0075');
    expect(formatUsd(Number.NaN)).toBe('$0');
  });
});
