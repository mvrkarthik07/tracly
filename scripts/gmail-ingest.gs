function ingestBankAlerts() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('INGEST_URL');
  var secret = props.getProperty('INGEST_SECRET');
  if (!url || !secret) throw new Error('Set INGEST_URL and INGEST_SECRET in Script Properties.');
  var now = Date.now();
  var oldest = now - 7 * 86400000;
  // Earlier versions kept every ID in one property. Move them, so deleted imports are not sent again.
  var previous = JSON.parse(props.getProperty('PROCESSED_MESSAGES') || '{}');
  Object.keys(previous).forEach(function (id) { props.setProperty('msg:' + id, previous[id].at + ' ' + previous[id].status); });
  props.deleteProperty('PROCESSED_MESSAGES');
  var stored = props.getProperties();
  Object.keys(stored).forEach(function (key) { if (key.indexOf('msg:') === 0 && Number(stored[key].split(' ')[0]) < oldest) props.deleteProperty(key); });
  var doneLabel = GmailApp.getUserLabelByName('tracly-done') || GmailApp.createLabel('tracly-done');
  var unparsedLabel = GmailApp.getUserLabelByName('tracly-unparsed') || GmailApp.createLabel('tracly-unparsed');
  var threads = GmailApp.search('{from:ibanking.alert@dbs.com from:paylah.alert@dbs.com from:unialerts@uobgroup.com} newer_than:7d');
  threads.forEach(function (thread) {
    var messages = thread.getMessages();
    var allHandled = true;
    var hasUnparsed = false;
    var skippedOld = false;
    messages.forEach(function (message) {
      var id = message.getId();
      var sentAt = message.getDate().getTime();
      if (sentAt < oldest) { skippedOld = true; return; }
      if (stored['msg:' + id]) { if (stored['msg:' + id].split(' ')[1] === 'unparsed') hasUnparsed = true; return; }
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
        props.setProperty('msg:' + id, sentAt + ' ' + status);
        if (status === 'unparsed') hasUnparsed = true;
      } catch (error) { allHandled = false; }
    });
    if (allHandled && hasUnparsed) { thread.addLabel(unparsedLabel); thread.removeLabel(doneLabel); }
    else if (allHandled) { thread.addLabel(doneLabel); if (!skippedOld) thread.removeLabel(unparsedLabel); }
  });
}

// Run by hand after a parser fix, to send the emails Tracly could not read again.
function retryUnparsed() {
  var props = PropertiesService.getScriptProperties();
  var stored = props.getProperties();
  Object.keys(stored).forEach(function (key) { if (key.indexOf('msg:') === 0 && stored[key].split(' ')[1] === 'unparsed') props.deleteProperty(key); });
  ingestBankAlerts();
}

function installIngestTrigger() {
  ScriptApp.getProjectTriggers().filter(function (trigger) { return ['ingestUobAlerts', 'ingestBankAlerts'].indexOf(trigger.getHandlerFunction()) >= 0; }).forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
  ScriptApp.newTrigger('ingestBankAlerts').timeBased().everyMinutes(15).create();
}
