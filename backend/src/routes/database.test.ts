import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import express from 'express';
import { createIngestRouter } from './ingest';
import { createTransactionsRouter } from './transactions';

// Needs a throwaway local Postgres. It deletes rows, so it never falls back to DATABASE_URL and only accepts this computer.
const url = process.env.TEST_DATABASE_URL;
if (url && !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must be a local database');

test('ingest and changes against a real database', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const database = new PrismaClient({ datasourceUrl: url });
  const previousSecret = process.env.INGEST_SECRET; process.env.INGEST_SECRET = 'test-only-secret';
  const app = express(); app.use(express.json()); app.use('/ingest', createIngestRouter(database)); app.use('/transactions', createTransactionsRouter(database));
  const server = await new Promise<http.Server>((resolve) => { const instance = app.listen(0, () => resolve(instance)); });
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const importPayment = async (messageId: string) => {
    const body = 'Date & Time: 28 Dec 18:55 (SGT)\nAmount: SGD2.20\nFrom: PayLah! Wallet (Mobile ending 0000)\nTo: TEST KOPI\n\nTo view your transactions, login.';
    const response = await fetch(`${base}/ingest/email`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Ingest-Secret': 'test-only-secret' }, body: JSON.stringify({ messageId, from: 'PayLah <paylah.alert@dbs.com>', subject: 'Test', body, receivedAt: '2026-12-28T20:00:00+08:00' }) });
    assert.deepEqual(await response.json(), { status: 'created' });
    return (await database.transaction.findUniqueOrThrow({ where: { clientId: `email:${messageId}` } })).note;
  };
  type Changes = { transactions: { id: string; amount: string }[]; ids?: string[]; cursor: string };
  const changes = async (query = '') => await (await fetch(`${base}/transactions/changes${query}`)).json() as Changes;
  const row = (note: string, extra = {}) => database.transaction.create({ data: { amount: 2.2, type: 'EXPENSE', category: 'FOOD', note, occurredAt: new Date('2026-12-28T04:00:00Z'), ...extra } });
  const age = (id: string) => database.$executeRaw`UPDATE "Transaction" SET "createdAt" = now() - interval '1 day', "updatedAt" = now() - interval '1 day' WHERE id = ${id}`;
  try {
    await t.test('possible duplicates only match payments that were not imported', async () => {
      await database.transaction.deleteMany();
      assert.equal(await importPayment('kopi-1'), 'TEST KOPI');
      assert.equal(await importPayment('kopi-2'), 'TEST KOPI');
      await row('typed by hand', { clientId: 'typed' });
      assert.equal(await importPayment('kopi-3'), 'Possible duplicate: TEST KOPI');
      await database.transaction.deleteMany();
      await row('recurring bill without a client ID');
      assert.equal(await importPayment('kopi-4'), 'Possible duplicate: TEST KOPI');
    });
    await t.test('changes returns only new and edited rows, and says when something was deleted', async () => {
      await database.transaction.deleteMany();
      const old = [await row('a'), await row('b'), await row('c')];
      for (const { id } of old) await age(id);
      const first = await changes();
      assert.equal(first.transactions.length, 3);
      assert.equal(first.ids, undefined);
      const since = (known: number) => changes(`?since=${encodeURIComponent(first.cursor)}&known=${known}`);
      assert.deepEqual({ ...await since(3), cursor: '' }, { transactions: [], cursor: '' });

      await database.transaction.update({ where: { id: old[0].id }, data: { amount: 9 } });
      const added = await row('d');
      const edited = await since(3);
      assert.deepEqual(edited.transactions.map(({ id }) => id).sort(), [old[0].id, added.id].sort());
      assert.equal(edited.ids, undefined);

      await database.transaction.delete({ where: { id: old[1].id } });
      const deleted = await since(3);
      assert.deepEqual(deleted.ids?.sort(), [old[0].id, old[2].id, added.id].sort());
      assert.equal((await since(2)).ids, undefined);
    });
    await t.test('an unreadable cursor falls back to everything', async () => {
      assert.equal((await changes('?since=nonsense&known=1')).transactions.length, 3);
    });
  } finally {
    await database.transaction.deleteMany();
    await database.$disconnect();
    if (previousSecret === undefined) delete process.env.INGEST_SECRET; else process.env.INGEST_SECRET = previousSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
