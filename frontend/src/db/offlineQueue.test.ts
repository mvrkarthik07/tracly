import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import 'fake-indexeddb/auto';
import type { RecurringTransaction, Transaction } from '../api/client.ts';
const { ApiError } = await import('../api/client.ts');
const { applyToBills, applyToTransactions, clearQueue, completeQueuedItem, enqueue, getQueue, removeFromQueue } = await import('./offlineQueue.ts');
const { flushQueue } = await import('./flushQueue.ts');

const tx = (id: string, extra: Partial<Transaction> = {}): Transaction => ({ id, amount: '5.00', type: 'EXPENSE', category: 'FOOD', note: id, occurredAt: '2026-12-01T04:00:00.000Z', createdAt: '2026-12-01T04:00:00.000Z', updatedAt: '2026-12-01T04:00:00.000Z', clientId: null, needsReview: false, ...extra });
const bill = (id: string, amount = '10.00') => ({ id, amount, note: id, active: true, dayOfMonth: 1 }) as RecurringTransaction;
const payload = { amount: 8, type: 'EXPENSE' as const, category: 'FOOD', note: 'new', clientId: 'c1', occurredAt: '2026-12-02T04:00:00.000Z' };

const server = (fail: (call: string) => unknown = () => undefined) => {
  const calls: string[] = [], results: [string, unknown][] = [];
  const answer = async <T>(call: string, value: T) => { calls.push(call); const error = fail(call); if (error) throw error; return value; };
  const run = (options: { retryNow?: boolean; active?: () => boolean } = {}) => flushQueue({
    api: {
      createTransaction: (data) => answer(`create ${data.clientId}`, tx('server-1', { clientId: data.clientId })),
      updateTransaction: (id) => answer(`update ${id}`, tx(id)),
      deleteTransaction: (id) => answer(`delete ${id}`, undefined),
      updateRecurring: (id) => answer(`update-bill ${id}`, bill(id)),
      deleteRecurring: (id) => answer(`delete-bill ${id}`, undefined),
    },
    onResult: (_bill, id, row) => { results.push([id, row]); }, resolveId: (id) => id === 'local-known' ? 'server-known' : undefined, active: () => true, ...options,
  });
  return { calls, results, run };
};

beforeEach(() => clearQueue());

test('concurrent changes all remain in the IndexedDB queue', async () => {
  await Promise.all([1, 2, 3, 4].map((amount) => enqueue([{ operation: 'update', transactionId: `tx-${amount}`, payload: { amount } }])));
  assert.deepEqual((await getQueue()).map((item) => 'transactionId' in item && item.transactionId).sort(), ['tx-1', 'tx-2', 'tx-3', 'tx-4']);
});

test('a change is stored at once, waits for its send time even on a manual retry, and Undo removes it', async () => {
  const api = server();
  const [kept] = await enqueue([{ operation: 'update', transactionId: 'a', payload: { amount: 1 } }], 60_000);
  const undone = await enqueue([{ operation: 'delete', transactionId: 'b' }], 60_000);
  assert.equal((await getQueue()).length, 2);
  const { nextAt } = await api.run({ retryNow: true });
  assert.deepEqual(api.calls, []);
  assert.ok(nextAt! > Date.now() + 50_000 && nextAt! < Date.now() + 70_000);
  await removeFromQueue(undone);
  assert.deepEqual((await getQueue()).map((item) => item.id), [kept]);
});

test('unsent changes are applied on top of any server or cached copy', async () => {
  await enqueue([
    { operation: 'create', payload },
    { operation: 'update', transactionId: 'local-c1', payload: { amount: 9.5, note: '' } },
    { operation: 'update', transactionId: 'a', payload: { category: 'BILLS', needsReview: false } },
    { operation: 'delete', transactionId: 'b' },
    { operation: 'update-bill', transactionId: 'rent', payload: { amount: 12 } },
    { operation: 'delete-bill', transactionId: 'gym' },
  ], 60_000);
  const queue = await getQueue();
  const shown = applyToTransactions([tx('a', { needsReview: true }), tx('b')], queue);
  assert.deepEqual(shown.map(({ id, amount, note, category, needsReview }) => [id, amount, note, category, needsReview]), [['local-c1', '9.50', null, 'FOOD', false], ['a', '5.00', 'a', 'BILLS', false]]);
  assert.deepEqual(applyToBills([bill('rent'), bill('gym'), bill('phone')], queue).map(({ id, amount }) => [id, amount]), [['rent', '12.00'], ['phone', '10.00']]);
  assert.deepEqual(applyToTransactions([tx('server-1', { clientId: 'c1' })], queue).map(({ id, amount }) => [id, amount]), [['server-1', '9.50']]);
  const same = [tx('z')]; assert.equal(applyToTransactions(same, []), same);
});

test('an edit made while a new payment is being sent follows it to its server ID', async () => {
  await enqueue([{ operation: 'create', payload }]);
  const api = server((call) => { if (call === 'create c1') void enqueue([{ operation: 'update', transactionId: 'local-c1', payload: { amount: 3 } }]); });
  await api.run(); await api.run();
  assert.deepEqual(api.calls, ['create c1', 'update server-1']);
  assert.deepEqual(await getQueue(), []);
  await enqueue([{ operation: 'update', transactionId: 'local-known', payload: { amount: 3 } }]);
  await api.run();
  assert.equal(api.calls.at(-1), 'update server-known');
});

test('later changes to a payment wait for its earlier ones', async () => {
  await enqueue([{ operation: 'create', payload }, { operation: 'delete', transactionId: 'local-c1' }, { operation: 'delete', transactionId: 'other' }]);
  const api = server((call) => call.startsWith('create') && new TypeError('Failed to fetch'));
  const { error } = await api.run();
  assert.deepEqual(api.calls, ['create c1', 'delete other']);
  assert.match(error, /Add payment failed/);
  assert.equal((await getQueue()).length, 2);
});

test('network trouble never gives up, a rejected change does, and a manual retry sends it', async () => {
  let problem: unknown = new TypeError('Failed to fetch');
  await enqueue([{ operation: 'update', transactionId: 'a', payload: { amount: 1 } }]);
  const api = server(() => problem);
  for (let i = 0; i < 7; i++) await api.run({ retryNow: true });
  assert.equal((await getQueue())[0].failed, false);
  problem = new ApiError('amount must be a positive number', 400);
  await api.run({ retryNow: true });
  assert.equal((await getQueue())[0].failed, true);
  problem = undefined;
  await api.run(); assert.equal((await getQueue()).length, 1);
  await api.run({ retryNow: true }); assert.equal((await getQueue()).length, 0);
});

test('changes to something already deleted elsewhere are finished, not retried', async () => {
  await enqueue([{ operation: 'delete', transactionId: 'gone' }, { operation: 'update', transactionId: 'gone-too', payload: { amount: 1 } }]);
  const api = server(() => new ApiError('Not found', 404));
  await api.run();
  assert.deepEqual(await getQueue(), []);
  assert.deepEqual(api.results, [['gone', undefined], ['gone-too', undefined]]);
});

test('an expired session keeps the queue, and locking stops sending', async () => {
  await enqueue([{ operation: 'delete', transactionId: 'a' }, { operation: 'delete', transactionId: 'b' }]);
  const expired = server(() => new ApiError('Unauthorized', 401));
  assert.equal((await expired.run()).unauthorized, true);
  assert.deepEqual([expired.calls.length, (await getQueue()).length], [1, 2]);
  const locked = server(); await locked.run({ active: () => false });
  assert.deepEqual([locked.calls.length, (await getQueue()).length], [0, 2]);
});

test('finishing an item leaves the others alone', async () => {
  const [first] = await enqueue([{ operation: 'delete', transactionId: 'a' }, { operation: 'delete', transactionId: 'b' }]);
  await completeQueuedItem(first);
  assert.deepEqual((await getQueue()).map((item) => 'transactionId' in item && item.transactionId), ['b']);
});
