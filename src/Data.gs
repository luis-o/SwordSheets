/**
 * SwordSheets — sheet data access, recalculation, structure and the API used by
 * the Gantt / Card / Calendar / Dashboard / Form views.
 */

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

var SERIAL_OFFSET_ = 25569; // days between 1899-12-30 (Sheets epoch) and 1970-01-01

function toDay_(v, tz) {
  if (v === '' || v == null) return null;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    var s = Utilities.formatDate(v, tz, 'yyyy-MM-dd').split('-');
    return Math.round(Date.UTC(+s[0], +s[1] - 1, +s[2]) / 864e5);
  }
  if (typeof v === 'number') return Math.floor(v) - SERIAL_OFFSET_;
  var str = String(v).trim();
  var m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5);
  m = str.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2}|\d{4})$/); // dd/mm/yyyy or dd/mm/yy
  if (m) return Math.round(Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]) / 864e5);
  return null;
}

function toSerial_(day) {
  return day == null ? '' : day + SERIAL_OFFSET_;
}

function dayToIso_(day) {
  if (day == null) return '';
  return new Date(day * 864e5).toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function splitList_(s) {
  return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(String);
}

function ensureSettingsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SS.SETTINGS_SHEET);
  if (sh) return sh;
  sh = ss.getSheetByName(SS.OLD_SETTINGS_SHEET);
  if (sh) return sh.setName(SS.SETTINGS_SHEET);
  sh = ss.insertSheet(SS.SETTINGS_SHEET);
  var rows = [['Setting', 'Value']];
  Object.keys(SS.DEFAULT_SETTINGS).forEach(function (k) { rows.push([k, SS.DEFAULT_SETTINGS[k]]); });
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange('D1').setValue('Holidays (one date per row)');
  sh.getRange('A1:B1').setFontWeight('bold').setBackground('#24292f').setFontColor('#ffffff');
  sh.getRange('D1').setFontWeight('bold').setBackground('#24292f').setFontColor('#ffffff');
  sh.getRange('D2:D').setNumberFormat(SS.DATE_FORMAT);
  sh.setColumnWidth(1, 160);
  sh.setColumnWidth(2, 420);
  sh.setColumnWidth(4, 200);
  sh.getRange('A' + (rows.length + 2)).setValue(
    'Lists are comma separated. After changing Statuses or Priorities run SwordSheets › Apply settings to all projects.'
  ).setFontStyle('italic').setFontColor('#666666');
  ensureCalendarsTable_(sh);
  return sh;
}

/**
 * Named working calendars (e.g. one per supplier), in columns F–I of the
 * settings sheet: name, working days ("Mon-Fri", "Mon-Sat", "Sun-Sun" = every
 * day), its own holidays, and whether the main holiday list also applies.
 * Tasks pick one in their Calendar column; blank uses the main Working days.
 */
function ensureCalendarsTable_(sh) {
  var c0 = SS.CALENDARS_COL;
  if (String(sh.getRange(1, c0).getValue()).trim() === SS.CALENDARS_HEADERS[0]) return;
  sh.getRange(1, c0, 1, 4).setValues([SS.CALENDARS_HEADERS])
    .setFontWeight('bold').setBackground('#24292f').setFontColor('#ffffff');
  sh.getRange(2, c0, 1, 4).setValues([['Standard', 'Mon-Fri', '', true]]);
  sh.getRange(2, c0 + 3, 200, 1).insertCheckboxes();
  sh.setColumnWidth(c0, 120); sh.setColumnWidth(c0 + 1, 130); sh.setColumnWidth(c0 + 2, 260); sh.setColumnWidth(c0 + 3, 150);
  sh.getRange(1, c0 + 1).setNote('Day names or ranges: "Mon-Fri", "Mon-Sat", "Sun-Thu", "Sun-Sun" (every day), or a list like "Mon, Wed, Fri".');
  sh.getRange(1, c0 + 2).setNote('Dates such as 2027-01-01, 2027-04-25 (comma separated). These apply only to this calendar.');
  sh.getRange(1, c0 + 3).setNote('Ticked: the main Holidays list (column D) also applies to this calendar.');
  sh.getRange(1, c0).setNote('Pick a calendar per task in the project sheet\'s Calendar column. Blank uses the main Working days and Holidays.');
}

/** Calendars for the scheduler: { name: {workingDays, holidays} }. */
function calendarMap_(settings) {
  var m = {};
  (settings.calendars || []).forEach(function (c) { m[c.name] = { workingDays: c.workingDays, holidays: c.holidays }; });
  return m;
}

/** The Calendar object a task uses (its named calendar, or the default). */
function calFor_(settings, name) {
  var nm = String(name || '').trim().toLowerCase();
  var c = (settings.calendars || []).filter(function (x) { return x.name.toLowerCase() === nm; })[0];
  return c ? new SS_SCHED.Calendar(c.workingDays, c.holidays) : new SS_SCHED.Calendar(settings.workingDays, settings.holidays);
}

function getSettings_() {
  var sh = ensureSettingsSheet_();
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var last = Math.max(sh.getLastRow(), 2);
  var kv = {};
  sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (r) {
    if (r[0]) kv[String(r[0]).trim()] = r[1];
  });
  var get = function (k) { return kv[k] != null && kv[k] !== '' ? kv[k] : SS.DEFAULT_SETTINGS[k]; };
  var holidays = sh.getRange(2, 4, last - 1, 1).getValues()
    .map(function (r) { return toDay_(r[0], tz); })
    .filter(function (d) { return d != null; });
  ensureCalendarsTable_(sh);
  var calendars = [];
  var lastCal = Math.max(sh.getLastRow(), 2);
  sh.getRange(2, SS.CALENDARS_COL, lastCal - 1, 4).getValues().forEach(function (r) {
    var name = String(r[0]).trim();
    if (!name) return;
    var own = (Object.prototype.toString.call(r[2]) === '[object Date]' ? [r[2]] : String(r[2]).split(/[,;\n]/))
      .map(function (x) { return toDay_(typeof x === 'string' ? x.trim() : x, tz); })
      .filter(function (d) { return d != null; });
    var useMain = r[3] === true || String(r[3]).toUpperCase() === 'TRUE';
    calendars.push({
      name: name,
      workingDays: SS_SCHED.parseWorkingDays(r[1] === '' ? get('Working days') : r[1]),
      holidays: useMain ? own.concat(holidays) : own
    });
  });
  return {
    workingDays: SS_SCHED.parseWorkingDays(get('Working days')).map(function (i) { return SS_SCHED.DOW_NAMES[i]; }),
    calendars: calendars,
    statuses: splitList_(get('Statuses')),
    completeStatus: String(get('Complete status')).trim(),
    priorities: splitList_(get('Priorities')),
    holidays: holidays
  };
}

/* ------------------------------------------------------------------ */
/* Project sheets                                                      */
/* ------------------------------------------------------------------ */

function isProjectSheet_(sheet) {
  if (!sheet) return false;
  return sheet.getDeveloperMetadata().some(function (m) {
    return m.getKey() === SS.METADATA_KEY && m.getValue() === 'project';
  });
}

function getProjectSheets_() {
  return SpreadsheetApp.getActive().getSheets().filter(isProjectSheet_);
}

function sheetById_(id) {
  var list = SpreadsheetApp.getActive().getSheets();
  for (var i = 0; i < list.length; i++) if (String(list[i].getSheetId()) === String(id)) return list[i];
  return null;
}

/** Name → that sheet; otherwise the active sheet if it is a project; otherwise the first project. */
function resolveSheet_(name) {
  var ss = SpreadsheetApp.getActive();
  if (name) {
    var s = ss.getSheetByName(name);
    if (s && isProjectSheet_(s)) return s;
  }
  var active = ss.getActiveSheet();
  if (isProjectSheet_(active)) return active;
  var all = getProjectSheets_();
  if (all.length) return all[0];
  throw new Error('No SwordSheets project sheet found. Use SwordSheets › New project sheet first.');
}

/** List of projects for view pickers. */
function listProjects() {
  return getProjectSheets_().map(function (s) { return s.getName(); });
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

function numOrNull_(v) {
  if (v === '' || v == null) return null;
  var n = Number(v);
  return isNaN(n) ? null : n;
}

function readProject_(sheet) {
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var lastRow = sheet.getLastRow();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  var col = {}, known = {};
  SS.COLUMNS.forEach(function (c) {
    known[c.header] = true;
    var i = headers.indexOf(c.header);
    if (i >= 0) col[c.key] = i;
  });
  if (col.name == null) throw new Error('Sheet "' + sheet.getName() + '" has no "Task" column.');
  var extra = [];
  headers.forEach(function (h, i) { if (h && !known[h]) extra.push({ header: h, index: i }); });

  var values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  var cell = function (r, key) { return col[key] == null ? '' : r[col[key]]; };
  var tasks = [];
  values.forEach(function (r, k) {
    var name = String(cell(r, 'name')).trim();
    var id = String(cell(r, 'id')).trim();
    if (!name && !id) return;
    var dur = cell(r, 'duration');
    if (typeof dur === 'string') dur = dur.trim() === '' ? null : parseInt(dur, 10);
    if (dur === '' || (typeof dur === 'number' && isNaN(dur))) dur = null;
    var pct = cell(r, 'pct');
    pct = pct === '' || pct == null ? 0 : Number(String(pct).replace('%', ''));
    if (isNaN(pct)) pct = 0;
    if (pct > 1) pct = pct / 100;
    var ex = {};
    extra.forEach(function (x) {
      var v = r[x.index];
      ex[x.header] = Object.prototype.toString.call(v) === '[object Date]' ? dayToIso_(toDay_(v, tz)) : String(v);
    });
    tasks.push({
      row: k + 2,
      id: id,
      name: name,
      level: Number(cell(r, 'level')) || 0,
      assignee: String(cell(r, 'assignee')).trim(),
      status: String(cell(r, 'status')).trim(),
      priority: String(cell(r, 'priority')).trim(),
      start: toDay_(cell(r, 'start'), tz),
      end: toDay_(cell(r, 'end'), tz),
      duration: dur,
      predecessors: String(cell(r, 'predecessors')).trim(),
      calendar: String(cell(r, 'calendar')).trim(),
      pct: pct,
      notes: String(cell(r, 'notes')),
      bStart: toDay_(cell(r, 'bStart'), tz),
      bEnd: toDay_(cell(r, 'bEnd'), tz),
      prev: {
        eStart: toDay_(cell(r, 'eStart'), tz),
        eEnd: toDay_(cell(r, 'eEnd'), tz),
        variance: numOrNull_(cell(r, 'variance')),
        float: numOrNull_(cell(r, 'float'))
      },
      extra: ex
    });
  });
  return {
    sheet: sheet, tz: tz, headers: headers, col: col, extra: extra,
    values: values, tasks: tasks, lastRow: lastRow, lastCol: lastCol
  };
}

/* ------------------------------------------------------------------ */
/* Writing                                                             */
/* ------------------------------------------------------------------ */

/** Write {row: value} into one column, batching contiguous rows. */
function writeColumn_(sheet, colIndex0, updates) {
  var rows = Object.keys(updates).map(Number).sort(function (a, b) { return a - b; });
  var i = 0;
  while (i < rows.length) {
    var j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++;
    var vals = [];
    for (var k = i; k <= j; k++) vals.push([updates[rows[k]]]);
    sheet.getRange(rows[i], colIndex0 + 1, vals.length, 1).setValues(vals);
    i = j + 1;
  }
}

function nextId_(ctx) {
  var props = PropertiesService.getDocumentProperties();
  var key = 'ss_lastId_' + ctx.sheet.getSheetId();
  var max = Number(props.getProperty(key)) || 0;
  ctx.tasks.forEach(function (t) { var n = parseInt(t.id, 10); if (!isNaN(n) && n > max) max = n; });
  max++;
  props.setProperty(key, String(max));
  return String(max);
}

function assignIds_(ctx) {
  if (ctx.col.id == null) return;
  var updates = {}, any = false;
  ctx.tasks.forEach(function (t) {
    if (!t.id) { t.id = nextId_(ctx); updates[t.row] = Number(t.id); any = true; }
  });
  if (any) writeColumn_(ctx.sheet, ctx.col.id, updates);
}

/**
 * Re-read the sheet, run the scheduler and write back any changed values.
 * @param hints {row: 'start'|'end'|'duration'} – what the user just edited.
 */
function recalc_(sheet, hints) {
  var ctx = readProject_(sheet);
  assignIds_(ctx);
  var settings = getSettings_();
  var before = ctx.tasks.map(function (t) {
    t.predecessorsBefore = t.predecessors;
    return { start: t.start, end: t.end, duration: t.duration, pct: t.pct, level: t.level };
  });
  ctx.tasks.forEach(function (t) { if (hints && hints[t.row]) t.changed = hints[t.row]; });
  var res = SS_SCHED.schedule(ctx.tasks, {
    workingDays: settings.workingDays, holidays: settings.holidays, calendars: calendarMap_(settings),
    today: toDay_(new Date(), ctx.tz), completeStatus: settings.completeStatus
  });

  var upd = { start: {}, end: {}, duration: {}, pct: {}, level: {}, eStart: {}, eEnd: {}, variance: {}, float: {}, predecessors: {} };
  var predLog = [];
  ctx.tasks.forEach(function (t, i) {
    var b = before[i];
    if (t.predecessorsChanged) {
      upd.predecessors[t.row] = t.predecessors;
      predLog.push({ sheet: sheet, rowId: t.id, task: t.name, field: 'Predecessors',
        oldValue: t.predecessorsBefore, newValue: t.predecessors + ' (lag adjusted to keep the start date)' });
    }
    if (t.start !== b.start) upd.start[t.row] = toSerial_(t.start);
    if (t.end !== b.end) upd.end[t.row] = toSerial_(t.end);
    if (t.duration !== b.duration && !(t.duration == null && b.duration == null)) {
      upd.duration[t.row] = t.duration == null ? '' : t.duration;
    }
    if (Math.abs((t.pct || 0) - (b.pct || 0)) > 0.0005) upd.pct[t.row] = t.pct;
    if (t.level !== b.level) upd.level[t.row] = t.level;
    // Forecast columns
    if (t.eStart !== t.prev.eStart) upd.eStart[t.row] = toSerial_(t.eStart);
    if (t.eEnd !== t.prev.eEnd) upd.eEnd[t.row] = toSerial_(t.eEnd);
    var v = t.variance == null ? null : t.variance;
    if (v !== t.prev.variance) upd.variance[t.row] = v == null ? '' : v;
    var f = t.float == null ? null : t.float;
    if (f !== t.prev.float) upd.float[t.row] = f == null ? '' : f;
  });
  Object.keys(upd).forEach(function (k) {
    if (ctx.col[k] != null && Object.keys(upd[k]).length) writeColumn_(sheet, ctx.col[k], upd[k]);
  });
  if (predLog.length) logChanges_(predLog);
  ctx.settings = settings;
  ctx.warnings = res.warnings;
  ctx.levelChanged = Object.keys(upd.level).length > 0;
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Structure: indentation, bold parents, collapsible row groups        */
/* ------------------------------------------------------------------ */

function applyStructure_(ctx) {
  var sheet = ctx.sheet;
  var n = ctx.lastRow - 1;
  if (n < 1) return;
  var byRow = {};
  ctx.tasks.forEach(function (t) { byRow[t.row] = t; });

  var formats = [], weights = [];
  for (var r = 2; r <= ctx.lastRow; r++) {
    var t = byRow[r];
    var lvl = t ? t.level : 0;
    formats.push([lvl > 0 ? '"' + new Array(lvl * 5 + 1).join(' ') + '"@' : 'General']);
    var w = t && t.hasChildren ? 'bold' : 'normal';
    var rowW = [];
    for (var c = 0; c < ctx.lastCol; c++) rowW.push(w);
    weights.push(rowW);
  }
  sheet.getRange(2, ctx.col.name + 1, n, 1).setNumberFormats(formats);
  sheet.getRange(2, 1, n, ctx.lastCol).setFontWeights(weights);

  // Rebuild row groups so parents can be collapsed like in Smartsheet.
  var all = sheet.getRange(2, 1, n, 1);
  for (var k = 0; k < 10; k++) {
    try { all.shiftRowGroupDepth(-1); } catch (e) { break; }
  }
  sheet.setRowGroupControlPosition(SpreadsheetApp.GroupControlTogglePosition.BEFORE);
  var maxLvl = 0;
  ctx.tasks.forEach(function (t) { if (t.level > maxLvl) maxLvl = t.level; });
  for (var lv = 1; lv <= maxLvl; lv++) {
    var runStart = null, prev = null;
    var flush = function () {
      if (runStart != null) sheet.getRange(runStart, 1, prev - runStart + 1, 1).shiftRowGroupDepth(1);
      runStart = null;
    };
    ctx.tasks.forEach(function (t) {
      if (t.level >= lv) {
        if (runStart != null && t.row !== prev + 1) flush();
        if (runStart == null) runStart = t.row;
        prev = t.row;
      } else {
        flush();
      }
    });
    flush();
  }
}

/* ------------------------------------------------------------------ */
/* Sheet set-up (headers, validation, conditional formatting)          */
/* ------------------------------------------------------------------ */

function colLetter_(n) { // 1-based
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function formatProjectSheet_(sheet) {
  var settings = getSettings_();
  // Make sure every standard column exists (missing ones are appended).
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  if (headers.length === 1 && headers[0] === '') headers = [];
  SS.COLUMNS.forEach(function (c) {
    if (!c.optional && headers.indexOf(c.header) < 0) {
      headers.push(c.header);
      sheet.getRange(1, headers.length).setValue(c.header);
    }
  });
  var col = {};
  SS.COLUMNS.forEach(function (c) { var i = headers.indexOf(c.header); if (i >= 0) col[c.key] = i + 1; });
  var maxRows = sheet.getMaxRows();
  var body = function (key) { return sheet.getRange(2, col[key], Math.max(maxRows - 1, 1), 1); };

  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold').setBackground('#24292f').setFontColor('#ffffff').setVerticalAlignment('middle');
  sheet.setRowHeight(1, 30);
  sheet.setFrozenRows(1);
  SS.COLUMNS.forEach(function (c) { if (col[c.key]) sheet.setColumnWidth(col[c.key], c.width); });

  // Calculated columns: grey, with a note on the header.
  SS.COLUMNS.forEach(function (c) {
    if (!col[c.key] || !(c.computed || c.optional)) return;
    body(c.key).setBackground(SS.COMPUTED_STYLE.bg).setFontColor(SS.COMPUTED_STYLE.fg);
    sheet.getRange(1, col[c.key]).setBackground('#3d444d')
      .setNote(c.computed ? 'Calculated by SwordSheets from today\'s date, % complete and dependencies. Edits are overwritten.'
        : 'Snapshot saved by SwordSheets › Set baseline.');
  });
  ['eStart', 'eEnd', 'bStart', 'bEnd'].forEach(function (k) { if (col[k]) body(k).setNumberFormat(SS.DATE_FORMAT); });
  if (col.variance) body('variance').setNumberFormat('+0"d";-0"d";"on time"').setHorizontalAlignment('right');
  if (col.float) body('float').setNumberFormat('0"d"').setHorizontalAlignment('right');

  body('start').setNumberFormat(SS.DATE_FORMAT);
  body('end').setNumberFormat(SS.DATE_FORMAT);
  body('pct').setNumberFormat('0%');
  body('duration').setNumberFormat('0"d"');
  body('id').setNumberFormat('0').setFontColor('#888888').setHorizontalAlignment('center');
  body('level').setFontColor('#888888').setHorizontalAlignment('center');
  body('predecessors').setNumberFormat('@');
  body('notes').setWrap(false);

  var rule = function (b) { return b.setAllowInvalid(false).build(); };
  body('status').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireValueInList(settings.statuses, true)));
  body('priority').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireValueInList(settings.priorities, true)));
  body('start').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireDate()));
  body('end').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireDate()));
  body('duration').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 9999)));
  body('pct').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 1)));
  body('level').setDataValidation(rule(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 20)));
  applyCalendarValidation_(sheet, col.calendar, settings);

  // Conditional formatting: replace only the rules on columns we manage.
  var managed = [col.status, col.priority, col.end, col.variance, col.float].filter(Boolean);
  var keep = sheet.getConditionalFormatRules().filter(function (r) {
    return !r.getRanges().some(function (rg) {
      return managed.some(function (c) { return c >= rg.getColumn() && c <= rg.getLastColumn(); });
    });
  });
  var rules = [];
  settings.statuses.forEach(function (s) {
    var c = SS.STATUS_COLORS[s];
    if (c) rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(s)
      .setBackground(c.bg).setFontColor(c.fg).setRanges([body('status')]).build());
  });
  settings.priorities.forEach(function (p) {
    var c = SS.PRIORITY_COLORS[p];
    if (c) rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(p)
      .setBackground(c.bg).setFontColor(c.fg).setRanges([body('priority')]).build());
  });
  var E = colLetter_(col.end), S = colLetter_(col.status);
  rules.push(SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND($' + E + '2<>"",$' + E + '2<TODAY(),$' + S + '2<>"' + settings.completeStatus + '")')
    .setFontColor('#dc3c3d').setBold(true).setRanges([body('end')]).build());
  if (col.variance) {
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0)
      .setFontColor('#dc3c3d').setBold(true).setRanges([body('variance')]).build());
    rules.push(SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0)
      .setFontColor('#006c10').setRanges([body('variance')]).build());
  }
  if (col.float) {
    var F = colLetter_(col.float), P = colLetter_(col.pct);
    rules.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($' + F + '2<>"",$' + F + '2<=0,$' + P + '2<1)')
      .setBackground('#fbe0e0').setFontColor('#b42b2c').setBold(true).setRanges([body('float')]).build());
  }
  sheet.setConditionalFormatRules(keep.concat(rules));

  if (!isProjectSheet_(sheet)) sheet.addDeveloperMetadata(SS.METADATA_KEY, 'project');
}

/** Calendar column: dropdown of the calendars in Settings (other values allowed, with a warning). */
function applyCalendarValidation_(sheet, colIndex1, settings) {
  if (!colIndex1) return;
  var rg = sheet.getRange(2, colIndex1, Math.max(sheet.getMaxRows() - 1, 1), 1);
  var names = (settings.calendars || []).map(function (c) { return c.name; });
  if (!names.length) { rg.clearDataValidations(); return; }
  rg.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(names, true).setAllowInvalid(true)
    .setHelpText('Working calendar for this task (SwordSheets Settings › Calendars). Blank = main working days.').build());
}

/** After the settings sheet changes: refresh dropdowns and re-run every project's schedule. */
function refreshAllProjects_() {
  var settings = getSettings_();
  var list = getProjectSheets_();
  list.forEach(function (s) {
    var ctx = readProject_(s);
    if (ctx.col.calendar != null) applyCalendarValidation_(s, ctx.col.calendar + 1, settings);
    recalc_(s, {});
  });
  return list.length;
}

function createProjectSheet_(name, withSample) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.insertSheet(name);
  var headers = SS.COLUMNS.filter(function (c) { return !c.optional; }).map(function (c) { return c.header; });
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (withSample) {
    var tz = ss.getSpreadsheetTimeZone();
    var today = toDay_(new Date(), tz);
    var cal = new SS_SCHED.Calendar(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    // Start the sample two weeks ago so the forecast has something to show.
    var s0 = toSerial_(cal.add(today, -10));
    var me = Session.getActiveUser().getEmail();
    // Sample rows by column key, so adding columns to SS.COLUMNS never shifts them.
    var sample = [
      { id: 1, name: 'Planning', level: 0, notes: 'Parent rows roll up dates and progress' },
      { id: 2, name: 'Kick-off meeting', level: 1, assignee: me, status: 'Complete', priority: 'High', start: s0, duration: 1, pct: 1 },
      { id: 3, name: 'Gather requirements', level: 1, assignee: me, status: 'In Progress', priority: 'High', duration: 4, predecessors: '2', pct: 0.5, notes: 'Running late — see Expected End' },
      { id: 4, name: 'Requirements signed off', level: 1, status: 'Not Started', priority: 'Medium', duration: 0, predecessors: '3', pct: 0, notes: 'Milestone (duration 0)' },
      { id: 5, name: 'Execution', level: 0 },
      { id: 6, name: 'Design', level: 1, status: 'Not Started', priority: 'Medium', duration: 5, predecessors: '4', pct: 0 },
      { id: 7, name: 'Build', level: 1, status: 'Not Started', priority: 'High', duration: 10, predecessors: '6SS+2', pct: 0, notes: 'Starts 2 days after Design starts' },
      { id: 8, name: 'Test', level: 1, status: 'Not Started', priority: 'Medium', duration: 5, predecessors: '7', pct: 0 },
      { id: 9, name: 'Launch', level: 0, status: 'Not Started', priority: 'High', duration: 0, predecessors: '8', pct: 0 }
    ];
    var keys = SS.COLUMNS.filter(function (c) { return !c.optional; }).map(function (c) { return c.key; });
    var rows = sample.map(function (o) {
      return keys.map(function (k) { return o[k] == null ? '' : o[k]; });
    });
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
  formatProjectSheet_(sheet);
  var ctx = recalc_(sheet, {});
  applyStructure_(ctx);
  return sheet;
}

/* ------------------------------------------------------------------ */
/* Locking                                                             */
/* ------------------------------------------------------------------ */

function withLock_(fn) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) throw new Error('SwordSheets is busy updating this sheet. Try again in a moment.');
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ------------------------------------------------------------------ */
/* API for the HTML views (called with google.script.run)              */
/* ------------------------------------------------------------------ */

function payload_(ctx) {
  var tasks = ctx.tasks.map(function (t) {
    return {
      row: t.row, id: t.id, name: t.name, level: t.level,
      parentId: t.parentIndex >= 0 ? ctx.tasks[t.parentIndex].id : '',
      hasChildren: !!t.hasChildren,
      assignee: t.assignee, status: t.status, priority: t.priority,
      start: t.start, end: t.end, duration: t.duration,
      predecessors: t.predecessors,
      calendar: t.calendar || '',
      preds: (t.preds || []).filter(function (p) { return p.inherited == null; })
        .map(function (p) { return { id: ctx.tasks[p.index].id, type: p.type }; }),
      driven: !!t.drivenByPredecessors, cycle: !!t.cycle,
      pct: t.pct, notes: t.notes, extra: t.extra,
      eStart: t.eStart == null ? null : t.eStart, eEnd: t.eEnd == null ? null : t.eEnd,
      variance: t.variance == null ? null : t.variance,
      float: t.float == null ? null : t.float, critical: !!t.critical,
      bStart: t.bStart, bEnd: t.bEnd
    };
  });
  var maxOf = function (k) {
    var m = null;
    ctx.tasks.forEach(function (t) { if (t[k] != null && (m == null || t[k] > m)) m = t[k]; });
    return m;
  };
  var summary = { plannedEnd: maxOf('end'), expectedEnd: maxOf('eEnd'), baselineEnd: maxOf('bEnd') };
  if (summary.expectedEnd != null) {
    var cal = calFor_(ctx.settings, '');
    var ref = summary.baselineEnd != null ? summary.baselineEnd : summary.plannedEnd;
    summary.variance = SS_SCHED.workDiff(cal, ref, summary.expectedEnd);
    summary.varianceVs = summary.baselineEnd != null ? 'baseline' : 'plan';
  }
  return {
    sheetName: ctx.sheet.getName(),
    sheetId: ctx.sheet.getSheetId(),
    projects: listProjects(),
    today: toDay_(new Date(), ctx.tz),
    settings: {
      statuses: ctx.settings.statuses,
      priorities: ctx.settings.priorities,
      completeStatus: ctx.settings.completeStatus,
      workingDays: ctx.settings.workingDays.map(function (d) { return SS_SCHED.DOW_NAMES.indexOf(d.slice(0, 3)); }),
      holidays: ctx.settings.holidays,
      calendars: (ctx.settings.calendars || []).map(function (c) {
        return { name: c.name, days: c.workingDays.map(function (i) { return SS_SCHED.DOW_NAMES[i]; }).join(', '),
          workingDays: c.workingDays, holidays: c.holidays };
      })
    },
    statusColors: SS.STATUS_COLORS,
    priorityColors: SS.PRIORITY_COLORS,
    extraColumns: ctx.extra.map(function (x) { return x.header; }),
    hasColumn: Object.keys(ctx.col).reduce(function (o, k) { o[k] = true; return o; }, {}),
    user: Session.getActiveUser().getEmail(),
    tasks: tasks,
    summary: summary,
    hasBaseline: ctx.col.bEnd != null && ctx.tasks.some(function (t) { return t.bEnd != null; }),
    warnings: ctx.warnings || []
  };
}

function getProjectData(sheetName) {
  return withLock_(function () {
    var ctx = recalc_(resolveSheet_(sheetName), {});
    if (ctx.levelChanged) applyStructure_(ctx);
    return payload_(ctx);
  });
}

/** Convert a value coming from the UI into what we store in the cell. */
function cellValueFor_(key, v) {
  if (v == null || v === '') return '';
  if (key === 'start' || key === 'end') return toSerial_(Number(v));
  if (key === 'duration' || key === 'level') return Math.max(0, Math.round(Number(v)) || 0);
  if (key === 'pct') return Math.max(0, Math.min(1, Number(v) || 0));
  return String(v);
}

function displayFor_(key, v, tz) {
  if (v === '' || v == null) return '';
  if (key === 'start' || key === 'end') return dayToIso_(toDay_(v, tz));
  if (key === 'pct') return Math.round(Number(v) * 100) + '%';
  if (Object.prototype.toString.call(v) === '[object Date]') return dayToIso_(toDay_(v, tz));
  return String(v);
}

function hintFor_(changes) {
  if ('start' in changes && 'end' in changes && !('duration' in changes)) return 'start+end';
  if ('end' in changes && !('duration' in changes)) return 'end';
  if ('duration' in changes) return 'duration';
  if ('start' in changes) return 'start';
  return null;
}

/**
 * Update fields of one task. changes: {status:'Complete', start: <day>, 'x:Custom': 'v', ...}
 */
function updateTask(sheetName, id, changes) {
  return withLock_(function () {
    var sheet = resolveSheet_(sheetName);
    var ctx = readProject_(sheet);
    var t = ctx.tasks.filter(function (x) { return x.id === String(id); })[0];
    if (!t) throw new Error('Task ' + id + ' no longer exists. Refresh the view.');
    var settings = getSettings_();
    var oldRow = ctx.values[t.row - 2];
    var log = [], structural = false;

    if (changes.status === settings.completeStatus && !('pct' in changes) && !t.hasChildren) changes.pct = 1;

    Object.keys(changes).forEach(function (k) {
      if (k === 'id') return;
      var isExtra = k.indexOf('x:') === 0;
      var c = isExtra ? ctx.headers.indexOf(k.slice(2)) : ctx.col[k];
      if (c == null || c < 0) return;
      var nv = isExtra ? (changes[k] == null ? '' : String(changes[k])) : cellValueFor_(k, changes[k]);
      var header = ctx.headers[c];
      var oldDisp = displayFor_(isExtra ? '' : k, oldRow[c], ctx.tz);
      var newDisp = displayFor_(isExtra ? '' : k, nv, ctx.tz);
      if (oldDisp === newDisp) return;
      sheet.getRange(t.row, c + 1).setValue(nv);
      log.push({ sheet: sheet, rowId: t.id, task: t.name, field: header, oldValue: oldDisp, newValue: newDisp });
      if (k === 'level') structural = true;
    });
    logChanges_(log);
    var hints = {};
    var h = hintFor_(changes);
    if (h) hints[t.row] = h;
    var ctx2 = recalc_(sheet, hints);
    if (structural || ctx2.levelChanged) applyStructure_(ctx2);
    return payload_(ctx2);
  });
}

/**
 * Move a parent row (phase) by `days` calendar days, from a drag in the views.
 *  - Parent with its own predecessors: shift their lag, everything inside follows.
 *  - Otherwise: shift every task inside that isn't driven by another task in
 *    the same phase (those follow on their own). Tasks driven from outside the
 *    phase get their lag adjusted by the scheduler.
 */
function shiftTask(sheetName, id, days) {
  return withLock_(function () {
    var sheet = resolveSheet_(sheetName);
    var ctx = readProject_(sheet);
    SS_SCHED.buildHierarchy(ctx.tasks);
    var idx = -1;
    ctx.tasks.forEach(function (x, i) { if (x.id === String(id)) idx = i; });
    if (idx < 0) throw new Error('Task ' + id + ' no longer exists. Refresh the view.');
    var t = ctx.tasks[idx];
    var settings = getSettings_();
    var cal = calFor_(settings, t.hasChildren ? '' : t.calendar);
    days = Math.round(Number(days) || 0);
    if (!days || t.start == null) return payload_(recalc_(sheet, {}));
    var newStart = cal.nextWorking(t.start + days);
    var wd = SS_SCHED.workDiff(cal, cal.nextWorking(t.start), newStart);
    var log = [], hints = {};

    if (!t.hasChildren) {
      if (ctx.col.start == null) throw new Error('This sheet has no Start column.');
      sheet.getRange(t.row, ctx.col.start + 1).setValue(toSerial_(newStart));
      log.push({ sheet: sheet, rowId: t.id, task: t.name, field: ctx.headers[ctx.col.start], oldValue: dayToIso_(t.start), newValue: dayToIso_(newStart) });
      hints[t.row] = 'start';
    } else if (SS_SCHED.parsePredecessors(t.predecessors).list.length && ctx.col.predecessors != null) {
      var links = SS_SCHED.parsePredecessors(t.predecessors).list;
      var text = links.map(function (p) { return SS_SCHED.formatLink(p.id, p.type, p.lag + wd); }).join(', ');
      sheet.getRange(t.row, ctx.col.predecessors + 1).setValue(text);
      log.push({ sheet: sheet, rowId: t.id, task: t.name, field: ctx.headers[ctx.col.predecessors], oldValue: t.predecessors, newValue: text + ' (phase moved)' });
    } else {
      if (ctx.col.start == null) throw new Error('This sheet has no Start column.');
      var inside = {};
      (function walk(k) { ctx.tasks[k].children.forEach(function (c) { inside[ctx.tasks[c].id] = true; walk(c); }); })(idx);
      var upd = {};
      (function walk(k) {
        ctx.tasks[k].children.forEach(function (c) {
          var ch = ctx.tasks[c];
          if (ch.hasChildren) { walk(c); return; }
          if (ch.start == null) return;
          var internal = SS_SCHED.parsePredecessors(ch.predecessors).list.some(function (p) { return inside[p.id]; });
          if (internal) return;
          // Same number of calendar days, snapped to the task's own calendar.
          var ns = calFor_(settings, ch.calendar).nextWorking(ch.start + days);
          upd[ch.row] = toSerial_(ns);
          hints[ch.row] = 'start';
          log.push({ sheet: sheet, rowId: ch.id, task: ch.name, field: ctx.headers[ctx.col.start], oldValue: dayToIso_(ch.start), newValue: dayToIso_(ns) + ' (phase moved)' });
        });
      })(idx);
      if (Object.keys(upd).length) writeColumn_(sheet, ctx.col.start, upd);
    }
    logChanges_(log);
    return payload_(recalc_(sheet, hints));
  });
}

/**
 * Add a task. fields use the same keys as updateTask. opts.parentId puts it
 * as the last child of that task.
 * @return {{data: Object, id: string}}
 */
function addTask(sheetName, fields, opts) {
  return withLock_(function () {
    var sheet = resolveSheet_(sheetName);
    var res = addTaskUnlocked_(sheet, fields, opts, null);
    var ctx2 = recalc_(sheet, res.hints);
    applyStructure_(ctx2);
    return { data: payload_(ctx2), id: res.id };
  });
}

function addTaskUnlocked_(sheet, fields, opts, submittedBy) {
  opts = opts || {};
  var ctx = readProject_(sheet);
  var settings = getSettings_();
  var id = nextId_(ctx);
  var row = new Array(ctx.lastCol);
  for (var i = 0; i < row.length; i++) row[i] = '';
  if (ctx.col.id != null) row[ctx.col.id] = Number(id);
  if (ctx.col.status != null) row[ctx.col.status] = settings.statuses[0] || '';
  var level = 0, targetRow = ctx.lastRow + 1;

  if (opts.parentId) {
    var pi = -1;
    ctx.tasks.forEach(function (t, k) { if (t.id === String(opts.parentId)) pi = k; });
    if (pi >= 0) {
      var p = ctx.tasks[pi];
      level = p.level + 1;
      var lastRow = p.row;
      for (var k = pi + 1; k < ctx.tasks.length && ctx.tasks[k].level > p.level; k++) lastRow = ctx.tasks[k].row;
      sheet.insertRowAfter(lastRow);
      targetRow = lastRow + 1;
    }
  }
  if (opts.afterId) {
    // Insert directly below a row (after its children), at the same level.
    var ai = -1;
    ctx.tasks.forEach(function (t, k) { if (t.id === String(opts.afterId)) ai = k; });
    if (ai >= 0) {
      var a = ctx.tasks[ai];
      level = a.level;
      var endRow = a.row;
      for (var j = ai + 1; j < ctx.tasks.length && ctx.tasks[j].level > a.level; j++) endRow = ctx.tasks[j].row;
      sheet.insertRowAfter(endRow);
      targetRow = endRow + 1;
    }
  }
  if (ctx.col.level != null) row[ctx.col.level] = level;

  Object.keys(fields || {}).forEach(function (k) {
    var isExtra = k.indexOf('x:') === 0;
    var c = isExtra ? ctx.headers.indexOf(k.slice(2)) : ctx.col[k];
    if (c == null || c < 0 || k === 'id' || k === 'level') return;
    row[c] = isExtra ? String(fields[k] == null ? '' : fields[k]) : cellValueFor_(k, fields[k]);
  });
  if (ctx.col.duration != null && row[ctx.col.duration] === '' &&
      (ctx.col.start == null || row[ctx.col.start] !== '') && (ctx.col.end == null || row[ctx.col.end] === '')) {
    row[ctx.col.duration] = 1;
  }
  sheet.getRange(targetRow, 1, 1, row.length).setValues([row]);
  var name = ctx.col.name != null ? row[ctx.col.name] : '';
  logChanges_([{ sheet: sheet, rowId: id, task: name, field: '(row)', oldValue: '',
    newValue: submittedBy ? 'Created via form by ' + submittedBy : 'Created', user: submittedBy }]);
  var hints = {};
  var h = hintFor_(fields || {});
  if (h) hints[targetRow] = h;
  return { id: id, hints: hints, row: targetRow };
}

/**
 * Set the indent level of several rows at once (Grid view indent/outdent).
 * levels: { id: level }.
 */
function setLevels(sheetName, levels) {
  return withLock_(function () {
    var sheet = resolveSheet_(sheetName);
    var ctx = readProject_(sheet);
    if (ctx.col.level == null) throw new Error('This sheet has no Level column.');
    var upd = {}, log = [];
    ctx.tasks.forEach(function (t) {
      if (!(t.id in levels)) return;
      var lv = Math.max(0, Math.min(20, Math.round(Number(levels[t.id]) || 0)));
      if (lv === t.level) return;
      upd[t.row] = lv;
      log.push({ sheet: sheet, rowId: t.id, task: t.name, field: ctx.headers[ctx.col.level], oldValue: String(t.level), newValue: String(lv) });
    });
    if (Object.keys(upd).length) writeColumn_(sheet, ctx.col.level, upd);
    logChanges_(log);
    var ctx2 = recalc_(sheet, {});
    applyStructure_(ctx2);
    return payload_(ctx2);
  });
}

/** Delete a task and all its children; remove references from predecessors. */
function deleteTask(sheetName, id) {
  return withLock_(function () {
    var sheet = resolveSheet_(sheetName);
    var ctx = recalc_(sheet, {});
    var idx = -1;
    ctx.tasks.forEach(function (t, k) { if (t.id === String(id)) idx = k; });
    if (idx < 0) throw new Error('Task ' + id + ' no longer exists.');
    var root = ctx.tasks[idx];
    var remove = [root];
    for (var k = idx + 1; k < ctx.tasks.length && ctx.tasks[k].level > root.level; k++) remove.push(ctx.tasks[k]);
    var gone = {};
    remove.forEach(function (t) { gone[t.id] = true; });

    if (ctx.col.predecessors != null) {
      var upd = {};
      ctx.tasks.forEach(function (t) {
        if (gone[t.id] || !t.predecessors) return;
        var kept = t.predecessors.split(/[,;]/).map(function (s) { return s.trim(); }).filter(function (s) {
          var m = s.match(/^([A-Za-z0-9_-]*?\d+)/);
          return s && !(m && gone[m[1]]);
        }).join(', ');
        if (kept !== t.predecessors) upd[t.row] = kept;
      });
      if (Object.keys(upd).length) writeColumn_(sheet, ctx.col.predecessors, upd);
    }
    remove.map(function (t) { return t.row; }).sort(function (a, b) { return b - a; })
      .forEach(function (r) { sheet.deleteRow(r); });
    logChanges_(remove.map(function (t) {
      return { sheet: sheet, rowId: t.id, task: t.name, field: '(row)', oldValue: t.name, newValue: 'Deleted' };
    }));
    var ctx2 = recalc_(sheet, {});
    applyStructure_(ctx2);
    return payload_(ctx2);
  });
}

/** Indent (+1) or outdent (-1) the rows of the current selection. */
function shiftLevels_(delta) {
  var sheet = SpreadsheetApp.getActiveSheet();
  if (!isProjectSheet_(sheet)) throw new Error('Select rows in a SwordSheets project sheet first.');
  withLock_(function () {
    var ctx = readProject_(sheet);
    if (ctx.col.level == null) throw new Error('This sheet has no Level column.');
    var rows = {};
    var list = sheet.getActiveRangeList() ? sheet.getActiveRangeList().getRanges() : [sheet.getActiveRange()];
    list.forEach(function (rg) {
      for (var r = rg.getRow(); r <= rg.getLastRow(); r++) rows[r] = true;
    });
    var upd = {}, log = [];
    ctx.tasks.forEach(function (t) {
      if (!rows[t.row]) return;
      var nl = Math.max(0, t.level + delta);
      if (nl !== t.level) {
        upd[t.row] = nl;
        log.push({ sheet: sheet, rowId: t.id, task: t.name, field: 'Level', oldValue: String(t.level), newValue: String(nl) });
      }
    });
    if (!Object.keys(upd).length) return;
    writeColumn_(sheet, ctx.col.level, upd);
    logChanges_(log);
    var ctx2 = recalc_(sheet, {});
    applyStructure_(ctx2);
    if (ctx2.warnings.length) SpreadsheetApp.getActive().toast(ctx2.warnings.join('\n'), 'SwordSheets', 8);
  });
}

/* ------------------------------------------------------------------ */
/* Baseline, re-plan, daily refresh                                     */
/* ------------------------------------------------------------------ */

/** Snapshot Start/End into Baseline Start/End (columns are added if missing). */
function setBaseline_(sheet) {
  withLock_(function () {
    var ctx = recalc_(sheet, {});
    var cols = {};
    ['bStart', 'bEnd'].forEach(function (k) {
      var c = ssColumn_(k);
      var i = ctx.headers.indexOf(c.header);
      if (i < 0) {
        i = sheet.getLastColumn();
        sheet.getRange(1, i + 1).setValue(c.header);
        ctx.headers.push(c.header);
      }
      cols[k] = i;
    });
    var bs = {}, be = {};
    ctx.tasks.forEach(function (t) { bs[t.row] = toSerial_(t.start); be[t.row] = toSerial_(t.end); });
    writeColumn_(sheet, cols.bStart, bs);
    writeColumn_(sheet, cols.bEnd, be);
    formatProjectSheet_(sheet);
    logChanges_([{ sheet: sheet, rowId: '', task: '(project)', field: 'Baseline', oldValue: '', newValue: 'Baseline set' }]);
    recalc_(sheet, {});
  });
}

function clearBaseline_(sheet) {
  withLock_(function () {
    var ctx = readProject_(sheet);
    ['bStart', 'bEnd'].forEach(function (k) {
      if (ctx.col[k] != null && ctx.lastRow > 1) sheet.getRange(2, ctx.col[k] + 1, ctx.lastRow - 1, 1).clearContent();
    });
    logChanges_([{ sheet: sheet, rowId: '', task: '(project)', field: 'Baseline', oldValue: '', newValue: 'Baseline cleared' }]);
    recalc_(sheet, {});
  });
}

/**
 * Accept the forecast as the new plan: late tasks that are not driven by
 * predecessors move to their expected dates; dependants follow automatically.
 * @return {number} tasks moved
 */
function replanFromForecast_(sheet) {
  return withLock_(function () {
    var ctx = recalc_(sheet, {});
    var moved = 0, log = [], upd = { start: {}, end: {}, duration: {} };
    ctx.tasks.forEach(function (t) {
      if (t.hasChildren || t.drivenByPredecessors || t.eStart == null) return;
      var cal = calFor_(ctx.settings, t.calendar);
      if (t.eStart === t.start && t.eEnd === t.end) return;
      upd.start[t.row] = toSerial_(t.eStart);
      upd.end[t.row] = toSerial_(t.eEnd);
      upd.duration[t.row] = Number(t.duration) === 0 ? 0 : cal.count(t.eStart, t.eEnd);
      log.push({ sheet: sheet, rowId: t.id, task: t.name, field: 'Start → End',
        oldValue: dayToIso_(t.start) + ' → ' + dayToIso_(t.end), newValue: dayToIso_(t.eStart) + ' → ' + dayToIso_(t.eEnd) + ' (re-planned)' });
      moved++;
    });
    Object.keys(upd).forEach(function (k) {
      if (ctx.col[k] != null && Object.keys(upd[k]).length) writeColumn_(sheet, ctx.col[k], upd[k]);
    });
    logChanges_(log);
    recalc_(sheet, {});
    return moved;
  });
}

/** Time-driven trigger: refresh ETAs every morning even if nobody edits. */
function dailyRefresh() {
  getProjectSheets_().forEach(function (s) {
    try { withLock_(function () { recalc_(s, {}); }); } catch (e) { console.error(e); }
  });
}


/* ------------------------------------------------------------------ */
/* Import a plan (Smartsheet export, Excel, MS Project CSV…)           */
/* ------------------------------------------------------------------ */

/** Header names accepted for each SwordSheets field (compared without case, spaces or symbols). */
var IMPORT_ALIASES_ = {
  name: ['task', 'taskname', 'name', 'title', 'activity'],
  level: ['level', 'outlinelevel', 'indent'],
  wbs: ['wbs', 'outlinenumber', 'wbscode'],
  assignee: ['assignedto', 'assignee', 'owner', 'resource', 'resourcenames', 'responsible'],
  status: ['status', 'state'],
  priority: ['priority'],
  start: ['start', 'startdate', 'begin'],
  end: ['end', 'enddate', 'finish', 'finishdate', 'due', 'duedate'],
  duration: ['duration', 'dur'],
  predecessors: ['predecessors', 'predecessor', 'dependencies', 'dependson'],
  pct: ['complete', 'percentcomplete', 'pctcomplete', 'progress'],
  notes: ['notes', 'comments', 'description'],
  calendar: ['calendar', 'workcalendar', 'resourcecalendar', 'taskcalendar'],
  bStart: ['baselinestart'],
  bEnd: ['baselinefinish', 'baselineend']
};

function importKey_(h) { return String(h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** "10d" → 10, "2w" → 10, "4h" → 1, "0" → 0, "3.5d" → 4. Elapsed ("3ed") is read as working days. */
function parseDuration_(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number') return Math.max(0, Math.round(v));
  var m = String(v).trim().toLowerCase().match(/^(-?\d+(?:[.,]\d+)?)\s*(e)?\s*(d|w|h|m)?/);
  if (!m) return '';
  var n = parseFloat(m[1].replace(',', '.'));
  var unit = m[3] || 'd';
  if (unit === 'w') n *= 5;
  else if (unit === 'h') n /= 8;
  else if (unit === 'm') n /= 480;
  return n === 0 ? 0 : Math.max(1, Math.round(n));
}

/**
 * Copy a plan from `src` into a new project sheet called `name`. The source
 * is not changed. Each task's ID is its source row number (row 2 → 1), so
 * Smartsheet-style predecessors ("3", "5SS +2d") keep working unchanged.
 * Hierarchy comes from a Level column, or from WBS numbers (1.2.3 → level 2).
 * Columns SwordSheets doesn't know are copied as custom columns.
 * @return {{sheet, tasks, mapped, extras, changed: Array}}
 */
function importPlan_(src, name) {
  var ss = SpreadsheetApp.getActive();
  var tz = ss.getSpreadsheetTimeZone();
  var values = src.getDataRange().getValues();
  if (values.length < 2) throw new Error('"' + src.getName() + '" has no rows to import.');
  var headers = values[0].map(function (h) { return String(h).trim(); });

  var map = {}, used = {};
  Object.keys(IMPORT_ALIASES_).forEach(function (k) {
    for (var i = 0; i < headers.length; i++) {
      if (used[i]) continue;
      var hk = importKey_(headers[i]);
      var hit = IMPORT_ALIASES_[k].some(function (a) {
        return (k === 'bStart' || k === 'bEnd') ? hk.indexOf(a) === 0 : hk === a;
      });
      if (hit) { map[k] = i; used[i] = true; break; }
    }
  });
  if (map.name == null) throw new Error('Could not find a task name column (looked for: Task, Task Name, Name).');
  if (map.wbs != null) delete used[map.wbs]; // WBS is also kept as a custom column

  var base = SS.COLUMNS.filter(function (c) { return !c.optional; }).map(function (c) { return c.header; });
  if (map.bStart != null || map.bEnd != null) base = base.concat(['Baseline Start', 'Baseline End']);
  var extras = [];
  headers.forEach(function (h, i) {
    if (used[i] || !h) return;
    extras.push({ index: i, header: base.indexOf(h) >= 0 ? h + ' (imported)' : h });
  });
  var outHeaders = base.concat(extras.map(function (x) { return x.header; }));
  var at = {};
  SS.COLUMNS.forEach(function (c) { var i = outHeaders.indexOf(c.header); if (i >= 0) at[c.key] = i; });

  var dateOut = function (v) { var d = toDay_(v, tz); return d == null ? '' : toSerial_(d); };
  var rows = [], source = {};
  for (var r = 1; r < values.length; r++) {
    var v = values[r];
    var nm = String(v[map.name]).trim();
    if (!nm) continue;
    var out = outHeaders.map(function () { return ''; });
    var id = String(r); // Smartsheet row number
    out[at.id] = id;
    out[at.name] = nm;
    var lvl = 0;
    if (map.level != null) lvl = Math.max(0, parseInt(v[map.level], 10) || 0);
    else if (map.wbs != null && String(v[map.wbs]).trim()) lvl = String(v[map.wbs]).trim().split('.').length - 1;
    out[at.level] = lvl;
    ['assignee', 'status', 'priority', 'notes', 'calendar'].forEach(function (k) {
      if (map[k] != null && at[k] != null) out[at[k]] = String(v[map[k]]).trim();
    });
    if (map.start != null) out[at.start] = dateOut(v[map.start]);
    if (map.end != null) out[at.end] = dateOut(v[map.end]);
    if (map.duration != null) out[at.duration] = parseDuration_(v[map.duration]);
    if (map.predecessors != null) out[at.predecessors] = String(v[map.predecessors]).trim();
    if (map.pct != null) {
      var p = v[map.pct];
      p = p === '' || p == null ? '' : Number(String(p).replace('%', '').replace(',', '.'));
      if (p !== '' && !isNaN(p)) out[at.pct] = p > 1 ? p / 100 : p;
    }
    if (map.bStart != null) out[outHeaders.indexOf('Baseline Start')] = dateOut(v[map.bStart]);
    if (map.bEnd != null) out[outHeaders.indexOf('Baseline End')] = dateOut(v[map.bEnd]);
    extras.forEach(function (x, k) { out[base.length + k] = v[x.index]; });
    rows.push(out);
    source[id] = { start: toDay_(map.start != null ? v[map.start] : '', tz), end: toDay_(map.end != null ? v[map.end] : '', tz) };
  }

  var sheet = ss.insertSheet(name, ss.getSheets().length);
  sheet.getRange(1, 1, 1, outHeaders.length).setValues([outHeaders]);
  if (rows.length) {
    if (sheet.getMaxRows() < rows.length + 50) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length + 50 - sheet.getMaxRows());
    if (at.predecessors != null) sheet.getRange(2, at.predecessors + 1, rows.length, 1).setNumberFormat('@');
    sheet.getRange(2, 1, rows.length, outHeaders.length).setValues(rows);
  }
  formatProjectSheet_(sheet);
  extras.forEach(function (x, k) { sheet.setColumnWidth(base.length + k + 1, 130); });
  ['Baseline Start', 'Baseline End'].forEach(function (h) {
    var i = outHeaders.indexOf(h);
    if (i >= 0 && rows.length) sheet.getRange(2, i + 1, rows.length, 1).setNumberFormat(SS.DATE_FORMAT);
  });
  var ctx = recalc_(sheet, {});
  applyStructure_(ctx);

  // Which dates SwordSheets scheduled differently from the source plan.
  var changed = [];
  ctx.tasks.forEach(function (t) {
    var s0 = source[t.id];
    if (!s0 || s0.start == null) return;
    if (t.start !== s0.start || t.end !== s0.end) {
      changed.push({ id: t.id, name: t.name, from: dayToIso_(s0.start) + ' → ' + dayToIso_(s0.end),
        to: dayToIso_(t.start) + ' → ' + dayToIso_(t.end), parent: !!t.hasChildren, predecessors: t.predecessors });
    }
  });
  logChanges_([{ sheet: sheet, rowId: '', task: '(project)', field: 'Import',
    oldValue: '', newValue: rows.length + ' rows imported from "' + src.getName() + '"' }]);
  var mapped = Object.keys(map).map(function (k) { return headers[map[k]] + ' → ' + k; });
  return { sheet: sheet, tasks: rows.length, mapped: mapped, extras: extras.length, changed: changed, warnings: ctx.warnings };
}
