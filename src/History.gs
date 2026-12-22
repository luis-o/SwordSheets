/**
 * SwordSheets — cell history, row comments and the installable edit trigger.
 */

var HISTORY_HEADERS_ = ['Timestamp', 'User', 'Sheet ID', 'Sheet', 'Row ID', 'Task', 'Field', 'Old value', 'New value'];
var COMMENT_HEADERS_ = ['Timestamp', 'User', 'Sheet ID', 'Sheet', 'Row ID', 'Comment'];

function logSheet_(name, headers) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#24292f').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
    sh.hideSheet();
  }
  return sh;
}

function currentUser_() {
  try { return Session.getActiveUser().getEmail() || 'unknown'; } catch (e) { return 'unknown'; }
}

/** entries: [{sheet, rowId, task, field, oldValue, newValue, user?}] */
function logChanges_(entries) {
  if (!entries || !entries.length) return;
  var sh = logSheet_(SS.HISTORY_SHEET, HISTORY_HEADERS_);
  var now = new Date(), user = currentUser_();
  var rows = entries.map(function (e) {
    return [now, e.user || user, e.sheet.getSheetId(), e.sheet.getName(), e.rowId, e.task, e.field,
      String(e.oldValue == null ? '' : e.oldValue).slice(0, 5000), String(e.newValue == null ? '' : e.newValue).slice(0, 5000)];
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

/* ------------------------------------------------------------------ */
/* Installable onEdit trigger                                          */
/* ------------------------------------------------------------------ */

function installTriggers() {
  var ss = SpreadsheetApp.getActive();
  var handlers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var exists = handlers.indexOf('handleEdit') >= 0 && handlers.indexOf('dailyRefresh') >= 0;
  if (handlers.indexOf('handleEdit') < 0) ScriptApp.newTrigger('handleEdit').forSpreadsheet(ss).onEdit().create();
  if (handlers.indexOf('dailyRefresh') < 0) ScriptApp.newTrigger('dailyRefresh').timeBased().everyDays(1).atHour(6).create();
  logSheet_(SS.HISTORY_SHEET, HISTORY_HEADERS_);
  logSheet_(SS.COMMENTS_SHEET, COMMENT_HEADERS_);
  ensureSettingsSheet_();
  ss.toast(exists ? 'Already enabled.' : 'Cell history, auto-scheduling and daily ETA refresh are on.', SS.APP_NAME, 5);
}

/** Runs on every user edit (installed by installTriggers). */
function handleEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (sheet.getName() === SS.SETTINGS_SHEET) { settingsEdited_(); return; }
  if (!isProjectSheet_(sheet)) return;
  var r0 = e.range.getRow(), r1 = e.range.getLastRow();
  var c0 = e.range.getColumn(), c1 = e.range.getLastColumn();
  if (r1 < 2) return; // header row

  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(25000)) return;
  try {
    var ctx = readProject_(sheet);
    var keyByCol = {};
    Object.keys(ctx.col).forEach(function (k) { keyByCol[ctx.col[k] + 1] = k; });
    var byRow = {};
    ctx.tasks.forEach(function (t) { byRow[t.row] = t; });
    var settings = getSettings_();
    var single = r0 === r1 && c0 === c1;

    // 1. History
    var log = [], hints = {}, needsRecalc = false, structural = false, completeRows = {};
    var maxCells = 500, count = 0;
    for (var r = Math.max(r0, 2); r <= r1 && count < maxCells; r++) {
      var t = byRow[r];
      for (var c = c0; c <= c1 && count < maxCells; c++, count++) {
        var key = keyByCol[c] || '';
        var newVal = ctx.values[r - 2] ? ctx.values[r - 2][c - 1] : '';
        var oldVal = single ? (e.oldValue == null ? '' : e.oldValue) : '(bulk edit)';
        if ((key === 'start' || key === 'end') && single && oldVal !== '' && !isNaN(Number(oldVal))) {
          oldVal = dayToIso_(Number(oldVal) - SERIAL_OFFSET_);
        }
        if (key === 'pct' && single && oldVal !== '' && !isNaN(Number(oldVal))) {
          oldVal = Math.round(Number(oldVal) * 100) + '%';
        }
        log.push({
          sheet: sheet, rowId: t ? t.id : '', task: t ? t.name : '',
          field: ctx.headers[c - 1] || colLetter_(c),
          oldValue: oldVal, newValue: displayFor_(key, newVal, ctx.tz)
        });
        if (SS.SCHEDULE_KEYS.indexOf(key) >= 0 || key === 'name' || key === 'id') needsRecalc = true;
        if (key === 'start' || key === 'end' || key === 'duration') {
          var prev = hints[r];
          hints[r] = prev === 'end' ? 'end' : (key === 'end' ? 'end' : (prev === 'duration' ? 'duration' : key));
        }
        if (key === 'level' || key === 'name') structural = true;
        if (key === 'status' && String(newVal).trim() === settings.completeStatus && t && !t.hasChildren) completeRows[r] = true;
      }
    }
    logChanges_(log);

    // 2. Marking a task complete sets 100%
    if (ctx.col.pct != null) {
      var upd = {};
      Object.keys(completeRows).forEach(function (r) { upd[r] = 1; });
      if (Object.keys(upd).length) { writeColumn_(sheet, ctx.col.pct, upd); needsRecalc = true; }
    }

    // 3. IDs, schedule, roll-ups, structure
    if (needsRecalc) {
      var ctx2 = recalc_(sheet, hints);
      if (structural || ctx2.levelChanged) applyStructure_(ctx2);
      if (ctx2.warnings.length) SpreadsheetApp.getActive().toast(ctx2.warnings.slice(0, 5).join('\n'), 'SwordSheets', 8);
    }
  } catch (err) {
    SpreadsheetApp.getActive().toast(String(err.message || err), 'SwordSheets error', 8);
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Row details sidebar API                                             */
/* ------------------------------------------------------------------ */

function getRowDetails() {
  var sheet = SpreadsheetApp.getActiveSheet();
  if (!isProjectSheet_(sheet)) return { error: 'Open a SwordSheets project sheet and select a row.' };
  var range = sheet.getActiveRange();
  var row = range ? range.getRow() : 0;
  if (row < 2) return { error: 'Select a task row.', sheetName: sheet.getName() };
  var ctx = readProject_(sheet);
  var t = ctx.tasks.filter(function (x) { return x.row === row; })[0];
  if (!t) return { error: 'This row has no task yet.', sheetName: sheet.getName(), row: row };
  var sid = sheet.getSheetId();
  var tz = ctx.tz;
  var fmt = function (d) { return Utilities.formatDate(new Date(d), tz, 'yyyy-MM-dd HH:mm'); };

  var hist = [];
  var hs = SpreadsheetApp.getActive().getSheetByName(SS.HISTORY_SHEET);
  if (hs && hs.getLastRow() > 1) {
    hs.getRange(2, 1, hs.getLastRow() - 1, HISTORY_HEADERS_.length).getValues().forEach(function (r) {
      if (String(r[2]) === String(sid) && String(r[4]) === t.id) {
        hist.push({ when: fmt(r[0]), user: r[1], field: r[6], oldValue: String(r[7]), newValue: String(r[8]) });
      }
    });
  }
  var comments = [];
  var cs = SpreadsheetApp.getActive().getSheetByName(SS.COMMENTS_SHEET);
  if (cs && cs.getLastRow() > 1) {
    cs.getRange(2, 1, cs.getLastRow() - 1, COMMENT_HEADERS_.length).getValues().forEach(function (r) {
      if (String(r[2]) === String(sid) && String(r[4]) === t.id) {
        comments.push({ when: fmt(r[0]), user: r[1], text: String(r[5]) });
      }
    });
  }
  return {
    sheetName: sheet.getName(), row: row,
    task: {
      id: t.id, name: t.name, assignee: t.assignee, status: t.status, priority: t.priority,
      start: dayToIso_(t.start), end: dayToIso_(t.end), duration: t.duration,
      predecessors: t.predecessors, pct: t.pct, notes: t.notes, extra: t.extra
    },
    statusColors: SS.STATUS_COLORS,
    history: hist.reverse().slice(0, 100),
    comments: comments
  };
}

function addComment(sheetName, rowId, text) {
  text = String(text || '').trim();
  if (!text) throw new Error('Comment is empty.');
  var sheet = resolveSheet_(sheetName);
  var cs = logSheet_(SS.COMMENTS_SHEET, COMMENT_HEADERS_);
  cs.appendRow([new Date(), currentUser_(), sheet.getSheetId(), sheet.getName(), String(rowId), text.slice(0, 20000)]);
  return getRowDetails();
}

/** Activity feed for the dashboard. */
function recentActivity_(sheet, limit) {
  var hs = SpreadsheetApp.getActive().getSheetByName(SS.HISTORY_SHEET);
  if (!hs || hs.getLastRow() < 2) return [];
  var n = Math.min(hs.getLastRow() - 1, 2000);
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var vals = hs.getRange(hs.getLastRow() - n + 1, 1, n, HISTORY_HEADERS_.length).getValues();
  var out = [];
  for (var i = vals.length - 1; i >= 0 && out.length < limit; i--) {
    var r = vals[i];
    if (String(r[2]) !== String(sheet.getSheetId())) continue;
    out.push({
      when: Utilities.formatDate(new Date(r[0]), tz, 'yyyy-MM-dd HH:mm'),
      user: r[1], rowId: r[4], task: r[5], field: r[6], oldValue: String(r[7]), newValue: String(r[8])
    });
  }
  return out;
}


/** Settings changed (working days, holidays, calendars…): re-run every project's schedule. */
function settingsEdited_() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(25000)) return;
  try {
    var n = refreshAllProjects_();
    SpreadsheetApp.getActive().toast('Settings saved — ' + n + ' project schedule(s) updated.', SS.APP_NAME, 4);
  } catch (err) {
    SpreadsheetApp.getActive().toast(String(err.message || err), 'SwordSheets error', 8);
  } finally {
    lock.releaseLock();
  }
}
