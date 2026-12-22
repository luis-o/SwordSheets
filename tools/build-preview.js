#!/usr/bin/env node
/**
 * Builds a stand-alone copy of a SwordSheets view (default: Grid) that runs in a
 * normal browser, without Google Sheets. google.script.run is replaced by a
 * mock "server" that keeps the project in memory and re-schedules it with the
 * real engine from src/Schedule.gs (with a 700 ms delay, like Apps Script).
 *
 *   node tools/build-preview.js [View] [data.tsv]
 *   python3 -m http.server 8765 --bind 127.0.0.1 -d tools/preview
 *   open http://127.0.0.1:8765/grid.html
 *
 * data.tsv: a project with a header row (ID, Task, Level, Start, End, Duration,
 * Predecessors, % Complete, Status, Calendar…). Default: tools/fixtures/demo.tsv.
 * The mock implements getProjectData, updateTask, setLevels, addTask and
 * deleteTask — what the Grid uses. Nothing is sent anywhere.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const view = process.argv[2] || 'Grid';
const dataFile = process.argv[3] || path.join(__dirname, 'fixtures', 'demo.tsv');
const rd = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

// Load the engine exactly as Apps Script does.
const engine = new Function(rd('Schedule.gs') + '\nreturn SS_SCHED_FACTORY_;')();
const SS = new Function(rd('Config.gs') + '\nreturn SS;')();
const S = engine();

const toDay = (s) => {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null;
};
const lines = fs.readFileSync(dataFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
const H = lines[0];
const col = (n) => H.indexOf(n);
const get = (r, n) => (col(n) >= 0 ? r[col(n)] || '' : '');
const CORE = ['ID', 'Task', 'Level', 'Assignee', 'Status', 'Priority', 'Start', 'End', 'Duration', 'Predecessors',
  '% Complete', 'Notes', 'Expected Start', 'Expected End', 'Variance', 'Float', 'Baseline Start', 'Baseline End', 'Calendar'];
const extraColumns = H.filter((h) => h && CORE.indexOf(h) < 0);

const tasks = lines.slice(1).map((r) => ({
  id: get(r, 'ID'), name: get(r, 'Task'), level: +get(r, 'Level') || 0,
  assignee: get(r, 'Assignee'), status: get(r, 'Status'), priority: get(r, 'Priority'),
  start: toDay(get(r, 'Start')), end: toDay(get(r, 'End')),
  duration: get(r, 'Duration') === '' ? null : parseInt(get(r, 'Duration'), 10),
  predecessors: get(r, 'Predecessors'), pct: (parseFloat(get(r, '% Complete')) || 0) / 100,
  notes: get(r, 'Notes'), calendar: get(r, 'Calendar'),
  bStart: toDay(get(r, 'Baseline Start')), bEnd: toDay(get(r, 'Baseline End')),
  extra: Object.fromEntries(extraColumns.map((h) => [h, get(r, h)]))
}));

const cal = (name, days) => ({ name, days: days.map((d) => S.DOW_NAMES[d]).join(', '), workingDays: days, holidays: [] });
const settings = {
  statuses: ['Not Started', 'In Progress', 'Blocked', 'On Hold', 'Complete'],
  priorities: ['High', 'Medium', 'Low'],
  completeStatus: 'Complete',
  workingDays: [1, 2, 3, 4, 5],
  holidays: [],
  calendars: [cal('Standard', [1, 2, 3, 4, 5]), cal('Six-day', [1, 2, 3, 4, 5, 6]), cal('Every day', [0, 1, 2, 3, 4, 5, 6])]
};
const hasColumn = {};
['id', 'name', 'level', 'assignee', 'status', 'priority', 'start', 'end', 'duration', 'predecessors', 'calendar', 'pct',
  'notes', 'eStart', 'eEnd', 'variance', 'float', 'bStart', 'bEnd'].forEach((k) => { hasColumn[k] = true; });
const now = new Date();
const seed = {
  tasks, settings, hasColumn, extraColumns,
  today: Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5),
  sheetName: 'Preview project', projects: ['Preview project'],
  statusColors: SS.STATUS_COLORS, priorityColors: SS.PRIORITY_COLORS, user: 'you@example.com'
};

const mock = `<script>
/* ---- Preview only: in-memory stand-in for the Apps Script server ---- */
var SS_SCHED_MOCK = (${engine.toString()})();
var SEED = ${JSON.stringify(seed)};
(function () {
  var srv = JSON.parse(JSON.stringify(SEED.tasks));
  window.__calls = [];
  function calMap() { var m = {}; SEED.settings.calendars.forEach(function (c) { m[c.name] = c; }); return m; }
  function recalc(hints) {
    srv.forEach(function (t) { delete t.changed; if (hints && hints[t.id]) t.changed = hints[t.id]; });
    var res = SS_SCHED_MOCK.schedule(srv, { workingDays: SEED.settings.workingDays, holidays: SEED.settings.holidays,
      calendars: calMap(), today: SEED.today, completeStatus: SEED.settings.completeStatus });
    return Object.assign({}, SEED, { warnings: res.warnings || [], tasks: srv.map(function (t) {
      return { id: t.id, name: t.name, level: t.level, parentId: t.parentIndex >= 0 ? srv[t.parentIndex].id : '',
        hasChildren: !!t.hasChildren, assignee: t.assignee, status: t.status, priority: t.priority,
        start: t.start, end: t.end, duration: t.duration, predecessors: t.predecessors, calendar: t.calendar || '',
        preds: (t.preds || []).filter(function (p) { return p.inherited == null; }).map(function (p) { return { id: srv[p.index].id, type: p.type }; }),
        driven: !!t.drivenByPredecessors, cycle: !!t.cycle, pct: t.pct, notes: t.notes, extra: t.extra,
        eStart: t.eStart, eEnd: t.eEnd, variance: t.variance, float: t.float, critical: !!t.critical, bStart: t.bStart, bEnd: t.bEnd };
    }) });
  }
  function hintFor(ch) {
    if ('start' in ch && 'end' in ch && !('duration' in ch)) return 'start+end';
    if ('end' in ch && !('duration' in ch)) return 'end';
    if ('duration' in ch) return 'duration';
    if ('start' in ch) return 'start';
    return null;
  }
  function find(id) { return srv.findIndex(function (t) { return t.id === String(id); }); }
  var api = {
    getProjectData: function () { return recalc({}); },
    updateTask: function (s, id, ch) {
      var t = srv[find(id)];
      if (!t) throw new Error('Task ' + id + ' no longer exists.');
      if (ch.status === SEED.settings.completeStatus && !('pct' in ch) && !t.hasChildren) ch.pct = 1;
      Object.keys(ch).forEach(function (k) { if (k.indexOf('x:') === 0) t.extra[k.slice(2)] = ch[k]; else t[k] = ch[k]; });
      var h = {}, hh = hintFor(ch); if (hh) h[t.id] = hh;
      return recalc(h);
    },
    setLevels: function (s, lv) { srv.forEach(function (t) { if (t.id in lv) t.level = lv[t.id]; }); return recalc({}); },
    addTask: function (s, f, o) {
      var id = String(Math.max.apply(null, srv.map(function (t) { return +t.id || 0; })) + 1);
      var ai = find(o && o.afterId), lvl = ai >= 0 ? srv[ai].level : 0, at = srv.length;
      if (ai >= 0) { at = ai + 1; while (at < srv.length && srv[at].level > lvl) at++; }
      srv.splice(at, 0, { id: id, name: f.name, level: lvl, start: f.start, end: null, duration: f.duration,
        predecessors: '', pct: 0, status: SEED.settings.statuses[0], calendar: '', extra: {} });
      var h = {}; h[id] = 'start';
      return { data: recalc(h), id: id };
    },
    deleteTask: function (s, id) {
      var i = find(id), n = 1;
      while (i + n < srv.length && srv[i + n].level > srv[i].level) n++;
      var gone = srv.splice(i, n).map(function (t) { return t.id; });
      srv.forEach(function (t) {
        t.predecessors = String(t.predecessors || '').split(',').map(function (x) { return x.trim(); })
          .filter(function (x) { var m = x.match(/^(\\d+)/); return x && !(m && gone.indexOf(m[1]) >= 0); }).join(', ');
      });
      return recalc({});
    }
  };
  function runner(ok, fail) {
    var r = { withSuccessHandler: function (f) { return runner(f, fail); }, withFailureHandler: function (f) { return runner(ok, f); } };
    Object.keys(api).forEach(function (n) {
      r[n] = function () {
        var a = [].slice.call(arguments);
        window.__calls.push(n + ' ' + JSON.stringify(a.slice(1)));
        setTimeout(function () {
          try { var v = api[n].apply(null, a); if (ok) ok(JSON.parse(JSON.stringify(v))); } catch (e) { if (fail) fail(e); }
        }, 700);
      };
    });
    return r;
  }
  window.google = { script: { run: runner(null, null), host: {} } };
})();
</script>`;

let html = rd(view + '.html')
  .replace("<?!= include('Styles') ?>", rd('Styles.html'))
  .replace("<?!= include('Client') ?>", mock + rd('Client.html'))
  .replace('<?= sheetName ?>', 'Preview project')
  .replace('<?!= SS_SCHED_FACTORY_.toString() ?>', engine.toString());
const left = html.match(/<\?[\s\S]{0,60}/);
if (left) throw new Error('Template tag not handled by the preview: ' + left[0]);

const outDir = path.join(__dirname, 'preview');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, view.toLowerCase() + '.html');
fs.writeFileSync(out, html);
console.log('Wrote ' + path.relative(ROOT, out) + ' (' + tasks.length + ' tasks from ' + path.relative(ROOT, dataFile) + ')');
