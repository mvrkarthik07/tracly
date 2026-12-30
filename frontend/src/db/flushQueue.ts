import { ApiError, type createTransaction, type deleteRecurring, type deleteTransaction, type RecurringTransaction, type Transaction, type updateRecurring, type updateTransaction } from '../api/client.ts';
import { completeQueuedItem, getQueue, localId, updateQueuedItem, type QueueItem } from './offlineQueue.ts';

export type QueueApi = { createTransaction: typeof createTransaction; updateTransaction: typeof updateTransaction; deleteTransaction: typeof deleteTransaction; updateRecurring: typeof updateRecurring; deleteRecurring: typeof deleteRecurring };
// `row` is missing when the payment or bill no longer exists on the server.
export type ResultHandler = { (bill: false, id: string, row?: Transaction): void; (bill: true, id: string, row?: RecurringTransaction): void };
type Options = { api: QueueApi; onResult: ResultHandler; resolveId: (localId: string) => string | undefined; active: () => boolean; retryNow?: boolean };

const actions = { create: 'Add payment', update: 'Update payment', delete: 'Delete payment', 'update-bill': 'Update bill', 'delete-bill': 'Delete bill' };
const targetOf = (item: QueueItem) => item.operation === 'create' ? localId(item.id) : item.transactionId;

const send = async (item: QueueItem, id: string, { api, onResult }: Options): Promise<string | undefined> => {
  if (item.operation === 'create') { const row = await api.createTransaction(item.payload); onResult(false, row.id, row); return row.id; }
  if (item.operation === 'update') onResult(false, id, await api.updateTransaction(id, item.payload));
  else if (item.operation === 'delete') { await api.deleteTransaction(id); onResult(false, id); }
  else if (item.operation === 'update-bill') onResult(true, id, await api.updateRecurring(id, item.payload));
  else { await api.deleteRecurring(id); onResult(true, id); }
  return undefined;
};

export const flushQueue = async (options: Options) => {
  // Undo only shows until an item is due, so what is due is decided once, before anything is sent.
  const now = Date.now(), waiting = new Set<string>(), serverIds = new Map<string, string>();
  let error = '', unauthorized = false;
  for (const item of await getQueue()) {
    if (!options.active()) break;
    const target = targetOf(item);
    if (waiting.has(target)) continue;
    if ((item.sendAfter ?? 0) > now || (!options.retryNow && (item.failed || item.nextAttemptAt > now))) { waiting.add(target); continue; }
    const id = serverIds.get(target) ?? options.resolveId(target) ?? target;
    try {
      const serverId = await send(item, id, options);
      if (serverId) serverIds.set(target, serverId);
      await completeQueuedItem(item.id, serverId);
    } catch (caught) {
      const status = caught instanceof ApiError ? caught.status : 0;
      if (status === 401) { unauthorized = true; break; }
      if (status === 404 && item.operation !== 'create') {
        if (item.operation.endsWith('-bill')) options.onResult(true, id); else options.onResult(false, id);
        await completeQueuedItem(item.id);
        continue;
      }
      waiting.add(target);
      const attempts = item.attempts + 1;
      await updateQueuedItem(item.id, { attempts, failed: attempts >= 5 && status >= 400 && status < 500, nextAttemptAt: Date.now() + Math.min(60_000, 2 ** attempts * 1000) });
      error = `${actions[item.operation]} failed: ${caught instanceof Error ? caught.message : 'Unknown error'}`;
    }
  }
  const items = await getQueue(), seen = new Set<string>();
  let nextAt: number | null = null;
  for (const item of items) {
    const target = targetOf(item);
    if (seen.has(target)) continue;
    seen.add(target);
    if (!item.failed) nextAt = Math.min(nextAt ?? Infinity, Math.max(item.sendAfter ?? 0, item.nextAttemptAt));
  }
  return { items, nextAt, error, unauthorized };
};
