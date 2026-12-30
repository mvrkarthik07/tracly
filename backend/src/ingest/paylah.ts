import { cleanedCounterparty, inferredDate, normalizedBody, type ParsedAlert } from './types';

export const parsePaylahAlert = (body: string, receivedAt: string): ParsedAlert => {
  const text = normalizedBody(body);
  if (/\bdeclined\b|\bstatement notice\b/i.test(text)) return { status: 'ignored' };
  const match = text.match(/(?:PayLah!\s+refund transaction.*?\s+)?Date & Time:\s*(\d{1,2})\s*([A-Za-z]{3})\s*(\d{1,2}:\d{2})(?:\s*\(SGT\)|\s+SGT)?\s+Amount:\s*(?:SGD\s*|S\$)([\d,]+\.\d{2})\s+From:\s*(.+?)\s+To:\s*(.+)$/i);
  if (!match) return { status: 'unparsed' };
  const [, day, monthText, time, amount, from, to] = match;
  const month = new Date(`${monthText} 1, 2000`).getMonth() + 1;
  const occurredAt = inferredDate(Number(day), month, time, receivedAt);
  if (!occurredAt) return { status: 'unparsed' };
  const refund = /PayLah!\s+refund transaction/i.test(text);
  return { status: 'created', amount: Number(amount.replace(/,/g, '')), type: refund ? 'INCOME' : 'EXPENSE', counterparty: cleanedCounterparty(refund ? from : to), occurredAt };
};
