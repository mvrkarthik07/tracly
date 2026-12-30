export type ParsedUobAlert = { status: 'ignored' } | { status: 'unparsed' } | { status: 'created'; amount: number; recipient: string; occurredAt: Date };

export const parseUobAlert = (body: string, ownerName: string): ParsedUobAlert => {
  const text = body.replace(/\s+/g, ' ').trim();
  if (/^UOB - Your PayNow transfer to .+ on \d{1,2}-[A-Za-z]{3}-\d{4} is successful\.?$/i.test(text)) return { status: 'ignored' };
  const match = text.match(/You made\/scheduled a PayNow transfers of SGD ([\d,]+\.\d{2}) to (.+?) \(NRIC\/FIN ending [A-Z0-9]+\) from your a\/c ending [A-Z0-9]+ at (\d{1,2}:\d{2})(AM|PM) SGT, (\d{1,2}) ([A-Za-z]{3}) (\d{2})\./i);
  if (!match) return { status: 'unparsed' };
  const [, amountText, recipient, time, meridiem, day, monthText, shortYear] = match;
  const months: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  const month = months[monthText[0].toUpperCase() + monthText.slice(1, 3).toLowerCase()];
  if (month === undefined) return { status: 'unparsed' };
  let [hour, minute] = time.split(':').map(Number);
  if (meridiem.toUpperCase() === 'PM' && hour !== 12) hour += 12;
  if (meridiem.toUpperCase() === 'AM' && hour === 12) hour = 0;
  const occurredAt = new Date(Date.UTC(2000 + Number(shortYear), month, Number(day), hour - 8, minute));
  if (occurredAt.getUTCMonth() !== month || occurredAt.getUTCDate() !== Number(day)) return { status: 'unparsed' };
  const cleanRecipient = recipient.trim().replace(/\s+/g, ' ');
  return { status: 'created', amount: Number(amountText.replace(/,/g, '')), recipient: cleanRecipient, occurredAt };
};
