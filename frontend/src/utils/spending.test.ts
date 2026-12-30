import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../api/client.ts';
import { buildSpendingModel as build, dailyBarHeights, indexSpending, isClearlyOff, singaporeDay, usualLabelY, type SpendingPeriod } from './spending.ts';

const buildSpendingModel = (transactions: Transaction[], now: Date, period: SpendingPeriod, category?: string) => build(indexSpending(transactions), now, period, category);

const tx = (id: string, date: string, amount: number, category = 'FOOD'): Transaction => ({ id, amount: amount.toFixed(2), type: 'EXPENSE', category, note: null, occurredAt: date, createdAt: date, updatedAt: date, clientId: id, needsReview: false });

test('Singapore day and week boundaries use Monday midnight SGT', () => {
  assert.equal(singaporeDay(new Date('2026-12-27T15:59:59Z')), '2026-12-27');
  assert.equal(singaporeDay(new Date('2026-12-27T16:00:00Z')), '2026-12-28');
  const model = buildSpendingModel([], new Date('2026-12-27T16:00:00Z'), 'Week');
  assert.equal(model.start, '2026-12-28');
  assert.equal(model.end, '2027-01-03');
});

test('month and year ranges end on their Singapore calendar month ends', () => {
  const month = buildSpendingModel([], new Date('2025-02-27T17:00:00Z'), 'Month');
  const year = buildSpendingModel([], new Date('2024-12-31T17:00:00Z'), 'Year');
  assert.equal(month.end, '2025-02-28');
  assert.equal(year.start, '2025-01-01');
  assert.equal(year.end, '2025-12-31');
});

test('usual pace averages up to three completed periods and forecasts the usual remaining pace', () => {
  const transactions = [
    tx('this', '2025-03-01T04:00:00Z', 150),
    tx('feb-1', '2025-02-01T04:00:00Z', 100), tx('feb-2', '2025-02-15T04:00:00Z', 100),
    tx('jan-1', '2025-01-01T04:00:00Z', 80), tx('jan-2', '2025-01-15T04:00:00Z', 120),
    tx('dec-1', '2024-12-01T04:00:00Z', 50), tx('dec-2', '2024-12-15T04:00:00Z', 150),
    tx('nov-1', '2024-11-01T04:00:00Z', 70),
  ];
  const model = buildSpendingModel(transactions, new Date('2025-03-12T04:00:00Z'), 'Month');
  assert.equal(model.historyCount, 3);
  assert.ok(model.usual);
  assert.equal(model.usual[11], 76.67);
  assert.equal(model.usual[model.usual.length - 1], 200);
  assert.equal(model.spent, 150);
  assert.equal(model.forecast, 273.33);
  assert.equal(model.status, 'over');
});

test('without earlier history, forecast uses current daily pace and hides usual', () => {
  const model = buildSpendingModel([tx('a', '2025-06-01T04:00:00Z', 40), tx('b', '2025-06-02T04:00:00Z', 20)], new Date('2025-06-02T04:00:00Z'), 'Month');
  assert.equal(model.usual, null);
  assert.equal(model.historyCount, 0);
  assert.equal(model.spent, 60);
  assert.equal(model.forecast, 900);
  assert.equal(model.status, null);
});

test('outlier bar heights cap at three times the upper quartile', () => {
  const heights = dailyBarHeights([10, 12, 14, 16, 1000]);
  assert.equal(heights[4].capped, true);
  assert.equal(heights[4].height, 100);
  assert.ok(heights[0].height > 0);
});

test('every spending period computes a range', () => {
  for (const period of ['Week', 'Month', 'Year'] as SpendingPeriod[]) {
    const model = buildSpendingModel([], new Date('2026-12-31T17:00:00Z'), period);
    assert.ok(model.start <= model.today && model.today <= model.end);
  }
});

const rent = (day: string) => ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) => tx(month, `${month}-${day}T04:00:00Z`, 300, 'BILLS'));

test('a bill paid once a month as always is within usual, with nothing more to come', () => {
  const model = buildSpendingModel(rent('03'), new Date('2026-12-17T04:00:00Z'), 'Month', 'BILLS');
  assert.equal(model.spent, 300);
  assert.equal(model.forecast, 300);
  assert.equal(model.status, 'usual');
});

test('a bill on day 31 counts towards usual in a shorter month', () => {
  const transactions = [tx('oct', '2024-10-31T04:00:00Z', 300), tx('dec', '2024-12-31T04:00:00Z', 300), tx('jan', '2025-01-31T04:00:00Z', 300), tx('feb', '2025-02-28T04:00:00Z', 300)];
  const model = buildSpendingModel(transactions, new Date('2025-02-28T05:00:00Z'), 'Month');
  assert.equal(model.historyCount, 3);
  assert.equal(model.usual?.[27], 200);
});

test('the forecast is always the end of the dotted line, and never below what is spent', () => {
  const random = (() => { let seed = 11; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; })();
  for (let round = 0; round < 40; round++) {
    const now = new Date(Date.UTC(2026, 11, 31) - Math.floor(random() * 300) * 86400000);
    const transactions = Array.from({ length: Math.floor(random() * 60) }, (_, index) => tx(`${index}`, new Date(now.getTime() - random() * 500 * 86400000).toISOString(), random() * 90));
    for (const period of ['Week', 'Month', 'Year'] as SpendingPeriod[]) {
      const model = buildSpendingModel(transactions, now, period);
      assert.equal(model.forecast, model.projected[model.projected.length - 1]);
      assert.ok(model.forecast >= model.spent);
      assert.equal(model.status === null, model.usual === null);
    }
  }
});

test('a row with an unreadable date or amount is skipped', () => {
  const model = buildSpendingModel([tx('bad', 'not a date', 5), { ...tx('nan', '2026-12-01T04:00:00Z', 5), amount: 'x' }, tx('ok', '2026-12-01T04:00:00Z', 7)], new Date('2026-12-02T04:00:00Z'), 'Month');
  assert.equal(model.spent, 7);
});

test('a category is marked only when it is clearly over or under', () => {
  assert.equal(isClearlyOff({ difference: 6, forecast: 40, status: 'over' }), false);
  assert.equal(isClearlyOff({ difference: 45, forecast: 545, status: 'over' }), false);
  assert.equal(isClearlyOff({ difference: 45, forecast: 145, status: 'over' }), true);
  assert.equal(isClearlyOff({ difference: -45, forecast: 55, status: 'under' }), true);
  assert.equal(isClearlyOff({ difference: 0, forecast: 900, status: null }), false);
});

test('the Usual label stays clear of both lines', () => {
  const box = (baseline: number) => [baseline - 11, baseline + 3];
  for (const [usual, other] of [[[60, 58], [40, 38]], [[40, 38], [60, 58]], [[50, 50], [50, 50]], [[190, 189], [40, 38]], [[60, 40], [50, 50]]]) {
    const [top, bottom] = box(usualLabelY(usual, other, 192));
    for (const y of [...usual, ...other]) assert.ok(y < top - 2 || y > bottom + 2, `${usual} ${other}`);
    assert.ok(top >= 10 && bottom <= 200);
  }
});

test('the Usual label stays next to its own line when the forecast is far above', () => {
  assert.equal(usualLabelY([185, 184], [40, 38], 192), 176);
});
