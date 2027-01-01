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

for (const [layout, shape] of layouts) {
  const check = (parsed: ParsedAlert, expected: unknown[], at: string) => { assert.deepEqual(summary(parsed), expected); assert.equal(parsed.status === 'created' && parsed.occurredAt.toISOString(), at); };
  const boldLabels = (body: string) => body.replace(/^(Transaction Ref:|Date & Time:|Amount:|From:|To:)/gm, '*$1*');
  const looseLabels = (body: string) => body.replace(/^(Date & Time:|Amount:|From:|To:) /gm, '*$1 *');

  test(`DBS: bold labels, names and amounts (${layout})`, () => {
    const at = '2026-12-28T01:13:00.000Z', paidAt = '2026-12-28T10:55:00.000Z';
    for (const bold of [boldLabels, looseLabels]) {
      check(parseDbsAlert(shape(bold(fundsBody('TEST SENDER'))), received), ['INCOME', 150, 'TEST SENDER'], at);
      check(parseDbsAlert(shape(bold(alert('My Account A/C ending 0000', 'TEST ORG (UEN ending 000X)', paynowFooter))), received), ['EXPENSE', 12, 'TEST ORG'], paidAt);
      check(parseDbsAlert(shape(bold(fundsBody('*TEST SENDER*'))), received), ['INCOME', 150, 'TEST SENDER'], at);
    }
    check(parseDbsAlert(shape(fundsBody('*TEST SENDER*').replace('SGD 150.00', '*SGD 150.00*').replace('28 Dec 2026 09:13 SGT', '*28 Dec 2026 09:13 SGT*').replace('Your DBS/ POSB account ending 0000', '*Your DBS/ POSB account ending 0000*')), received), ['INCOME', 150, 'TEST SENDER'], at);
    check(parseDbsAlert(shape(alert('*DBS/POSB card ending 0000*', '*TEST_MERCHANT*', cardFooter).replace('SGD12.00', 'SGD*12.00*').replace('28 Dec 18:55 (SGT)', '*28 Dec 18:55 (SGT)*')), received), ['EXPENSE', 12, 'TEST_MERCHANT'], paidAt);
  });

  test(`PayLah: bold labels, names and amounts (${layout})`, () => {
    const at = '2026-12-28T10:55:00.000Z';
    const body = (name: string) => alert('PayLah! Wallet (Mobile ending 0000)', name, paylahFooter);
    check(parsePaylahAlert(shape(boldLabels(body('TEST SHOP PTE. LTD.'))), received), ['EXPENSE', 12, 'TEST SHOP PTE. LTD.'], at);
    check(parsePaylahAlert(shape(looseLabels(body('TEST SHOP PTE. LTD.'))), received), ['EXPENSE', 12, 'TEST SHOP PTE. LTD.'], at);
    check(parsePaylahAlert(shape(body('*TEST SHOP PTE. LTD.*').replace('SGD12.00', '*SGD12.00*')), received), ['EXPENSE', 12, 'TEST SHOP PTE. LTD.'], at);
    check(parsePaylahAlert(shape(boldLabels(body('*TEST SHOP PTE. LTD.*')).replace('SGD12.00', '*SGD12.00*')), received), ['EXPENSE', 12, 'TEST SHOP PTE. LTD.'], at);
  });

  test(`UOB: bold labels, names and amounts (${layout})`, () => {
    const sentAt = '2026-12-11T01:57:00.000Z';
    check(parseUobAlert(shape('*You made a PayNow transfer* of SGD 200.00 to TEST ORG (UEN ending 000X) on *your a/c ending 0000* at 9:57AM SGT, 11 Dec 26.')), ['EXPENSE', 200, 'TEST ORG'], sentAt);
    check(parseUobAlert(shape('You made a PayNow transfer of *SGD 200.00* to *TEST ORG* (UEN ending *000X*) on your a/c ending *0000* at *9:57AM SGT, 11 Dec 26*.')), ['EXPENSE', 200, 'TEST ORG'], sentAt);
    check(parseUobAlert(shape('You made a PayNow transfer of SGD *200.00* to *TEST ORG (UEN ending 000X)* on your a/c ending 0000 at 9:57AM SGT, 11 Dec 26.')), ['EXPENSE', 200, 'TEST ORG'], sentAt);
    check(parseUobAlert(shape('*You have received* SGD *200.00* in your *PayNow-linked account ending 0000* on *10-DEC-2026 10:18PM*.')), ['INCOME', 200, 'PayNow received'], '2026-12-10T14:18:00.000Z');
    assert.equal(parseUobAlert(shape('Your PayNow transfer to *TEST ORG* on *29-Dec-2026* is *successful*.')).status, 'ignored');
  });

  test(`an asterisk inside a name is kept (${layout})`, () => {
    for (const name of ['A*STAR', 'PAYPAL *TESTSHOP']) for (const shown of [name, `*${name}*`]) {
      const names = [
        parseDbsAlert(shape(boldLabels(alert('DBS/POSB card ending 0000', shown, cardFooter))), received), parseDbsAlert(shape(boldLabels(fundsBody(shown))), received),
        parsePaylahAlert(shape(boldLabels(alert('PayLah! Wallet (Mobile ending 0000)', shown, paylahFooter))), received),
        parseUobAlert(shape(`You made a PayNow transfer of SGD 200.00 to ${shown} on your a/c ending 0000 at 9:57AM SGT, 11 Dec 26.`)),
      ].map((parsed) => parsed.status === 'created' ? parsed.counterparty : parsed.status);
      assert.deepEqual(names, [name, name, name, name], shown);
    }
  });
}

test('DBS received alert as Gmail shows it, with a space inside the bold From label', () => {
  const body = ` digibank Alerts - You've received a transfer \n                   \ndigibank Alerts - You've received a transfer \nProblems viewing this email? Select "always display images" \n[image: DBS | Live more, Bank less] \n  \n\nTransaction Ref: PIB0000000000000000 C000000000000\n\n\nDear Customer,\n\nYou have received SGD 150.00 via PayNow on 28 Dec 2026 09:13 SGT. \n\n* From:* TEST SENDER NAME\n*To:* Your DBS/ POSB account ending 0000\n\nDidn\u2019t expect these funds? If this is a joint account, it may be for your \njoint account holder. Otherwise, please call our DBS hotline.\n\nThank you for banking with us. \n`;
  for (const text of [body, body.replace(/\n/g, '\r\n'), body.replace(/ /g, '\u00a0'), body.replace('* From:*', '*From:*')]) {
    const parsed = parseDbsAlert(text, received);
    assert.deepEqual(summary(parsed), ['INCOME', 150, 'TEST SENDER NAME']);
    assert.equal(parsed.status === 'created' && parsed.occurredAt.toISOString(), '2026-12-28T01:13:00.000Z');
  }
});
