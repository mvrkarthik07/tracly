function ingestBankAlerts() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('INGEST_URL');
  var secret = props.getProperty('INGEST_SECRET');
  if (!url || !secret) throw new Error('Set INGEST_URL and INGEST_SECRET in Script Properties.');
  var now = Date.now();
  var stored = JSON.parse(props.getProperty('PROCESSED_MESSAGES') || '{}');
  Object.keys(stored).forEach(function (id) { if (now - stored[id].at > 14 * 86400000) delete stored[id]; });
  var doneLabel = GmailApp.getUserLabelByName('tracly-done') || GmailApp.createLabel('tracly-done');
  var unparsedLabel = GmailApp.getUserLabelByName('tracly-unparsed') || GmailApp.createLabel('tracly-unparsed');
  var threads = GmailApp.search('{from:ibanking.alert@dbs.com from:paylah.alert@dbs.com from:unialerts@uobgroup.com} newer_than:7d');
  threads.forEach(function (thread) {
    var messages = thread.getMessages();
    var allHandled = true;
    var hasUnparsed = false;
    messages.forEach(function (message) {
      var id = message.getId();
      if (stored[id]) { if (stored[id].status === 'unparsed') hasUnparsed = true; return; }
      try {
        var response = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'application/json',
          headers: { 'X-Ingest-Secret': secret },
          payload: JSON.stringify({ messageId: id, from: message.getFrom(), subject: message.getSubject(), body: message.getPlainBody(), receivedAt: message.getDate().toISOString() }),
          muteHttpExceptions: true
        });
        var code = response.getResponseCode();
        if (code < 200 || code >= 300) { allHandled = false; return; }
        var status = JSON.parse(response.getContentText()).status;
        if (['created', 'duplicate', 'ignored', 'unparsed'].indexOf(status) < 0) { allHandled = false; return; }
        stored[id] = { at: now, status: status };
        if (status === 'unparsed') hasUnparsed = true;
      } catch (error) { allHandled = false; }
    });
    if (allHandled && hasUnparsed) { thread.addLabel(unparsedLabel); thread.removeLabel(doneLabel); }
    else if (allHandled) { thread.addLabel(doneLabel); thread.removeLabel(unparsedLabel); }
  });
  props.setProperty('PROCESSED_MESSAGES', JSON.stringify(stored));
}

function installIngestTrigger() {
  ScriptApp.getProjectTriggers().filter(function (trigger) { return ['ingestUobAlerts', 'ingestBankAlerts'].indexOf(trigger.getHandlerFunction()) >= 0; }).forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
  ScriptApp.newTrigger('ingestBankAlerts').timeBased().everyMinutes(15).create();
}
