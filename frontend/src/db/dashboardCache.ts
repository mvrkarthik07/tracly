import { del, get, set } from 'idb-keyval';
import type { RecurringTransaction, Transaction, TransactionChanges } from '../api/client';

const key = 'dashboard';
// Only what the server has sent. Unsent changes live in the queue and are applied on top when shown.
export type DashboardCache = { transactions: Transaction[]; recurring: RecurringTransaction[]; cursor?: string };
export const getDashboardCache = async () => { const cached = await get<DashboardCache>(key); return cached && readCache(cached); };
export const setDashboardCache = ({ transactions, recurring, cursor }: DashboardCache) => set(key, { transactions, recurring, cursor });
export const clearDashboardCache = () => del(key);
// Earlier versions also cached unsent payments.
export const readCache = (cached: DashboardCache): DashboardCache => ({ ...cached, transactions: cached.transactions.filter(({ id }) => !id.startsWith('local-')) });

// Left behind by earlier versions: shop names in localStorage and weekly reports in the service worker cache.
export const clearLegacyData = () => {
  localStorage.removeItem('tracly-review-categories');
  if ('caches' in window) void caches.delete('finance-api');
};

export const changesQuery = ({ transactions, cursor }: DashboardCache) => cursor ? { since: cursor, known: transactions.filter(({ createdAt }) => createdAt < cursor).length } : null;

// Returns null when the result cannot be complete, so the caller loads everything.
export const mergeChanges = (base: Transaction[], since: string | undefined, { transactions, ids }: TransactionChanges): Transaction[] | null => {
  const remaining = ids && new Set(ids);
  // The server sends every row created since the cursor again, so one that is not sent was deleted.
  const kept = since ? base.filter((row) => row.createdAt < since && (!remaining || remaining.has(row.id))) : [];
  const rows = new Map([...kept, ...transactions].map((row) => [row.id, row]));
  if (ids?.some((id) => !rows.has(id))) return null;
  const same = rows.size === base.length && base.every((row) => rows.get(row.id)?.updatedAt === row.updatedAt);
  return same ? base : [...rows.values()].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
};
