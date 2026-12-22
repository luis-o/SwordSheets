/**
 * SwordSheets — Smartsheet-style project management on Google Sheets.
 * Menu, dialogs and dashboard data.
 */

function onOpen() {
  var ui = SpreadsheetApp.getUi();
  // Rename the settings sheet left over from the old name (SmartSword).
  try {
    var old = SpreadsheetApp.getActive().getSheetByName(SS.OLD_SETTINGS_SHEET);
    if (old && !SpreadsheetApp.getActive().getSheetByName(SS.SETTINGS_SHEET)) old.setName(SS.SETTINGS_SHEET);
  } catch (e) { /* not critical */ }
  ui.createMenu(SS.APP_NAME)
    .addItem('New project sheet', 'menuNewProject')
    .addItem('Make this sheet a project', 'menuConvertSheet')
    .addItem('Import plan from this sheet (Smartsheet, Excel…)', 'menuImport')
    .addSeparator()
    .addItem('Grid (edit with live dependencies)', 'menuGrid')
    .addItem('Roadmap', 'menuRoadmap')
    .addItem('Gantt view', 'menuGantt')
    .addItem('Card view', 'menuKanban')
    .addItem('Calendar view', 'menuCalendar')
    .addItem('Dashboard', 'menuDashboard')
    .addItem('Row details & comments', 'menuSidebar')
    .addSeparator()
    .addItem('Indent rows', 'menuIndent')
    .addItem('Outdent rows', 'menuOutdent')
    .addItem('Recalculate schedule', 'menuRecalc')
    .addSeparator()
    .addSubMenu(ui.createMenu('Baseline & forecast')
      .addItem('Set baseline (snapshot current plan)', 'menuSetBaseline')
      .addItem('Clear baseline', 'menuClearBaseline')
      .addItem('Re-plan late work from ETAs', 'menuReplan'))
    .addSeparator()
    .addSubMenu(ui.createMenu('Forms')
      .addItem('Create & manage forms', 'menuFormBuilder')
      .addItem('Fill in a form', 'menuFillForm'))
    .addSeparator()
    .addItem('Settings', 'menuSettings')
    .addItem('Apply settings to all projects', 'menuApplySettings')
    .addItem('Enable history & auto-scheduling', 'installTriggers')
    .addToUi();
}

function onInstall(e) { onOpen(e); }

/** Used by templates: <?!= include('Styles') ?> */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function showView_(file, title, width, height, extra) {
  var sheet = resolveSheet_();
  var t = HtmlService.createTemplateFromFile(file);
  t.sheetName = sheet.getName();
  Object.keys(extra || {}).forEach(function (k) { t[k] = extra[k]; });
  var out = t.evaluate().setWidth(width || 1400).setHeight(height || 820);
  SpreadsheetApp.getUi().showModelessDialog(out, title + ' — ' + sheet.getName());
}

function guard_(fn) {
  try { fn(); } catch (e) { SpreadsheetApp.getUi().alert(SS.APP_NAME, String(e.message || e), SpreadsheetApp.getUi().ButtonSet.OK); }
}

/* Menu handlers -------------------------------------------------------- */

function menuNewProject() {
  guard_(function () {
    var ui = SpreadsheetApp.getUi();
    var r = ui.prompt('New project sheet', 'Project name:', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    var name = r.getResponseText().trim() || 'Project';
    if (SpreadsheetApp.getActive().getSheetByName(name)) throw new Error('A sheet named "' + name + '" already exists.');
    var sample = ui.alert('New project sheet', 'Add sample tasks so you can see how it works?', ui.ButtonSet.YES_NO);
    var sheet = createProjectSheet_(name, sample === ui.Button.YES);
    sheet.activate();
    installTriggers(); // idempotent: edit trigger + daily ETA refresh
  });
}

function menuConvertSheet() {
  guard_(function () {
    var sheet = SpreadsheetApp.getActiveSheet();
    var n = sheet.getName();
    if (n === SS.SETTINGS_SHEET || n.indexOf('_SS_') === 0) throw new Error('Pick one of your own sheets.');
    var ui = SpreadsheetApp.getUi();
    var ok = ui.alert('Make "' + n + '" a project',
      'Row 1 is treated as headers. Missing SwordSheets columns (' +
      SS.COLUMNS.map(function (c) { return c.header; }).join(', ') +
      ') are added at the end. Existing columns are kept. Continue?', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return;
    withLock_(function () {
      formatProjectSheet_(sheet);
      var ctx = recalc_(sheet, {});
      applyStructure_(ctx);
    });
  });
}

function menuImport() {
  guard_(function () {
    var src = SpreadsheetApp.getActiveSheet();
    var n = src.getName();
    if (n === SS.SETTINGS_SHEET || n.indexOf('_SS_') === 0) throw new Error('Open the sheet that holds the plan you want to import.');
    if (isProjectSheet_(src)) throw new Error('"' + n + '" is already a SwordSheets project.');
    var ui = SpreadsheetApp.getUi();
    var r = ui.prompt('Import plan',
      'Copies "' + n + '" into a new SwordSheets project sheet. The original sheet is not changed.\n\n' +
      'Row 1 must hold the headers. Predecessors are read as row numbers (as in Smartsheet) and the hierarchy ' +
      'comes from a Level or WBS column.\n\nName of the new project sheet:', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    var name = r.getResponseText().trim() || n + ' (SwordSheets)';
    if (SpreadsheetApp.getActive().getSheetByName(name)) throw new Error('A sheet named "' + name + '" already exists.');
    var res = withLock_(function () { return importPlan_(src, name); });
    installTriggers();
    res.sheet.activate();
    var leaves = res.changed.filter(function (c) { return !c.parent; });
    var msg = res.tasks + ' tasks imported. Columns matched: ' + res.mapped.join(', ') + '. ' +
      res.extras + ' other columns copied as custom columns.\n\n';
    msg += leaves.length
      ? leaves.length + ' task(s) got different dates from the source when SwordSheets re-ran the schedule ' +
        'First ones:\n' +
        leaves.slice(0, 8).map(function (c) { return '• ' + c.id + ' ' + c.name.slice(0, 40) + ': ' + c.from + '  ⇒  ' + c.to; }).join('\n')
      : 'All dates match the source plan.';
    if (res.warnings && res.warnings.length) msg += '\n\nWarnings:\n' + res.warnings.slice(0, 6).join('\n');
    ui.alert('Import complete', msg, ui.ButtonSet.OK);
  });
}

function menuGrid()      { guard_(function () { showView_('Grid', 'Grid'); }); }
function menuRoadmap()   { guard_(function () { showView_('Roadmap', 'Roadmap'); }); }
function menuGantt()     { guard_(function () { showView_('Gantt', 'Gantt'); }); }
function menuKanban()    { guard_(function () { showView_('Kanban', 'Cards'); }); }
function menuCalendar()  { guard_(function () { showView_('Calendar', 'Calendar'); }); }
function menuDashboard() { guard_(function () { showView_('Dashboard', 'Dashboard', 1200, 820); }); }

function menuSidebar() {
  guard_(function () {
    var out = HtmlService.createTemplateFromFile('Sidebar').evaluate().setTitle('Row details');
    SpreadsheetApp.getUi().showSidebar(out);
  });
}

function menuIndent()  { guard_(function () { shiftLevels_(1); }); }
function menuOutdent() { guard_(function () { shiftLevels_(-1); }); }

function menuRecalc() {
  guard_(function () {
    var sheet = resolveSheet_();
    var ctx = withLock_(function () {
      formatProjectSheet_(sheet);
      var c = recalc_(sheet, {});
      applyStructure_(c);
      return c;
    });
    SpreadsheetApp.getActive().toast(ctx.warnings.length ? ctx.warnings.join('\n') : 'Schedule is up to date.', SS.APP_NAME, 8);
  });
}

function menuSetBaseline() {
  guard_(function () {
    var sheet = resolveSheet_();
    var ui = SpreadsheetApp.getUi();
    var ok = ui.alert('Set baseline', 'Save the current Start/End of every task in "' + sheet.getName() +
      '" as the baseline? Variance is then measured against it. An existing baseline is overwritten.', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return;
    setBaseline_(sheet);
    SpreadsheetApp.getActive().toast('Baseline saved.', SS.APP_NAME, 4);
  });
}

function menuClearBaseline() {
  guard_(function () {
    var sheet = resolveSheet_();
    var ui = SpreadsheetApp.getUi();
    if (ui.alert('Clear baseline', 'Remove the baseline dates from "' + sheet.getName() + '"?', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    clearBaseline_(sheet);
    SpreadsheetApp.getActive().toast('Baseline cleared.', SS.APP_NAME, 4);
  });
}

function menuReplan() {
  guard_(function () {
    var sheet = resolveSheet_();
    var ui = SpreadsheetApp.getUi();
    var ok = ui.alert('Re-plan late work',
      'Move every late task\'s Start/End to its Expected dates? Dependent tasks follow automatically. ' +
      'Tip: set a baseline first so you can still see the original plan.', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return;
    var n = replanFromForecast_(sheet);
    SpreadsheetApp.getActive().toast(n ? n + ' task(s) re-planned.' : 'Nothing to re-plan — everything is on track.', SS.APP_NAME, 5);
  });
}

function menuSettings() {
  var sh = ensureSettingsSheet_();
  ensureCalendarsTable_(sh);
  sh.activate();
}

function menuApplySettings() {
  guard_(function () {
    var list = getProjectSheets_();
    withLock_(function () {
      list.forEach(function (s) { formatProjectSheet_(s); recalc_(s, {}); });
    });
    SpreadsheetApp.getActive().toast('Updated ' + list.length + ' project sheet(s).', SS.APP_NAME, 5);
  });
}

function menuFormBuilder() {
  guard_(function () {
    var out = HtmlService.createTemplateFromFile('FormBuilder').evaluate().setWidth(980).setHeight(720);
    SpreadsheetApp.getUi().showModalDialog(out, 'SwordSheets forms');
  });
}

function menuFillForm() {
  guard_(function () {
    var forms = listForms();
    if (!forms.length) throw new Error('No forms yet. Use Forms › Create & manage forms.');
    openFormDialog(forms[0].id, forms.length > 1);
  });
}

/** Opens a form inside the spreadsheet. Also called from the form builder. */
function openFormDialog(id, showPicker) {
  var t = HtmlService.createTemplateFromFile('Form');
  t.formId = id;
  t.mode = showPicker ? 'dialog-picker' : 'dialog';
  SpreadsheetApp.getUi().showModalDialog(t.evaluate().setWidth(620).setHeight(720), 'Form');
}

/** Forms list for the in-sheet picker. */
function listFormsBrief() {
  return listForms().map(function (f) { return { id: f.id, title: f.title }; });
}

/* Dashboard ------------------------------------------------------------ */

function getDashboardData(sheetName) {
  var data = getProjectData(sheetName);
  data.activity = recentActivity_(resolveSheet_(data.sheetName), 15);
  return data;
}
