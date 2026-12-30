import assert from 'node:assert/strict';
import test from 'node:test';
import { parseUobAlert } from './uob';

test('parses the approved PayNow transfer alert and normalizes whitespace', () => {
  const result = parseUobAlert('You made/scheduled a PayNow transfers of SGD 350.00 to TEST PERSON (NRIC/FIN ending 000X) from your a/c ending 0000 at 10:36AM SGT, 2 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.', 'TEST PERSON');
  assert.equal(result.status, 'created');
  if (result.status !== 'created') return;
  assert.equal(result.amount, 350);
  assert.equal(result.recipient, 'TEST PERSON');
  assert.equal(result.occurredAt.toISOString(), '2026-12-02T02:36:00.000Z');
});

test('ignores success notices and does not infer an amount', () => {
  assert.equal(parseUobAlert('UOB - Your PayNow transfer to TESXX PERXXX on 29-Dec-2026 is successful.', '').status, 'ignored');
  assert.equal(parseUobAlert('Your card purchase was approved for SGD 20.00', '').status, 'unparsed');
});
