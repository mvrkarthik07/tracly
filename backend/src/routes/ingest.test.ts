import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createIngestRouter } from './ingest';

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
  process.env.INGEST_SECRET = 'test-only-secret';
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
  } finally {
    if (previousSecret === undefined) delete process.env.INGEST_SECRET; else process.env.INGEST_SECRET = previousSecret;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
