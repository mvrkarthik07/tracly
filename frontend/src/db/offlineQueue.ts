import { createStore, get, update, del } from 'idb-keyval';
import type { NewTransaction } from '../api/client';

export type QueueOperation = 'create' | 'update' | 'delete';
export type QueueItem = {
  id: string;
  operation?: QueueOperation;
  transactionId?: string;
  payload?: NewTransaction | Partial<NewTransaction>;
  attempts: number;
  nextAttemptAt: number;
  failed?: boolean;
};
const store = createStore('finance-tracker', 'pending-tx');
const queueKey = 'transactions';

const readQueue = async (): Promise<QueueItem[]> => (await get<QueueItem[]>(queueKey, store)) ?? [];
const updateQueue = (change: (items: QueueItem[]) => QueueItem[]) => update(queueKey, (items: QueueItem[] | undefined) => change(items ?? []), store);

export const getPendingTransactions = readQueue;
export const enqueueTransaction = (payload: NewTransaction): Promise<void> => updateQueue((items) => [...items, { id: payload.clientId, operation: 'create', payload, attempts: 0, nextAttemptAt: 0 }]);
export const enqueueUpdateTransaction = (transactionId: string, payload: Partial<NewTransaction>): Promise<void> => updateQueue((items) => [...items, { id: crypto.randomUUID(), operation: 'update', transactionId, payload, attempts: 0, nextAttemptAt: 0 }]);
export const enqueueDeleteTransaction = (transactionId: string): Promise<void> => updateQueue((items) => [...items, { id: crypto.randomUUID(), operation: 'delete', transactionId, attempts: 0, nextAttemptAt: 0 }]);
export const removeQueuedTransaction = async (id: string): Promise<void> => {
  await updateQueue((items) => items.filter((item) => item.id !== id));
};
export const updateQueuedTransaction = async (id: string, update: Partial<QueueItem>): Promise<void> => {
  await updateQueue((items) => items.map((item) => item.id === id ? { ...item, ...update } : item));
};
export const clearQueue = () => del(queueKey, store);
