import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDbsAlert } from './dbs';
import { parsePaylahAlert } from './paylah';
import { ignoredCounterparty, type ParsedAlert } from './types';
import { parseUobAlert } from './uob';

const received = '2026-12-28T20:00:00+08:00';
const alert = (from: string, to: string, footer: string) => `Dear Customer,\n\nTransaction Ref: TEST000000\n\nDate & Time: 28 Dec 18:55 (SGT)\nAmount: SGD12.00\nFrom: ${from}\nTo: ${to}\n\n${footer}`;
const paylahFooter = 'To view your transactions, login to your PayLah! Wallet and select "History".\n\nPlease call DBS hotline immediately if this was an unauthorised transaction.\n\nThank you for banking with us.';
const paynowFooter = 'If unauthorised, please call our DBS hotline. To view transaction details, please login to digibank.';
const netsFooter = 'If unauthorised, call DBS hotline. To view transaction, please login to Digibank.';
const cardFooter = 'If unauthorized, please call our DBS hotline.';
const fundsBody = (from: string) => `Dear Customer,\n\nYou have received SGD 150.00 via PayNow on 28 Dec 2026 09:13 SGT.\n\nFrom: ${from}\nTo: Your DBS/ POSB account ending 0000\n\nDidn't expect these funds? If this is a joint account, the funds may be for the other account holder.`;
const layouts: [string, (body: string) => string][] = [['lines', (body) => body], ['CRLF lines', (body) => body.replace(/\n/g, '\r\n')], ['one line', (body) => body.replace(/\s+/g, ' ')]];
const summary = (parsed: ParsedAlert) => parsed.status === 'created' ? [parsed.type, parsed.amount, parsed.counterparty] : parsed.status;

for (const [layout, shape] of layouts) {
  test(`full DBS and PayLah bodies give a clean name (${layout})`, () => {
    const parse = (parser: typeof parseDbsAlert, body: string) => summary(parser(shape(body), received));
    assert.deepEqual(parse(parsePaylahAlert, alert('PayLah! Wallet (Mobile ending 0000)', 'TEST SHOP PTE. LTD.', paylahFooter)), ['EXPENSE', 12, 'TEST SHOP PTE. LTD.']);
    assert.deepEqual(parse(parseDbsAlert, alert('My Account A/C ending 0000', 'TEST ORG (UEN ending 000X)', paynowFooter)), ['EXPENSE', 12, 'TEST ORG']);
    assert.deepEqual(parse(parseDbsAlert, alert('DBS/POSB Account ending 0000', 'TEST STALL', netsFooter)), ['EXPENSE', 12, 'TEST STALL']);
    assert.deepEqual(parse(parseDbsAlert, alert('DBS/POSB card ending 0000', 'TEST_MERCHANT', cardFooter)), ['EXPENSE', 12, 'TEST_MERCHANT']);
    assert.deepEqual(parse(parseDbsAlert, fundsBody('TEST SENDER')), ['INCOME', 150, 'TEST SENDER']);
  });

  test(`self transfers and ignored names work on full bodies (${layout})`, () => {
    const owner = 'TEST OWNER WITH MANY CHARACTERS';
    const nameIn = (parsed: ParsedAlert) => { assert.equal(parsed.status, 'created'); return parsed.status === 'created' ? parsed.counterparty : ''; };
    assert.equal(ignoredCounterparty(nameIn(parseDbsAlert(shape(alert('My Account A/C ending 0000', `${owner} (Mobile ending 0000)`, paynowFooter)), received)), owner, ''), true);
    assert.equal(ignoredCounterparty(nameIn(parseDbsAlert(shape(fundsBody(owner.slice(0, 22))), received)), owner, ''), true);
    assert.equal(ignoredCounterparty(nameIn(parsePaylahAlert(shape(alert('PayLah! Wallet (Mobile ending 0000)', 'TEST BROKER PTE. LTD.', paylahFooter)), received)), owner, 'other, test broker'), true);
    assert.equal(ignoredCounterparty(nameIn(parseDbsAlert(shape(alert('DBS/POSB Account ending 0000', 'TEST STALL', netsFooter)), received)), owner, 'test broker, ,'), false);
  });

  test(`UOB notices that are not payments are ignored (${layout})`, () => {
    for (const body of [
      'UOB - Your PayNow transfer to TEST ORG on 29-Dec-2026 is successful.\n\nUOB EMAIL DISCLAIMER: This email is confidential.',
      'Dear Customer,\n\nYour eStatement is ready for viewing.\n\nUOB EMAIL DISCLAIMER: This email is confidential.',
      'Dear Customer,\n\nYour eDocument(s) are ready for viewing.\n\nUOB EMAIL DISCLAIMER: This email is confidential.',
    ]) assert.equal(parseUobAlert(shape(body)).status, 'ignored');
  });
}
