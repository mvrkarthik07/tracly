import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../api/client.ts';
import { buildSpendingModel, dailyBarHeights, singaporeDay, type SpendingPeriod } from './spending.ts';

const tx = (id: string, date: string, amount: number, category = 'FOOD'): Transaction => ({ id, amount: amount.toFixed(2), type: 'EXPENSE', category, note: null, occurredAt: date, createdAt: date, updatedAt: date, clientId: id, needsReview: false });

test('Singapore day and week boundaries use Monday midnight SGT', () => {
  assert.equal(singaporeDay(new Date('2026-12-27T15:59:59Z')), '2026-12-27');
  assert.equal(singaporeDay(new Date('2026-12-27T16:00:00Z')), '2026-12-28');
  const model = buildSpendingModel([], new Date('2026-12-27T16:00:00Z'), 'Week');
  assert.equal(model.start, '2026-12-28');
  assert.equal(model.end, '2027-01-03');
});

test('month and quarter ranges end on their Singapore calendar month ends', () => {
  const month = buildSpendingModel([], new Date('2025-02-27T17:00:00Z'), 'Month');
  const quarter = buildSpendingModel([], new Date('2025-03-30T17:00:00Z'), 'Quarter');
  assert.equal(month.end, '2025-02-28');
  assert.equal(quarter.start, '2025-01-01');
  assert.equal(quarter.end, '2025-03-31');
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
  assert.equal(model.status, 'usual');
});

test('outlier bar heights cap at three times the upper quartile', () => {
  const heights = dailyBarHeights([10, 12, 14, 16, 1000]);
  assert.equal(heights[4].capped, true);
  assert.equal(heights[4].height, 100);
  assert.ok(heights[0].height > 0);
});

test('every spending period computes a range', () => {
  for (const period of ['Week', 'Month', 'Quarter', 'Year'] as SpendingPeriod[]) {
    const model = buildSpendingModel([], new Date('2026-12-31T17:00:00Z'), period);
    assert.ok(model.start <= model.today && model.today <= model.end);
  }
});
