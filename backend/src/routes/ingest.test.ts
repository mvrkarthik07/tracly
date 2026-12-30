import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createIngestRouter, secretMatches, senderAddress } from './ingest';

test('email ingest creates once and returns duplicate for the same Gmail message ID', async () => {
  const rows = new Map<string, Record<string, unknown>>();
  const fakeDatabase = { transaction: {
    findUnique: async ({ where }: { where: { clientId: string } }) => rows.get(where.clientId) ?? null,
    findFirst: async () => null,
    upsert: async ({ where, create }: { where: { clientId: string }; create: Record<string, unknown> }) => {
      const row = rows.get(where.clientId) ?? { id: `tx-${rows.size + 1}`, ...create };
      rows.set(where.clientId, row); return row;
    },
  } } as never;
  const previousSecret = process.env.INGEST_SECRET;
  const previousOwner = process.env.OWNER_NAME;
  const previousIgnored = process.env.IGNORE_COUNTERPARTIES;
  process.env.INGEST_SECRET = 'test-only-secret';
  process.env.OWNER_NAME = 'TEST OWNER WITH MANY CHARACTERS';
  process.env.IGNORE_COUNTERPARTIES = 'TEST BROKER';
  const app = express(); app.use(express.json()); app.use(createIngestRouter(fakeDatabase));
  const server = await new Promise<http.Server>((resolve) => { const instance = app.listen(0, () => resolve(instance)); });
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const payload = { messageId: 'test-message-id', from: 'unialerts@uobgroup.com', subject: 'PayNow alert', body: 'You made/scheduled a PayNow transfers of SGD 350.00 to TEST PERSON (NRIC/FIN ending 000X) from your a/c ending 0000 at 10:36AM SGT, 2 Dec 26. If unauthorised, call UOB 24/7 Fraud Hotline.', receivedAt: '2026-12-02T03:00:00+08:00' };
  try {
    const post = () => fetch(`http://127.0.0.1:${address.port}/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ingest-Secret': 'test-only-secret' }, body: JSON.stringify(payload) });
    assert.deepEqual(await (await post()).json(), { status: 'created' });
    assert.deepEqual(await (await post()).json(), { status: 'duplicate' });
    assert.equal(rows.size, 1);
    assert.equal(rows.get('email:test-message-id')?.needsReview, true);
    for (const [messageId, from, body, type, note] of [
      ['dbs-message', 'ibanking.alert@dbs.com', 'Date & Time: 25 Dec 18:39 SGT Amount: S$12.00 From: DBS/POSB Account ending 0000 To: TEST STALL', 'EXPENSE', 'TEST STALL'],
      ['paylah-message', 'paylah.alert@dbs.com', 'Date & Time: 28 Dec 18:55 (SGT) Amount: SGD3.80 From: PayLah! Wallet (Mobile ending 0000) To: TEST SHOP PTE. LTD.', 'EXPENSE', 'TEST SHOP PTE. LTD.'],
    ] as const) {
      const response: Response = await fetch(`http://127.0.0.1:${address.port}/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ingest-Secret': 'test-only-secret' }, body: JSON.stringify({ messageId, from, subject: 'Synthetic bank alert', body, receivedAt: '2026-12-28T20:00:00+08:00' }) });
      assert.deepEqual(await response.json(), { status: 'created' });
      assert.equal(rows.get(`email:${messageId}`)?.type, type);
      assert.equal(rows.get(`email:${messageId}`)?.note, note);
      assert.equal(rows.get(`email:${messageId}`)?.needsReview, true);
    }
    const selfResponse = await fetch(`http://127.0.0.1:${address.port}/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ingest-Secret': 'test-only-secret' }, body: JSON.stringify({ ...payload, messageId: 'self-message', body: 'You made a PayNow transfer of SGD 200.00 to TEST OWNER WITH MANY (UEN ending 000X) on your a/c ending 0000 at 9:57AM SGT, 11 Dec 26.' }) });
    assert.deepEqual(await selfResponse.json(), { status: 'ignored' });
    const brokerResponse = await fetch(`http://127.0.0.1:${address.port}/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ingest-Secret': 'test-only-secret' }, body: JSON.stringify({ ...payload, messageId: 'broker-message', from: 'paylah.alert@dbs.com', body: 'Date & Time: 28 Dec 18:55 (SGT) Amount: SGD3.80 From: TEST WALLET To: TEST BROKER' }) });
    assert.deepEqual(await brokerResponse.json(), { status: 'ignored' });
    assert.equal(rows.has('email:self-message'), false);
    assert.equal(rows.has('email:broker-message'), false);
  } finally {
    if (previousSecret === undefined) delete process.env.INGEST_SECRET; else process.env.INGEST_SECRET = previousSecret;
    if (previousOwner === undefined) delete process.env.OWNER_NAME; else process.env.OWNER_NAME = previousOwner;
    if (previousIgnored === undefined) delete process.env.IGNORE_COUNTERPARTIES; else process.env.IGNORE_COUNTERPARTIES = previousIgnored;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('the sender comes from inside the angle brackets, not the display name', () => {
  assert.equal(senderAddress('"ibanking.alert@dbs.com" <someone@example.com>'), 'someone@example.com');
  assert.equal(senderAddress('"<ibanking.alert@dbs.com>" <someone@example.com>'), 'someone@example.com');
  assert.equal(senderAddress('DBS Alerts <Ibanking.Alert@dbs.com>'), 'ibanking.alert@dbs.com');
  assert.equal(senderAddress('ibanking.alert@dbs.com'), 'ibanking.alert@dbs.com');
  assert.notEqual(senderAddress('ibanking.alert@dbs.com someone@example.com'), 'ibanking.alert@dbs.com');
});

test('only the exact secret matches', () => {
  assert.equal(secretMatches('test-only-secret', 'test-only-secret'), true);
  for (const wrong of ['test-only-secreT', 'short', '', undefined]) assert.equal(secretMatches(wrong, 'test-only-secret'), false);
  assert.equal(secretMatches('', ''), false);
  assert.equal(secretMatches(undefined, undefined), false);
});
