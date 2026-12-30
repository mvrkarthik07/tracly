import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import type { NewTransaction } from '../api/client.ts';
const { clearQueue, enqueueUpdateTransaction, getPendingTransactions } = await import('./offlineQueue.ts');

test('four concurrent updates all remain in the IndexedDB queue', async () => {
  await clearQueue();
  await Promise.all([1, 2, 3, 4].map((amount) => enqueueUpdateTransaction(`tx-${amount}`, { amount, note: `edit ${amount}` } as Partial<NewTransaction>)));
  const queued = await getPendingTransactions();
  assert.equal(queued.length, 4);
  assert.deepEqual(queued.map((item) => item.transactionId).sort(), ['tx-1', 'tx-2', 'tx-3', 'tx-4']);
  await clearQueue();
});
