import { createHash, timingSafeEqual } from 'node:crypto';
import { PrismaClient, TxType } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { parseDbsAlert } from '../ingest/dbs';
import { parsePaylahAlert } from '../ingest/paylah';
import { ignoredCounterparty } from '../ingest/types';
import { parseUobAlert } from '../ingest/uob';

const allowedSenders = new Set(['ibanking.alert@dbs.com', 'paylah.alert@dbs.com', 'unialerts@uobgroup.com']);

// The display name can hold any text, so only the final <address> counts, or a value that is nothing but an address.
export const senderAddress = (from: string) => (from.match(/<([^<>]*)>\s*$/)?.[1] ?? from).trim().toLowerCase();

const digest = (value: string) => createHash('sha256').update(value).digest();
export const secretMatches = (given: string | undefined, secret: string | undefined) => Boolean(given && secret) && timingSafeEqual(digest(given!), digest(secret!));

export const createIngestRouter = (database: PrismaClient = prisma) => {
  const router = Router();
  router.post('/email', async (req, res, next) => {
    if (!secretMatches(req.header('X-Ingest-Secret'), process.env.INGEST_SECRET)) { res.status(401).json({ error: 'Unauthorized' }); return; }
    const { messageId, from, body, receivedAt } = req.body ?? {};
    if (![messageId, from, req.body?.subject, body, receivedAt].every((value) => typeof value === 'string' && value.trim())) { res.status(400).json({ error: 'messageId, from, subject, body, and receivedAt are required' }); return; }
    const sender = senderAddress(from);
    if (!allowedSenders.has(sender)) { res.json({ status: 'ignored' }); return; }
    const parsed = sender === 'unialerts@uobgroup.com' ? parseUobAlert(body, process.env.OWNER_NAME ?? '', receivedAt) : sender === 'paylah.alert@dbs.com' ? parsePaylahAlert(body, receivedAt) : parseDbsAlert(body, receivedAt);
    if (parsed.status !== 'created') { res.json({ status: parsed.status }); return; }
    if (ignoredCounterparty(parsed.counterparty, process.env.OWNER_NAME ?? '', process.env.IGNORE_COUNTERPARTIES ?? '')) { res.json({ status: 'ignored' }); return; }
    const clientId = `email:${messageId}`;
    try {
      const existing = await database.transaction.findUnique({ where: { clientId } });
      if (existing) { res.json({ status: 'duplicate' }); return; }
      const type: TxType = parsed.type;
      const lower = new Date(parsed.occurredAt.getTime() - 2 * 86400000), upper = new Date(parsed.occurredAt.getTime() + 2 * 86400000);
      // clientId is null on recurring payments, and SQL's NOT LIKE would drop those rows.
      const notImported = { OR: [{ clientId: null }, { NOT: { clientId: { startsWith: 'email:' } } }] };
      const possible = await database.transaction.findFirst({ where: { type, amount: parsed.amount, occurredAt: { gte: lower, lte: upper }, ...notImported } });
      const note = `${possible ? 'Possible duplicate: ' : ''}${parsed.counterparty}`;
      await database.transaction.upsert({ where: { clientId }, create: { clientId, amount: parsed.amount, type, category: type === 'INCOME' ? 'INCOME' : 'OTHER', note, occurredAt: parsed.occurredAt, needsReview: true }, update: {} });
      res.json({ status: 'created' });
    } catch (error) { next(error); }
  });
  return router;
};

export const ingestRouter = createIngestRouter();
