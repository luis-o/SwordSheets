/**
 * SwordSheets — forms. A form adds a row to a project sheet. Forms can be filled
 * inside the spreadsheet, or shared as a web page once the script is deployed
 * as a web app (Deploy › New deployment › Web app).
 */

var FORM_PREFIX_ = 'ss_form_';
var FORM_SKIP_KEYS_ = { id: true, level: true };

function formFieldCatalog_(sheet) {
  var ctx = readProject_(sheet);
  var settings = getSettings_();
  var fields = [];
  SS.COLUMNS.forEach(function (c) {
    if (FORM_SKIP_KEYS_[c.key] || ctx.col[c.key] == null) return;
    var f = { key: c.key, label: c.header, type: 'text' };
    if (c.key === 'status') { f.type = 'select'; f.options = settings.statuses; }
    if (c.key === 'priority') { f.type = 'select'; f.options = settings.priorities; }
    if (c.key === 'start' || c.key === 'end') f.type = 'date';
    if (c.key === 'duration') f.type = 'number';
    if (c.key === 'pct') f.type = 'percent';
    if (c.key === 'notes') f.type = 'textarea';
    if (c.key === 'assignee') f.type = 'email';
    fields.push(f);
  });
  ctx.extra.forEach(function (x) { fields.push({ key: 'x:' + x.header, label: x.header, type: 'text' }); });
  return fields;
}

function webAppUrl_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

/** Everything the form builder needs. */
function getFormBuilderData() {
  var sheets = getProjectSheets_();
  if (!sheets.length) throw new Error('Create a project sheet first.');
  var catalogs = {};
  sheets.forEach(function (s) { catalogs[s.getSheetId()] = { name: s.getName(), fields: formFieldCatalog_(s) }; });
  return { forms: listForms(), catalogs: catalogs, webAppUrl: webAppUrl_(), activeSheetId: resolveSheet_().getSheetId() };
}

function listForms() {
  var props = PropertiesService.getDocumentProperties().getProperties();
  return Object.keys(props).filter(function (k) { return k.indexOf(FORM_PREFIX_) === 0; })
    .map(function (k) { try { return JSON.parse(props[k]); } catch (e) { return null; } })
    .filter(Boolean)
    .sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
}

function getForm_(id) {
  var raw = PropertiesService.getDocumentProperties().getProperty(FORM_PREFIX_ + id);
  if (!raw) throw new Error('This form does not exist any more.');
  return JSON.parse(raw);
}

function saveForm(form) {
  if (!form || !String(form.title || '').trim()) throw new Error('The form needs a title.');
  if (!sheetById_(form.sheetId)) throw new Error('Pick a project sheet.');
  if (!form.fields || !form.fields.some(function (f) { return f.key === 'name'; })) {
    throw new Error('The form must include the Task field.');
  }
  form.id = form.id || Utilities.getUuid().slice(0, 8);
  form.fields.forEach(function (f) { if (f.key === 'name') f.required = true; });
  PropertiesService.getDocumentProperties().setProperty(FORM_PREFIX_ + form.id, JSON.stringify(form));
  var out = getFormBuilderData();
  out.savedId = form.id;
  return out;
}

function deleteForm(id) {
  PropertiesService.getDocumentProperties().deleteProperty(FORM_PREFIX_ + id);
  return getFormBuilderData();
}

/** Form definition with up-to-date field types and options. */
function getFormForRender(id) {
  var form = getForm_(id);
  var sheet = sheetById_(form.sheetId);
  if (!sheet) throw new Error('The project sheet for this form was deleted.');
  var catalog = {};
  formFieldCatalog_(sheet).forEach(function (f) { catalog[f.key] = f; });
  return {
    id: form.id, title: form.title, description: form.description || '',
    confirmation: form.confirmation || 'Thanks! Your submission was received.',
    fields: form.fields.filter(function (f) { return catalog[f.key]; }).map(function (f) {
      var c = catalog[f.key];
      return { key: f.key, label: f.label || c.label, help: f.help || '', required: !!f.required,
        type: c.type, options: c.options || null, defaultValue: f.defaultValue || '' };
    })
  };
}

function submitForm(id, values) {
  var form = getFormForRender(id);
  var stored = getForm_(id);
  var sheet = sheetById_(stored.sheetId);
  var fields = {};
  form.fields.forEach(function (f) {
    var v = values ? values[f.key] : '';
    if (v == null) v = '';
    v = String(v).trim();
    if (!v && f.defaultValue) v = String(f.defaultValue);
    if (f.required && !v) throw new Error('"' + f.label + '" is required.');
    if (!v) return;
    if (f.type === 'date') {
      var d = toDay_(v, 'UTC');
      if (d == null) throw new Error('"' + f.label + '" is not a valid date.');
      fields[f.key] = d;
    } else if (f.type === 'number') {
      if (isNaN(Number(v))) throw new Error('"' + f.label + '" must be a number.');
      fields[f.key] = Number(v);
    } else if (f.type === 'percent') {
      fields[f.key] = Math.max(0, Math.min(100, Number(v) || 0)) / 100;
    } else if (f.type === 'select' && f.options && f.options.indexOf(v) < 0) {
      throw new Error('"' + f.label + '" has an invalid choice.');
    } else {
      fields[f.key] = v.slice(0, 5000);
    }
  });
  // Hidden defaults (fields not shown on the form but given a fixed value).
  (stored.hiddenDefaults || []).forEach(function (h) {
    if (h.key && h.value !== '' && fields[h.key] == null) fields[h.key] = h.value;
  });
  var who = currentUser_();
  withLock_(function () {
    var res = addTaskUnlocked_(sheet, fields, {}, who === 'unknown' ? 'form' : who);
    var ctx = recalc_(sheet, res.hints);
    applyStructure_(ctx);
  });
  return { ok: true, message: form.confirmation };
}

/* ------------------------------------------------------------------ */
/* Web app entry point                                                 */
/* ------------------------------------------------------------------ */

function doGet(e) {
  var id = e && e.parameter && e.parameter.form;
  if (!id) {
    return HtmlService.createHtmlOutput('<p style="font-family:sans-serif">SwordSheets: no form selected.</p>')
      .setTitle('SwordSheets');
  }
  var t = HtmlService.createTemplateFromFile('Form');
  t.formId = String(id).replace(/[^A-Za-z0-9-]/g, '');
  t.mode = 'web';
  return t.evaluate().setTitle('SwordSheets form')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
