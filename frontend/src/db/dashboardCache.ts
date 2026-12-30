import { del, get, set } from 'idb-keyval';
import type { RecurringTransaction, Transaction, WeeklyReport } from '../api/client';

const key = 'dashboard';
export type DashboardCache = { transactions: Transaction[]; reports: WeeklyReport[]; recurring: RecurringTransaction[] };
export const getDashboardCache = () => get<DashboardCache>(key);
export const setDashboardCache = (value: DashboardCache) => set(key, value);
export const clearDashboardCache = () => del(key);

export const clearFinanceApiCache = async () => {
  if ('caches' in window) await caches.delete('finance-api');
};
