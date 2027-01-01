import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(path.resolve(__dirname, '../../../scripts/gmail-ingest.gs'), 'utf8');
const day = 86400000;

const setup = (properties: Record<string, string> = {}, statusFor: (id: string) => string = () => 'created') => {
  const props = new Map(Object.entries({ INGEST_URL: 'https://example.test', INGEST_SECRET: 'test-only-secret', ...properties }));
  const sent: string[] = [], labels = new Set<string>();
  const state = { messages: [] as { id: string; at: number }[], failOn: '' };
  const label = (name: string) => ({ name });
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key: string) => props.get(key) ?? null,
      getProperties: () => Object.fromEntries(props),
      setProperty: (key: string, value: string) => { if (value.length > 9 * 1024) throw new Error('Argument too large'); props.set(key, value); },
      deleteProperty: (key: string) => props.delete(key),
    }) },
    GmailApp: { getUserLabelByName: label, createLabel: label, search: () => [{
      getMessages: () => state.messages.map(({ id, at }) => ({ getId: () => id, getDate: () => new Date(at), getFrom: () => 'TEST <unialerts@uobgroup.com>', getSubject: () => 'Test', getPlainBody: () => 'Test' })),
      addLabel: ({ name }: { name: string }) => labels.add(name), removeLabel: ({ name }: { name: string }) => labels.delete(name),
    }] },
    UrlFetchApp: { fetch: (_url: string, options: { payload: string }) => {
      const id = JSON.parse(options.payload).messageId as string;
      if (id === state.failOn) throw new Error('Exceeded maximum execution time');
      sent.push(id); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ status: statusFor(id) }) };
    } },
  });
  vm.runInContext(source, context);
  return { props, sent, labels, state, run: () => vm.runInContext('ingestBankAlerts()', context), retry: () => vm.runInContext('retryUnparsed()', context) };
};

test('hundreds of messages are each remembered and never sent twice', () => {
  const gmail = setup(); gmail.state.messages = Array.from({ length: 400 }, (_, index) => ({ id: `message-id-${index}`, at: Date.now() - day }));
  gmail.run(); gmail.run();
  assert.equal(gmail.sent.length, 400);
});

test('each message is remembered before the next one is sent', () => {
  const gmail = setup({}, (id) => { if (id === 'b') assert.ok([...gmail.props.keys()].some((key) => key.includes('a'))); return 'created'; });
  gmail.state.messages = [{ id: 'a', at: Date.now() }, { id: 'b', at: Date.now() }];
  gmail.run();
  assert.deepEqual(gmail.sent, ['a', 'b']);
  assert.equal(gmail.labels.has('tracly-done'), true);
});

test('messages older than 7 days are never sent and their records are removed', () => {
  const now = Date.now();
  const gmail = setup({ 'msg:old': `${now - 8 * day} created`, 'msg:new': `${now - day} created` });
  gmail.state.messages = [{ id: 'old', at: now - 8 * day }, { id: 'ancient', at: now - 30 * day }, { id: 'new', at: now - day }];
  gmail.run();
  assert.deepEqual(gmail.sent, []);
  assert.deepEqual([...gmail.props.keys()].filter((key) => key.startsWith('msg:')), ['msg:new']);
});

test('records from the previous version are kept, so deleted imports stay deleted', () => {
  const gmail = setup({ PROCESSED_MESSAGES: JSON.stringify({ seen: { at: Date.now() - day, status: 'created' } }) });
  gmail.state.messages = [{ id: 'seen', at: Date.now() - 2 * day }];
  gmail.run(); gmail.run();
  assert.deepEqual(gmail.sent, []);
  assert.equal(gmail.props.has('PROCESSED_MESSAGES'), false);
});

test('unparsed messages keep their label and failures are retried', () => {
  const gmail = setup({}, () => 'unparsed'); gmail.state.messages = [{ id: 'a', at: Date.now() }, { id: 'b', at: Date.now() }]; gmail.state.failOn = 'b';
  gmail.run(); assert.equal(gmail.labels.size, 0);
  gmail.state.failOn = ''; gmail.run();
  assert.deepEqual(gmail.sent, ['a', 'b']);
  assert.deepEqual([...gmail.labels], ['tracly-unparsed']);
});

test('retryUnparsed sends only the unparsed messages again', () => {
  const now = Date.now();
  const gmail = setup({ 'msg:bad': `${now - day} unparsed`, 'msg:good': `${now - day} created` });
  gmail.state.messages = [{ id: 'bad', at: now - day }, { id: 'good', at: now - day }];
  gmail.labels.add('tracly-unparsed');
  gmail.retry();
  assert.deepEqual(gmail.sent, ['bad']);
  assert.deepEqual([...gmail.labels], ['tracly-done']);
});
