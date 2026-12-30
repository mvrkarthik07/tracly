import type { Category } from '../constants/categories';

export type TxType = 'INCOME' | 'EXPENSE';
export type Transaction = { id: string; amount: string; type: TxType; category: string; note: string | null; occurredAt: string; createdAt: string; updatedAt: string; clientId: string | null; needsReview: boolean };
export type TransactionChanges = { transactions: Transaction[]; ids?: string[]; cursor: string };
export type NewTransaction = { amount: number; type: TxType; category: string; note?: string; occurredAt?: string; clientId: string; needsReview?: boolean };
export type RecurringTransaction = { id: string; amount: string; type: TxType; category: Category; note: string | null; frequency: 'MONTHLY'; dayOfMonth: number; startDate: string; endDate: string | null; active: boolean; createdAt: string; updatedAt: string };
export type NewRecurringTransaction = { amount: number; type: TxType; category: Category; note?: string; frequency?: 'MONTHLY'; dayOfMonth: number; startDate: string; endDate?: string | null; active?: boolean };

const BASE_URL = '/api';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.name = 'ApiError'; this.status = status; }
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, { ...init, credentials: 'include', headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new ApiError(body.error || `Request failed (${response.status})`, response.status);
  }
  return response.status === 204 ? (undefined as T) : response.json() as Promise<T>;
};

let loggingOut: Promise<unknown> = Promise.resolve();
export const logout = () => { loggingOut = request<{ ok: true }>(`${BASE_URL}/auth/logout`, { method: 'POST' }).catch(() => undefined); };
// A late answer to logout would clear the new cookie, so logging in waits for it.
export const login = async (password: string) => { await loggingOut; return request<{ ok: true }>(`${BASE_URL}/auth/login`, { method: 'POST', body: JSON.stringify({ password }) }); };
export const getTransactionChanges = (query: { since: string; known: number } | null) => request<TransactionChanges>(`${BASE_URL}/transactions/changes${query ? `?since=${encodeURIComponent(query.since)}&known=${query.known}` : ''}`);
export const createTransaction = (data: NewTransaction) => request<Transaction>(`${BASE_URL}/transactions`, { method: 'POST', body: JSON.stringify(data) });
export const updateTransaction = (id: string, data: Partial<NewTransaction>) => request<Transaction>(`${BASE_URL}/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteTransaction = (id: string) => request<void>(`${BASE_URL}/transactions/${id}`, { method: 'DELETE' });
export const getRecurring = () => request<RecurringTransaction[]>(`${BASE_URL}/recurring`);
export const createRecurring = (data: NewRecurringTransaction) => request<RecurringTransaction>(`${BASE_URL}/recurring`, { method: 'POST', body: JSON.stringify(data) });
export const updateRecurring = (id: string, data: Partial<NewRecurringTransaction>) => request<RecurringTransaction>(`${BASE_URL}/recurring/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteRecurring = (id: string) => request<void>(`${BASE_URL}/recurring/${id}`, { method: 'DELETE' });
