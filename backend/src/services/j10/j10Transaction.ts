import mongoose, { type ClientSession } from 'mongoose';

/**
 * US-J10-07 : exécution « transactionnelle » d'un bloc d'écritures de déploiement.
 *
 * - replica set / cluster shardé (topology `ReplicaSet*` / `Sharded`) : le bloc
 *   tourne dans une vraie transaction Mongo (`session.withTransaction`) ;
 * - Mongo standalone (CI, dev local, mongodb-memory-server) : pas de transaction
 *   disponible → repli « validate-first » : les builders de contrat
 *   (`buildDeploymentActivation`, `buildDeploymentReleaseSwap`, `clearKillSwitch`)
 *   lancent AVANT toute écriture, puis le bloc s'exécute directement.
 */
export function mongoSupportsTransactions(): boolean {
  const client = mongoose.connection.getClient() as unknown as { topology?: { description?: { type?: string } } };
  const type = client.topology?.description?.type ?? '';
  return type.startsWith('ReplicaSet') || type === 'Sharded';
}

export async function withJ10Transaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  if (!mongoSupportsTransactions()) {
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => fn(session));
  } finally {
    await session.endSession();
  }
}
