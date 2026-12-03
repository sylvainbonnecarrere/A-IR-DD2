/**
 * Seed — table `legacyAliases` (J9-LLM / US-J9-02) : migration des anciens ids
 * de modèles vers l'id canonique courant. Idempotent (upsert sur `alias`,
 * unique en base). Aucun secret ici.
 */
import { LegacyModelAlias } from '../models/LegacyModelAlias.model';

interface LegacyModelAliasSeed {
  alias: string;
  targetModelId: string;
  providerId: string;
  reason: string;
}

export const legacyModelAliasesSeed: LegacyModelAliasSeed[] = [
  {
    alias: 'gpt-4o',
    targetModelId: 'gpt-5',
    providerId: 'openai',
    reason: 'gpt-4o déprécié par OpenAI, remplacé par gpt-5',
  },
  {
    alias: 'gpt-4-turbo',
    targetModelId: 'gpt-5',
    providerId: 'openai',
    reason: 'gpt-4-turbo déprécié par OpenAI, remplacé par gpt-5',
  },
  {
    alias: 'claude-3-5-sonnet',
    targetModelId: 'claude-sonnet-5-5',
    providerId: 'anthropic',
    reason: 'claude-3-5-sonnet déprécié par Anthropic, remplacé par claude-sonnet-5-5',
  },
];

/** Upsert idempotent des alias legacy (source `seed`). */
export async function seedLegacyModelAliases(): Promise<void> {
  for (const entry of legacyModelAliasesSeed) {
    await LegacyModelAlias.updateOne({ alias: entry.alias }, { $setOnInsert: { ...entry, source: 'seed' } }, { upsert: true });
  }
}
