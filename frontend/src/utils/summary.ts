import type { AnalyticsSummary, Transaction } from '../api/client';

const dayKey = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
export const singaporePeriodStart = (now: Date, period: 'week' | 'month') => {
  const [year, month, day] = dayKey(now).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (period === 'month') date.setUTCDate(1);
  else date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return `${date.toISOString().slice(0, 10)}T00:00:00+08:00`;
};

export const aggregateTransactions = (transactions: Transaction[], from: string, to: Date): AnalyticsSummary => {
  let totalIncome = 0, totalExpense = 0;
  const categories = new Map<string, number>();
  const daily = new Map<string, { income: number; expense: number }>();
  for (const tx of transactions) {
    const occurred = new Date(tx.occurredAt);
    if (!Number.isFinite(occurred.getTime()) || occurred < new Date(from) || occurred > to) continue;
    const amount = Number(tx.amount), date = dayKey(occurred);
    if (!Number.isFinite(amount)) continue;
    const totals = daily.get(date) ?? { income: 0, expense: 0 };
    if (tx.type === 'INCOME') { totalIncome += amount; totals.income += amount; }
    else { totalExpense += amount; totals.expense += amount; categories.set(tx.category, (categories.get(tx.category) ?? 0) + amount); }
    daily.set(date, totals);
  }
  const fixed = (n: number) => Number(n.toFixed(2));
  return { totalIncome: fixed(totalIncome), totalExpense: fixed(totalExpense), net: fixed(totalIncome - totalExpense), byCategory: [...categories].map(([category, amount]) => ({ category, amount: fixed(amount) })).sort((a, b) => b.amount - a.amount), dailySeries: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, income: fixed(values.income), expense: fixed(values.expense) })) };
};
