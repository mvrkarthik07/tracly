import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../api/client.ts';
import { categoryGuesser, cleanName, isPossibleDuplicate, shopName } from './names.ts';

const tx = (note: string, category: string, extra: Partial<Transaction> = {}): Transaction => ({ id: note + category, amount: '5.00', type: 'EXPENSE', category, note, occurredAt: '2026-12-01T04:00:00Z', createdAt: '', updatedAt: '', clientId: null, needsReview: false, ...extra });

test('the duplicate warning is found and removed', () => {
  assert.equal(isPossibleDuplicate('Possible duplicate: TEST KOPI'), true);
  assert.equal(isPossibleDuplicate('TEST KOPI'), false);
  assert.equal(cleanName('Possible duplicate: TEST KOPI'), 'TEST KOPI');
  assert.equal(cleanName(null), '');
});

test('a guess comes from the latest confirmed payment, then keywords, then the stored category', () => {
  const guess = categoryGuesser([
    tx('TEST SHOP', 'FOOD', { occurredAt: '2026-10-01T04:00:00Z' }), tx('test shop', 'HEALTH', { occurredAt: '2026-11-01T04:00:00Z' }),
    tx('TEST SHOP', 'BILLS', { occurredAt: '2026-12-01T04:00:00Z', needsReview: true }),
  ]);
  const imported = (note: string, extra: Partial<Transaction> = {}) => guess(tx(note, 'OTHER', { needsReview: true, ...extra }));
  assert.equal(imported('Possible duplicate: Test Shop'), 'HEALTH');
  assert.equal(imported('TEST CLINIC'), 'HEALTH');
  assert.equal(imported('TEST UNKNOWN'), 'OTHER');
  assert.equal(imported('TEST REFUND DESK'), 'OTHER');
  assert.equal(imported('TEST SHOP', { type: 'INCOME', category: 'INCOME' }), 'INCOME');
});

test('names in capitals are shown as normal names', () => {
  for (const [stored, shown] of [
    ['KOPI STALL PTE. LTD.', 'Kopi Stall'], ['Possible duplicate: KOPI STALL PTE LTD', 'Kopi Stall'], ['TEST_MART', 'Test Mart'], ["TEST DINER'S (S) PTE. LTD.", "Test Diner's"],
    ['7-TEST HBR FRNT', '7-Test HBR FRNT'], ['Room rent', 'Room rent'], ['Test Shop Pte. Ltd.', 'Test Shop Pte. Ltd.'], ['PTE. LTD.', 'Pte. Ltd.'], ['', ''],
  ]) assert.equal(shopName(stored), shown);
  assert.equal(shopName(null), '');
});
