import { createStore, del, get, update } from 'idb-keyval';
import type { NewRecurringTransaction, NewTransaction, RecurringTransaction, Transaction } from '../api/client';

export type Change =
  | { operation: 'create'; payload: NewTransaction }
  | { operation: 'update'; transactionId: string; payload: Partial<NewTransaction> }
  | { operation: 'delete'; transactionId: string }
  | { operation: 'update-bill'; transactionId: string; payload: Partial<NewRecurringTransaction> }
  | { operation: 'delete-bill'; transactionId: string };
export type QueueItem = Change & { id: string; attempts: number; nextAttemptAt: number; sendAfter?: number; failed?: boolean };

const store = createStore('finance-tracker', 'pending-tx');
const queueKey = 'transactions';
const updateQueue = (change: (items: QueueItem[]) => QueueItem[]) => update(queueKey, (items: QueueItem[] | undefined) => change(items ?? []), store);

export const localId = (clientId: string) => `local-${clientId}`;
const isRow = (row: { id: string; clientId?: string | null }, id: string) => row.id === id || (!!row.clientId && localId(row.clientId) === id);

// The first version only queued new payments and stored no operation.
export const getQueue = async (): Promise<QueueItem[]> => ((await get<QueueItem[]>(queueKey, store)) ?? []).map((item) => item.operation ? item : { ...(item as QueueItem), operation: 'create' } as QueueItem);
export const clearQueue = () => del(queueKey, store);

export const enqueue = async (changes: Change[], delay = 0): Promise<string[]> => {
  const added = changes.map((change): QueueItem => ({ ...change, id: change.operation === 'create' ? change.payload.clientId : crypto.randomUUID(), attempts: 0, nextAttemptAt: 0, sendAfter: Date.now() + delay }));
  await updateQueue((items) => [...items, ...added]);
  return added.map(({ id }) => id);
};
export const removeFromQueue = (ids: string[]) => updateQueue((items) => items.filter((item) => !ids.includes(item.id)));
export const updateQueuedItem = (id: string, change: Partial<Pick<QueueItem, 'attempts' | 'nextAttemptAt' | 'failed'>>) => updateQueue((items) => items.map((item) => item.id === id ? { ...item, ...change } : item));
// Removing a sent payment and pointing its later changes at the server's ID is one step, so no change is left behind.
export const completeQueuedItem = (id: string, serverId?: string) => updateQueue((items) => items.filter((item) => item.id !== id).map((item) => serverId && 'transactionId' in item && item.transactionId === localId(id) ? { ...item, transactionId: serverId } : item));

type StoredFields = { amount: string; note: string | null };
const edited = <T extends StoredFields>(row: T, { amount, note, ...rest }: { amount?: number; note?: string }): T => ({ ...row, ...rest, ...(amount === undefined ? {} : { amount: amount.toFixed(2) }), ...(note === undefined ? {} : { note: note || null }) });

export const applyToTransactions = (server: Transaction[], queue: QueueItem[]): Transaction[] => queue.reduce((rows, item) => {
  if (item.operation === 'create') {
    const { payload } = item;
    if (rows.some((row) => row.clientId === payload.clientId)) return rows;
    const at = payload.occurredAt ?? new Date().toISOString();
    return [{ id: localId(payload.clientId), clientId: payload.clientId, type: payload.type, category: payload.category, amount: payload.amount.toFixed(2), note: payload.note || null, occurredAt: at, createdAt: at, updatedAt: at, needsReview: false }, ...rows];
  }
  if (item.operation === 'update') return rows.map((row) => isRow(row, item.transactionId) ? edited(row, item.payload) : row);
  if (item.operation === 'delete') return rows.filter((row) => !isRow(row, item.transactionId));
  return rows;
}, server);

export const applyToBills = (server: RecurringTransaction[], queue: QueueItem[]): RecurringTransaction[] => queue.reduce((rows, item) => {
  if (item.operation === 'update-bill') return rows.map((row) => row.id === item.transactionId ? edited(row, item.payload) : row);
  if (item.operation === 'delete-bill') return rows.filter((row) => row.id !== item.transactionId);
  return rows;
}, server);
