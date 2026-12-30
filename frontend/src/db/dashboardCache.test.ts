import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import type { Transaction } from '../api/client.ts';
const { changesQuery, mergeChanges, readCache } = await import('./dashboardCache.ts');

const tx = (id: string, createdAt: string, amount = '5.00'): Transaction => ({ id, amount, type: 'EXPENSE', category: 'FOOD', note: id, occurredAt: createdAt, createdAt, updatedAt: createdAt, clientId: null, needsReview: false });
const old = '2026-12-01T00:00:00.000Z', cursor = '2026-12-10T00:00:00.000Z', recent = '2026-12-10T00:00:30.000Z';
const ids = (rows: Transaction[] | null) => rows?.map(({ id }) => id).sort();

test('changes replace and add rows, and the count covers only rows from before the cursor', () => {
  const base = [tx('a', old), tx('b', old), tx('c', recent)];
  assert.deepEqual(changesQuery({ transactions: base, recurring: [], cursor }), { since: cursor, known: 2 });
  assert.equal(changesQuery({ transactions: base, recurring: [] }), null);
  const merged = mergeChanges(base, cursor, { transactions: [{ ...tx('a', old, '9.00'), updatedAt: recent }, tx('c', recent)], cursor: 'next' });
  assert.deepEqual(ids(merged), ['a', 'b', 'c']);
  assert.equal(merged?.find(({ id }) => id === 'a')?.amount, '9.00');
});

test('deleted rows disappear, both old ones and ones created since the cursor', () => {
  const base = [tx('a', old), tx('b', old), tx('c', recent)];
  assert.deepEqual(ids(mergeChanges(base, cursor, { transactions: [], ids: ['a'], cursor: 'next' })), ['a']);
  assert.deepEqual(ids(mergeChanges(base, cursor, { transactions: [], cursor: 'next' })), ['a', 'b']);
});

test('if a row is still missing after merging, everything is loaded again', () => {
  assert.equal(mergeChanges([tx('a', old)], cursor, { transactions: [], ids: ['a', 'missing'], cursor: 'next' }), null);
});

test('without a cursor the answer is the whole list', () => {
  assert.deepEqual(ids(mergeChanges([tx('stale', old)], undefined, { transactions: [tx('a', old)], cursor: 'next' })), ['a']);
});

test('nothing new keeps the same list, so nothing is drawn again', () => {
  const base = [tx('b', recent), tx('a', old)];
  assert.equal(mergeChanges(base, cursor, { transactions: [tx('b', recent)], cursor: 'next' }), base);
});

test('a cache from the previous version loses its unsent copies, which the queue adds back', () => {
  assert.deepEqual(ids(readCache({ transactions: [tx('a', old), tx('local-x', old)], recurring: [] }).transactions), ['a']);
});
