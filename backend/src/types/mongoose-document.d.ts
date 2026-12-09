import type { Types } from 'mongoose';

/**
 * Mongoose 9 a retiré le virtual `id` des typings de `Document`, mais il est
 * toujours présent au runtime (getter de `_id` en hexadécimal). On ré-ajoute
 * la propriété au niveau des types pour éviter de réécrire tous les `doc.id`.
 */
declare module 'mongoose' {
  interface Document<T = Types.ObjectId, TQueryHelpers = any, DocType = any, TVirtuals = Record<string, any>, TSchemaOptions = {}> {
    id: string;
  }
}
