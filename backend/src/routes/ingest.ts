import { PrismaClient, TxType } from '@prisma/client';
import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { parseDbsAlert } from '../ingest/dbs';
import { parsePaylahAlert } from '../ingest/paylah';
import { ignoredCounterparty } from '../ingest/types';
import { parseUobAlert } from '../ingest/uob';

const allowedSenders = new Set(['ibanking.alert@dbs.com', 'paylah.alert@dbs.com', 'unialerts@uobgroup.com']);

export const createIngestRouter = (database: PrismaClient = prisma) => {
  const router = Router();
  router.post('/email', async (req, res, next) => {
    const secret = process.env.INGEST_SECRET;
    if (!secret || req.header('X-Ingest-Secret') !== secret) { res.status(401).json({ error: 'Unauthorized' }); return; }
    const { messageId, from, body, receivedAt } = req.body ?? {};
    if (![messageId, from, req.body?.subject, body, receivedAt].every((value) => typeof value === 'string' && value.trim())) { res.status(400).json({ error: 'messageId, from, subject, body, and receivedAt are required' }); return; }
    const sender = String(from).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase();
    if (!sender || !allowedSenders.has(sender)) { res.json({ status: 'ignored' }); return; }
    const parsed = sender === 'unialerts@uobgroup.com' ? parseUobAlert(body, process.env.OWNER_NAME ?? '', receivedAt) : sender === 'paylah.alert@dbs.com' ? parsePaylahAlert(body, receivedAt) : parseDbsAlert(body, receivedAt);
    if (parsed.status !== 'created') { res.json({ status: parsed.status }); return; }
    if (ignoredCounterparty(parsed.counterparty, process.env.OWNER_NAME ?? '', process.env.IGNORE_COUNTERPARTIES ?? '')) { res.json({ status: 'ignored' }); return; }
    const clientId = `email:${messageId}`;
    try {
      const existing = await database.transaction.findUnique({ where: { clientId } });
      if (existing) { res.json({ status: 'duplicate' }); return; }
      const type: TxType = parsed.type;
      const lower = new Date(parsed.occurredAt.getTime() - 2 * 86400000), upper = new Date(parsed.occurredAt.getTime() + 2 * 86400000);
      const possible = await database.transaction.findFirst({ where: { type, amount: parsed.amount, occurredAt: { gte: lower, lte: upper } } });
      const note = `${possible ? 'Possible duplicate: ' : ''}${parsed.counterparty}`;
      await database.transaction.upsert({ where: { clientId }, create: { clientId, amount: parsed.amount, type, category: type === 'INCOME' ? 'INCOME' : 'OTHER', note, occurredAt: parsed.occurredAt, needsReview: true }, update: {} });
      res.json({ status: 'created' });
    } catch (error) { next(error); }
  });
  return router;
};

export const ingestRouter = createIngestRouter();
