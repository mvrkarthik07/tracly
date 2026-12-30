import type { Transaction } from '../api/client';

export type SpendingPeriod = 'Week' | 'Month' | 'Year';
export type SpendDay = { key: string; amount: number; running: number };
export type SpendingModel = { start: string; end: string; today: string; days: SpendDay[]; usual: number[] | null; projected: number[]; spent: number; forecast: number; difference: number; status: 'under' | 'over' | 'usual' | null; historyCount: number };

// Days are whole numbers since 1970 in Singapore, which has been UTC+8 all year since 1982.
const DAY = 86400000;
const dayNumber = (date: Date) => Math.floor((date.getTime() + 8 * 3600000) / DAY);
const dayKey = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const singaporeDay = (date: Date) => dayKey(dayNumber(date));
const monthDay = (year: number, month: number, day = 1) => Date.UTC(year, month, day) / DAY;
const periodStart = (day: number, period: SpendingPeriod) => {
  const date = new Date(day * DAY), year = date.getUTCFullYear(), month = date.getUTCMonth();
  if (period === 'Year') return monthDay(year, 0);
  if (period === 'Month') return monthDay(year, month);
  return day - (date.getUTCDay() + 6) % 7;
};
const shiftPeriod = (start: number, period: SpendingPeriod, count: number) => {
  if (period === 'Week') return start + 7 * count;
  const date = new Date(start * DAY);
  return monthDay(date.getUTCFullYear(), date.getUTCMonth() + count * (period === 'Year' ? 12 : 1));
};
const money = (value: number) => Math.round(value * 100) / 100;

type DayTotals = Map<number, number>;
export type SpendingIndex = { first: number | null; all: DayTotals; byCategory: Map<string, DayTotals> };

export const indexSpending = (transactions: Transaction[]): SpendingIndex => {
  const index: SpendingIndex = { first: null, all: new Map(), byCategory: new Map() };
  for (const { type, category, amount, occurredAt } of transactions) {
    if (type !== 'EXPENSE') continue;
    const day = dayNumber(new Date(occurredAt)), value = Number(amount);
    if (Number.isNaN(day) || !Number.isFinite(value) || value <= 0) continue;
    if (index.first === null || day < index.first) index.first = day;
    let totals = index.byCategory.get(category);
    if (!totals) index.byCategory.set(category, totals = new Map());
    totals.set(day, (totals.get(day) ?? 0) + value);
    index.all.set(day, (index.all.get(day) ?? 0) + value);
  }
  return index;
};

export const buildSpendingModel = (index: SpendingIndex, now: Date, period: SpendingPeriod, category?: string): SpendingModel => {
  const totals: DayTotals = category ? index.byCategory.get(category) ?? new Map() : index.all;
  const today = dayNumber(now), start = periodStart(today, period), length = shiftPeriod(start, period, 1) - start, todayIndex = today - start;
  let running = 0;
  const days = Array.from({ length }, (_, offset) => {
    const amount = offset <= todayIndex ? totals.get(start + offset) ?? 0 : 0;
    running += amount;
    return { key: dayKey(start + offset), amount: money(amount), running: money(running) };
  });

  const usualSum = new Array<number>(length).fill(0);
  const firstPeriod = index.first === null ? start : periodStart(index.first, period);
  let historyCount = 0;
  for (let offset = 1; offset <= 3; offset++) {
    const oldStart = shiftPeriod(start, period, -offset), oldLength = shiftPeriod(oldStart, period, 1) - oldStart;
    if (oldStart <= firstPeriod) break;
    historyCount++;
    let total = 0;
    for (let day = 0; day < Math.max(length, oldLength); day++) {
      if (day < oldLength) total += totals.get(oldStart + day) ?? 0;
      // The last day also takes days 29 to 31 of a longer month, where a bill for day 31 would be charged.
      if (day < length - 1) usualSum[day] += total;
    }
    usualSum[length - 1] += total;
  }
  const usual = historyCount ? usualSum.map((value) => money(value / historyCount)) : null;

  const spent = days[todayIndex].running, dailyPace = spent / (todayIndex + 1);
  const projected = days.map((day, offset) => offset <= todayIndex ? day.running : money(spent + (usual ? Math.max(0, usual[offset] - usual[todayIndex]) : dailyPace * (offset - todayIndex))));
  const forecast = projected[length - 1];
  const usualEnd = usual?.[length - 1];
  const difference = usualEnd === undefined ? 0 : money(forecast - usualEnd);
  const status = usualEnd === undefined ? null : Math.abs(difference) <= Math.max(5, usualEnd * 0.03) ? 'usual' : difference > 0 ? 'over' : 'under';
  return { start: days[0].key, end: days[length - 1].key, today: days[todayIndex].key, days, usual, projected, spent, forecast, difference, status, historyCount };
};

// A small difference in a category is noise, so it takes $20 and a quarter of what is usual.
export const isClearlyOff = ({ difference, forecast, status }: Pick<SpendingModel, 'difference' | 'forecast' | 'status'>) => status !== null && Math.abs(difference) >= Math.max(20, (forecast - difference) * 0.25);

// Text baseline for the label, given how high both lines are above it. Smaller numbers are higher on screen.
export const usualLabelY = (usual: number[], projected: number[], bottom: number) => {
  const all = [...usual, ...projected], below = Math.max(...all) + 20;
  const isLower = usual[usual.length - 1] > projected[projected.length - 1], aboveUsual = Math.min(...usual) - 8;
  if (isLower && below <= bottom) return below;
  return isLower && aboveUsual - 14 > Math.max(...projected) ? aboveUsual : Math.min(...all) - 8;
};

export const dailyBarHeights = (amounts: number[]) => {
  const sorted = amounts.filter((amount) => amount > 0).sort((a, b) => a - b);
  const upperQuartile = sorted.length ? sorted[Math.floor((sorted.length - 1) * 0.75)] : 0;
  const cap = upperQuartile * 3;
  const max = Math.max(1, ...amounts.map((amount) => Math.min(amount, cap || amount)));
  return amounts.map((amount) => ({ height: amount ? Math.max(5, Math.min(100, Math.min(amount, cap || amount) / max * 100)) : 2, capped: cap > 0 && amount > cap }));
};
