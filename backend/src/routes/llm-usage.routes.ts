/**
 * @file llm-usage.routes.ts
 * @description Métriques d'usage du proxy LLM (J8-SEC / US-SEC-09), montées sur
 * `/api/llm/usage`. `GET /summary` agrège les compteurs `llm_usage_metrics`
 * par jour / provider / model pour l'utilisateur courant (requireAuth,
 * scoping userId strict). Réponse = compteurs uniquement : jamais de contenu
 * de prompt/complétion, jamais de `cost` (calculé côté métrique Bos —
 * insight-09 §4).
 */
import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth } from '../middleware/auth.middleware';
import { LlmUsageMetric } from '../models/LlmUsageMetric.model';
import { logger } from '../services/logger';
import { errorMessageOf } from '../utils/errorGuards';
import type { IUser } from '../models/User.model';

const router = Router();

const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LlmUsageSummaryItem {
  date: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  calls: number;
}

export interface LlmUsageSummaryResponse {
  userId: string;
  days: number;
  since: string;
  totals: { tokensIn: number; tokensOut: number; totalTokens: number; calls: number };
  items: LlmUsageSummaryItem[];
}

function resolveDays(raw: unknown): number {
  const parsed = typeof raw === 'string' ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_DAYS;
  return Math.min(parsed, MAX_DAYS);
}

/**
 * GET /api/llm/usage/summary?days=30
 * Agrégation par jour/provider/model des métriques de l'utilisateur courant.
 * Query `days` : 1..90 (défaut 30).
 */
router.get('/summary', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = req.user as IUser;
    // req.user provient du JWT vérifié (User.findById) : userId fiable, scoping strict.
    const userId = new mongoose.Types.ObjectId(user.id);
    const days = resolveDays(req.query.days);
    const since = new Date(Date.now() - days * DAY_MS);

    const rows = await LlmUsageMetric.aggregate([
      { $match: { userId, createdAt: { $gte: since } } },
      {
        $group: {
          _id: {
            date: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            provider: '$provider',
            model: '$model',
          },
          tokensIn: { $sum: '$tokensIn' },
          tokensOut: { $sum: '$tokensOut' },
          totalTokens: { $sum: '$totalTokens' },
          calls: { $sum: 1 },
        },
      },
      { $sort: { '_id.date': -1, '_id.provider': 1, '_id.model': 1 } },
    ]);

    const items: LlmUsageSummaryItem[] = rows.map((row) => ({
      date: String(row._id.date),
      provider: String(row._id.provider),
      model: String(row._id.model),
      tokensIn: row.tokensIn,
      tokensOut: row.tokensOut,
      totalTokens: row.totalTokens,
      calls: row.calls,
    }));

    const totals = items.reduce(
      (acc, item) => ({
        tokensIn: acc.tokensIn + item.tokensIn,
        tokensOut: acc.tokensOut + item.tokensOut,
        totalTokens: acc.totalTokens + item.totalTokens,
        calls: acc.calls + item.calls,
      }),
      { tokensIn: 0, tokensOut: 0, totalTokens: 0, calls: 0 },
    );

    const response: LlmUsageSummaryResponse = { userId: user.id, days, since: since.toISOString(), totals, items };
    res.json(response);
  } catch (error) {
    logger.error('[LlmUsage] GET /summary error:', errorMessageOf(error));
    res.status(500).json({ error: 'Erreur récupération métriques usage' });
  }
});

export default router;
