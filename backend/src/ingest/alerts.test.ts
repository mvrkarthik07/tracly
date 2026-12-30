import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDbsAlert } from './dbs';
import { parsePaylahAlert } from './paylah';
import { ignoredCounterparty } from './types';
import { parseUobAlert } from './uob';

test('parses PayLah payment and refund alerts with clean names and direction', () => {
  const payment = parsePaylahAlert('Date & Time: 28 Dec 18:55 (SGT) Amount: SGD3.80 From: PayLah! Wallet (Mobile ending 0000) To: TEST SHOP PTE. LTD.', '2026-12-28T20:00:00+08:00');
  const refund = parsePaylahAlert('PayLah! refund transaction ... Date & Time: 01 Dec01:23 (SGT) Amount: SGD 0.70 From: TEST LTD To: PayLah! Wallet (Mobile ending 0000)', '2026-12-01T02:00:00+08:00');
  assert.deepEqual(payment.status, 'created');
  if (payment.status === 'created') assert.deepEqual([payment.type, payment.amount, payment.counterparty, payment.occurredAt.toISOString()], ['EXPENSE', 3.8, 'TEST SHOP PTE. LTD.', '2026-12-28T10:55:00.000Z']);
  assert.deepEqual(refund.status, 'created');
  if (refund.status === 'created') assert.deepEqual([refund.type, refund.amount, refund.counterparty, refund.occurredAt.toISOString()], ['INCOME', 0.7, 'TEST LTD', '2026-11-30T17:23:00.000Z']);
});

test('parses DBS received, NETS, PayNow, and card alerts', () => {
  const cases = [
    [parseDbsAlert('You have received SGD 150.00 via PayNow on 29 Dec 2026 09:13 SGT. From: TEST SENDER To: Your DBS/ POSB account ending 0000', '2026-12-29T10:00:00+08:00'), 'INCOME', 150, 'TEST SENDER', '2026-12-29T01:13:00.000Z'],
    [parseDbsAlert('Date & Time: 25 Dec 18:39 SGT Amount: S$12.00 From: DBS/POSB Account ending 0000 To: TEST STALL', '2026-12-25T19:00:00+08:00'), 'EXPENSE', 12, 'TEST STALL', '2026-12-25T10:39:00.000Z'],
    [parseDbsAlert('Date & Time: 22 Dec 02:24 (SGT) Amount: SGD10.00 From: My Account A/C ending 0000 To: TEST ORG (UEN ending 000X)', '2026-12-22T03:00:00+08:00'), 'EXPENSE', 10, 'TEST ORG', '2026-12-21T18:24:00.000Z'],
    [parseDbsAlert('Date & Time: 02 Dec 13:01 (SGT) Amount: SGD701.80 From: DBS/POSB card ending 0000 To: TEST_MERCHANT', '2026-12-02T14:00:00+08:00'), 'EXPENSE', 701.8, 'TEST_MERCHANT', '2026-12-02T05:01:00.000Z'],
  ] as const;
  for (const [parsed, type, amount, counterparty, date] of cases) {
    assert.equal(parsed.status, 'created');
    if (parsed.status === 'created') assert.deepEqual([parsed.type, parsed.amount, parsed.counterparty, parsed.occurredAt.toISOString()], [type, amount, counterparty, date]);
  }
});

test('parses both UOB sent phrasings and received alerts', () => {
  const old = parseUobAlert('You made/scheduled a PayNow transfers of SGD 350.00 to TEST PERSON (NRIC/FIN ending 000X) from your a/c ending 0000 at 10:36AM SGT, 2 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.', '', '2026-12-02T11:00:00+08:00');
  const sent = parseUobAlert('You made a PayNow transfer of SGD 200.00 to TEST ORG (UEN ending 000X) on your a/c ending 0000 at 9:57AM SGT, 11 Dec 26.', '', '2026-12-11T10:00:00+08:00');
  const received = parseUobAlert('You have received SGD 200.00 in your PayNow-linked account ending 0000 on 10-DEC-2026 10:18PM.', '', '2026-12-10T23:00:00+08:00');
  assert.equal(old.status, 'created');
  assert.equal(sent.status, 'created');
  assert.equal(received.status, 'created');
  if (old.status === 'created') assert.deepEqual([old.type, old.counterparty, old.occurredAt.toISOString()], ['EXPENSE', 'TEST PERSON', '2026-12-02T02:36:00.000Z']);
  if (sent.status === 'created') assert.deepEqual([sent.type, sent.counterparty, sent.occurredAt.toISOString()], ['EXPENSE', 'TEST ORG', '2026-12-11T01:57:00.000Z']);
  if (received.status === 'created') assert.deepEqual([received.type, received.occurredAt.toISOString()], ['INCOME', '2026-12-10T14:18:00.000Z']);
});

test('infers year across New Year and normalizes whitespace', () => {
  const yearEnd = parsePaylahAlert('Date & Time:\n31 Dec 23:55 (SGT) Amount: SGD 2.00 From: TEST WALLET To: TEST SHOP', '2027-01-01T00:10:00+08:00');
  const newYear = parsePaylahAlert('Date & Time: 01 Jan 00:10 (SGT) Amount: SGD 2.00 From: TEST WALLET To: TEST SHOP', '2027-01-01T00:20:00+08:00');
  assert.equal(yearEnd.status === 'created' && yearEnd.occurredAt.toISOString(), '2026-12-31T15:55:00.000Z');
  assert.equal(newYear.status === 'created' && newYear.occurredAt.toISOString(), '2026-12-31T16:10:00.000Z');
});

test('ignores success, declined, statements, self transfers and configured counterparties', () => {
  assert.equal(parseUobAlert('UOB - Your PayNow transfer to TEST ORG on 29-Dec-2026 is successful.').status, 'ignored');
  assert.equal(parseDbsAlert('Your card transaction was declined. Amount: SGD 20.00', '2026-12-01T00:00:00+08:00').status, 'ignored');
  assert.equal(parsePaylahAlert('Monthly statement notice', '2026-12-01T00:00:00+08:00').status, 'ignored');
  const owner = 'TEST OWNER WITH MANY CHARACTERS';
  assert.equal(ignoredCounterparty(owner, owner, ''), true);
  assert.equal(ignoredCounterparty(owner.slice(0, 22), owner, ''), true);
  assert.equal(ignoredCounterparty('TEST OWNER WITH MANY RELATIVES', owner, ''), false);
  assert.equal(ignoredCounterparty('TEST BROKER', owner, 'test broker,another broker'), true);
});

test('does not infer foreign currency or unknown formats', () => {
  assert.equal(parseDbsAlert('Date & Time: 25 Dec 18:39 SGT Amount: USD 12.00 From: TEST ACCOUNT To: TEST STALL', '2026-12-25T19:00:00+08:00').status, 'unparsed');
  assert.equal(parseUobAlert('Your card purchase was approved for SGD 20.00').status, 'unparsed');
});
