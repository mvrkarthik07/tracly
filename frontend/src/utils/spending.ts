import type { Transaction } from '../api/client';

export type SpendingPeriod = 'Week' | 'Month' | 'Quarter' | 'Year';
export type SpendDay = { key: string; amount: number; running: number };
export type SpendingModel = { start: string; end: string; today: string; days: SpendDay[]; usual: number[] | null; projected: number[]; spent: number; forecast: number; difference: number; status: 'under' | 'over' | 'usual'; historyCount: number };

const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' });
export const singaporeDay = (date: Date) => formatter.format(date);
const parts = (key: string) => key.split('-').map(Number);
const utcKey = (date: Date) => date.toISOString().slice(0, 10);
const atKey = (key: string) => { const [year, month, day] = parts(key); return new Date(Date.UTC(year, month - 1, day)); };
const shiftDays = (key: string, delta: number) => { const date = atKey(key); date.setUTCDate(date.getUTCDate() + delta); return utcKey(date); };
const monthKey = (year: number, month: number, day = 1) => utcKey(new Date(Date.UTC(year, month, day)));
const periodStart = (key: string, period: SpendingPeriod) => {
  const [year, month, day] = parts(key);
  if (period === 'Year') return monthKey(year, 0);
  if (period === 'Quarter') return monthKey(year, Math.floor((month - 1) / 3) * 3);
  if (period === 'Month') return monthKey(year, month - 1);
  const date = atKey(key); date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7)); return utcKey(date);
};
const periodEnd = (start: string, period: SpendingPeriod) => {
  const [year, month] = parts(start);
  if (period === 'Week') return shiftDays(start, 6);
  if (period === 'Month') return monthKey(year, month, 0);
  if (period === 'Quarter') return monthKey(year, month + 2, 0);
  return monthKey(year + 1, 0, 0);
};
const previousStart = (start: string, period: SpendingPeriod, offset: number) => {
  const [year, month] = parts(start);
  if (period === 'Week') return shiftDays(start, -7 * offset);
  const months = period === 'Year' ? 12 * offset : period === 'Quarter' ? 3 * offset : offset;
  return monthKey(year, month - 1 - months);
};
const keysBetween = (start: string, end: string) => {
  const keys: string[] = []; for (let key = start; key <= end; key = shiftDays(key, 1)) keys.push(key); return keys;
};
const money = (value: number) => Math.round(value * 100) / 100;

const spendingFor = (transactions: Transaction[], start: string, end: string, category?: string) => {
  const totals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type !== 'EXPENSE' || (category && tx.category !== category)) continue;
    const key = singaporeDay(new Date(tx.occurredAt));
    if (key < start || key > end) continue;
    const value = Number(tx.amount);
    if (Number.isFinite(value) && value > 0) totals.set(key, (totals.get(key) ?? 0) + value);
  }
  return totals;
};

export const buildSpendingModel = (transactions: Transaction[], now: Date, period: SpendingPeriod, category?: string): SpendingModel => {
  const todayKey = singaporeDay(now), start = periodStart(todayKey, period), end = periodEnd(start, period), today = todayKey < end ? todayKey : end;
  const dates = keysBetween(start, end), currentTotals = spendingFor(transactions, start, today, category);
  let running = 0;
  const days = dates.map((key) => { running += currentTotals.get(key) ?? 0; return { key, amount: money(currentTotals.get(key) ?? 0), running: money(running) }; });
  const earlier: { start: string; totals: Map<string, number> }[] = [];
  const firstExpense = transactions.filter((transaction) => transaction.type === 'EXPENSE').map((transaction) => singaporeDay(new Date(transaction.occurredAt))).sort()[0];
  const coverageStart = firstExpense ? periodStart(firstExpense, period) : start;
  for (let offset = 1; offset <= 3; offset++) {
    const oldStart = previousStart(start, period, offset), oldEnd = periodEnd(oldStart, period);
    if (oldEnd >= start || oldStart <= coverageStart) continue;
    const totals = spendingFor(transactions, oldStart, oldEnd, category);
    earlier.push({ start: oldStart, totals });
  }
  const usual = earlier.length ? dates.map((key, index) => {
    const values = earlier.map(({ start: oldStart, totals }) => {
      let total = 0; for (let i = 0; i <= index; i++) total += totals.get(shiftDays(oldStart, i)) ?? 0;
      return total;
    });
    return money(values.reduce((sum, value) => sum + value, 0) / values.length);
  }) : null;
  const todayIndex = dates.indexOf(today);
  const spent = days[todayIndex]?.running ?? 0;
  const usualToday = usual?.[todayIndex];
  const actualDaily = todayIndex >= 0 ? spent / (todayIndex + 1) : 0;
  const followingUsual = usual && usual[usual.length - 1] > (usualToday ?? 0) ? usual[usual.length - 1] - (usualToday ?? 0) : actualDaily * Math.max(0, dates.length - todayIndex - 1);
  const forecast = money(spent + followingUsual);
  const projected = dates.map((_, index) => index <= todayIndex ? days[index].running : money(spent + (usual ? Math.max(0, (usual[index] ?? usualToday ?? 0) - (usualToday ?? 0)) : actualDaily * (index - todayIndex))));
  const difference = money(forecast - (usual?.[usual.length - 1] ?? forecast));
  const threshold = Math.max(5, (usual?.[usual.length - 1] ?? forecast) * 0.03);
  const status = Math.abs(difference) <= threshold ? 'usual' : difference > 0 ? 'over' : 'under';
  return { start, end, today, days, usual, projected, spent: money(spent), forecast, difference, status, historyCount: earlier.length };
};

export const categoryUsualStatus = (transactions: Transaction[], now: Date, period: SpendingPeriod, category: string) => buildSpendingModel(transactions, now, period, category);

export const chartLabels = (days: SpendDay[]) => [0, Math.round((days.length - 1) / 3), Math.round((days.length - 1) * 2 / 3), days.length - 1].filter((index, i, all) => all.indexOf(index) === i).map((index) => days[index]?.key).filter((key): key is string => !!key);

export const dailyBarHeights = (amounts: number[]) => {
  const sorted = amounts.filter((amount) => amount > 0).sort((a, b) => a - b);
  const upperQuartile = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.75)] : 0;
  const cap = upperQuartile * 3;
  const max = Math.max(1, ...amounts.map((amount) => Math.min(amount, cap || amount)));
  return amounts.map((amount) => ({ height: amount ? Math.max(5, Math.min(100, Math.min(amount, cap || amount) / max * 100)) : 2, capped: cap > 0 && amount > cap }));
};
