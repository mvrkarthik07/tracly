import assert from 'node:assert/strict';
import test from 'node:test';
import { singaporePeriodStart } from './summary.ts';

test('week begins Monday 00:00 in Singapore, including Sunday UTC night', () => {
  assert.equal(singaporePeriodStart(new Date('2026-12-27T16:30:00Z'), 'week'), '2026-12-28T00:00:00+08:00');
  assert.equal(singaporePeriodStart(new Date('2026-12-28T00:00:00Z'), 'week'), '2026-12-28T00:00:00+08:00');
});

test('month starts on the first Singapore calendar day at the year boundary', () => {
  assert.equal(singaporePeriodStart(new Date('2026-12-31T15:59:00Z'), 'month'), '2026-12-01T00:00:00+08:00');
  assert.equal(singaporePeriodStart(new Date('2026-12-31T16:30:00Z'), 'month'), '2027-01-01T00:00:00+08:00');
});
