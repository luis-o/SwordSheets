/**
 * SwordSheets — scheduling engine (pure functions, no Apps Script services).
 *
 * Dates are "day numbers": whole days since 1970-01-01 (UTC). This keeps all
 * arithmetic free of time-zone problems. Conversion to/from sheet values lives
 * in Data.gs.
 *
 * Task shape expected by schedule():
 *   { id, level, start, end, duration, predecessors, pct, changed }
 *   - start/end: day number or null
 *   - duration: working days (0 = milestone) or null
 *   - predecessors: string like "3, 5SS+2, 7FF-1"
 *   - changed: optional name of the field the user just edited
 *              ('start' | 'end' | 'duration') – decides which value wins.
 */

/**
 * The engine is a named factory so views can run the very same code in the
 * browser: <script>var SS_SCHED = (<?!= SS_SCHED_FACTORY_.toString() ?>)();</script>
 */
function SS_SCHED_FACTORY_() {
  var DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
  function dow(day) {
    return (((day % 7) + 7) % 7 + 4) % 7;
  }

  /**
   * Working days from text or a list: "Mon, Tue, Wed", "Mon-Fri", "Mon–Sat",
   * "Sun to Thu", "Sun-Sun" / "all" / "every day" (all seven days). Ranges wrap
   * around the week ("Fri-Mon"). A range that starts and ends on the same day
   * covers the whole week. Returns day indexes (0 = Sunday), sorted.
   */
  function parseWorkingDays(v) {
    var parts = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,;]/);
    var set = {};
    var idx = function (x) { return DOW_NAMES.indexOf(String(x).trim().slice(0, 1).toUpperCase() + String(x).trim().slice(1, 3).toLowerCase()); };
    parts.forEach(function (p) {
      if (typeof p === 'number') { if (p >= 0 && p <= 6) set[p] = true; return; }
      var t = String(p).trim();
      if (!t) return;
      if (/^(all|every\s*day|daily|7\s*days?)$/i.test(t)) { for (var k = 0; k < 7; k++) set[k] = true; return; }
      var m = t.match(/^([A-Za-z]{3,})\s*(?:-|–|—|to|until|→)\s*([A-Za-z]{3,})$/i);
      if (m) {
        var a = idx(m[1]), b = idx(m[2]);
        if (a < 0 || b < 0) return;
        if (a === b) { for (var j = 0; j < 7; j++) set[j] = true; return; }
        var d = a;
        do { set[d] = true; d = (d + 1) % 7; } while (d !== (b + 1) % 7);
        return;
      }
      var i = idx(t);
      if (i >= 0) set[i] = true;
    });
    return Object.keys(set).map(Number).sort();
  }

  /**
   * Calendar of working days.
   * @param {string[]} workingDays e.g. ['Mon','Tue','Wed','Thu','Fri']
   * @param {number[]} holidays day numbers
   */
  function Calendar(workingDays, holidays) {
    var set = {};
    parseWorkingDays(workingDays).forEach(function (i) { set[i] = true; });
    if (!Object.keys(set).length) set = { 1: true, 2: true, 3: true, 4: true, 5: true };
    this.work = set;
    this.holidays = {};
    var self = this;
    (holidays || []).forEach(function (h) { if (h != null) self.holidays[h] = true; });
  }
  Calendar.prototype.isWorking = function (day) {
    return !!this.work[dow(day)] && !this.holidays[day];
  };
  /** Same day if working, otherwise the next working day. */
  Calendar.prototype.nextWorking = function (day) {
    var guard = 0;
    while (!this.isWorking(day) && guard++ < 3660) day++;
    return day;
  };
  Calendar.prototype.prevWorking = function (day) {
    var guard = 0;
    while (!this.isWorking(day) && guard++ < 3660) day--;
    return day;
  };
  /** Move n working days from day (n may be negative). day is snapped first. */
  Calendar.prototype.add = function (day, n) {
    var d = n >= 0 ? this.nextWorking(day) : this.prevWorking(day);
    var step = n >= 0 ? 1 : -1, left = Math.abs(n), guard = 0;
    while (left > 0 && guard++ < 36600) {
      d += step;
      if (this.isWorking(d)) left--;
    }
    return d;
  };
  /** Finish day for a task starting on `start` lasting `dur` working days. */
  Calendar.prototype.finish = function (start, dur) {
    var s = this.nextWorking(start);
    return dur <= 0 ? s : this.add(s, dur - 1);
  };
  /** Start day for a task finishing on `end` lasting `dur` working days. */
  Calendar.prototype.startFor = function (end, dur) {
    var e = this.prevWorking(end);
    return dur <= 0 ? e : this.add(e, -(dur - 1));
  };
  /** Inclusive count of working days between two days. */
  Calendar.prototype.count = function (start, end) {
    if (end < start) return 0;
    var n = 0;
    for (var d = start; d <= end; d++) if (this.isWorking(d)) n++;
    return n;
  };

  /**
   * Parse "3, 5SS+2, 7FF-1d" → [{id:'3',type:'FS',lag:0}, ...]
   * Invalid tokens are returned in `errors`.
   */
  function parsePredecessors(text) {
    var out = [], errors = [];
    String(text == null ? '' : text).split(/[,;]/).forEach(function (tok) {
      tok = tok.trim();
      if (!tok) return;
      var m = tok.match(/^([A-Za-z0-9_-]*?\d+)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+)\s*d?)?$/i);
      if (!m) { errors.push(tok); return; }
      out.push({
        id: m[1],
        type: (m[2] || 'FS').toUpperCase(),
        lag: m[4] ? (m[3] === '-' ? -1 : 1) * parseInt(m[4], 10) : 0,
        tok: tok
      });
    });
    return { list: out, errors: errors };
  }

  /** Text form of one link: "6", "6SS", "6+3", "6FF-1". */
  function formatLink(id, type, lag) {
    return String(id) + (type && type !== 'FS' ? type : '') + (lag ? (lag > 0 ? '+' : '') + lag : '');
  }

  /** True when task a is an ancestor of task b (indexes). */
  function isAncestor(tasks, a, b) {
    var p = tasks[b].parentIndex, guard = 0;
    while (p >= 0 && guard++ < 1000) { if (p === a) return true; p = tasks[p].parentIndex; }
    return false;
  }

  /** Indexes of the leaf tasks under task i. */
  function leavesOf(tasks, i) {
    var out = [];
    (function walk(k) {
      tasks[k].children.forEach(function (c) { if (tasks[c].hasChildren) walk(c); else out.push(c); });
    })(i);
    return out;
  }

  /** Fill parentIndex / children / hasChildren from the `level` column. */
  function buildHierarchy(tasks) {
    var stack = []; // indexes of the open ancestors
    tasks.forEach(function (t, i) {
      var lvl = Math.max(0, Math.floor(Number(t.level) || 0));
      // A row can be at most one level deeper than the row above it.
      var maxLvl = stack.length;
      if (lvl > maxLvl) lvl = maxLvl;
      t.level = lvl;
      stack.length = lvl;
      t.parentIndex = lvl > 0 ? stack[lvl - 1] : -1;
      t.children = [];
      t.hasChildren = false;
      if (t.parentIndex >= 0) {
        tasks[t.parentIndex].children.push(i);
        tasks[t.parentIndex].hasChildren = true;
      }
      stack[lvl] = i;
    });
    return tasks;
  }

  /** Make start/end/duration consistent for a single task without predecessors. */
  function normalizeLeaf(t, cal) {
    var hasS = t.start != null, hasE = t.end != null;
    var hasD = t.duration != null && t.duration !== '' && !isNaN(t.duration);
    var dur = hasD ? Math.max(0, Math.round(Number(t.duration))) : null;

    if ((t.changed === 'end' || t.changed === 'start+end') && hasE && hasS) {
      if (t.end < t.start) t.start = t.end;
      t.start = cal.nextWorking(t.start);
      t.end = cal.prevWorking(t.end) < t.start ? t.start : cal.prevWorking(t.end);
      t.duration = cal.count(t.start, t.end);
      return;
    }
    if (t.changed === 'end' && hasE && !hasS) {
      dur = dur == null ? 1 : dur;
      t.end = cal.prevWorking(t.end);
      t.start = cal.startFor(t.end, dur);
      t.duration = dur;
      return;
    }
    if (hasS && hasD) {
      t.start = cal.nextWorking(t.start);
      t.duration = dur;
      t.end = cal.finish(t.start, dur);
    } else if (hasS && hasE) {
      t.start = cal.nextWorking(t.start);
      if (t.end < t.start) t.end = t.start;
      t.duration = cal.count(t.start, t.end);
    } else if (hasE && hasD) {
      t.end = cal.prevWorking(t.end);
      t.duration = dur;
      t.start = cal.startFor(t.end, dur);
    } else if (hasS) {
      t.start = cal.nextWorking(t.start);
      t.duration = 1;
      t.end = t.start;
    } else if (hasE) {
      t.end = cal.prevWorking(t.end);
      t.duration = 1;
      t.start = t.end;
    } else if (hasD) {
      t.duration = dur; // dates unknown; leave blank
    }
  }

  /**
   * Run the full schedule. Mutates and returns tasks, plus a list of warnings.
   */
  function schedule(tasks, opts) {
    opts = opts || {};
    var cal = opts.calendar || new Calendar(opts.workingDays, opts.holidays);
    var warnings = [];
    buildHierarchy(tasks);
    // Each task uses its own calendar (opts.calendars: name → Calendar or
    // {workingDays, holidays}); blank or unknown names use the default.
    var named = {}, unknown = {};
    Object.keys(opts.calendars || {}).forEach(function (k) {
      var c = opts.calendars[k];
      named[String(k).trim().toLowerCase()] = c instanceof Calendar ? c : new Calendar(c.workingDays, c.holidays);
    });
    tasks.forEach(function (t) {
      var nm = String(t.calendar == null ? '' : t.calendar).trim();
      t.cal = cal;
      if (!nm) return;
      if (named[nm.toLowerCase()]) t.cal = named[nm.toLowerCase()];
      else unknown[nm] = (unknown[nm] || []).concat(t.id);
    });
    Object.keys(unknown).forEach(function (nm) {
      warnings.push('Calendar "' + nm + '" is not in SwordSheets Settings (rows ' + unknown[nm].slice(0, 5).join(', ') +
        (unknown[nm].length > 5 ? '…' : '') + ') — using the default working days');
    });

    var byId = {};
    tasks.forEach(function (t, i) { if (t.id !== '' && t.id != null) byId[String(t.id)] = i; });

    // Graph: node i depends on deps[i]
    var deps = tasks.map(function () { return []; });
    tasks.forEach(function (t, i) {
      var parsed = parsePredecessors(t.predecessors);
      parsed.errors.forEach(function (e) { warnings.push('Row ' + t.id + ': cannot read predecessor "' + e + '"'); });
      t.preds = [];
      parsed.list.forEach(function (p) {
        var j = byId[p.id];
        if (j == null) { warnings.push('Row ' + t.id + ': predecessor ' + p.id + ' does not exist'); return; }
        if (j === i) { warnings.push('Row ' + t.id + ': a task cannot depend on itself'); return; }
        if (isAncestor(tasks, j, i)) { warnings.push('Row ' + t.id + ': a task cannot depend on its own parent row ' + p.id); return; }
        if (t.hasChildren && isAncestor(tasks, i, j)) { warnings.push('Row ' + t.id + ': a parent row cannot depend on its own row ' + p.id); return; }
        if (t.hasChildren && (p.type === 'FF' || p.type === 'SF')) {
          warnings.push('Row ' + t.id + ': parent rows support FS and SS predecessors only ("' + p.tok + '" ignored)'); return;
        }
        t.preds.push({ index: j, type: p.type, lag: p.lag, tok: p.tok });
        deps[i].push(j);
      });
      if (t.hasChildren) t.children.forEach(function (c) { deps[i].push(c); });
    });
    // A parent's predecessors apply to every task inside it (as in Smartsheet).
    tasks.forEach(function (t, i) {
      if (!t.hasChildren || !t.preds.length) return;
      leavesOf(tasks, i).forEach(function (d) {
        t.preds.forEach(function (p) {
          tasks[d].preds.push({ index: p.index, type: p.type, lag: p.lag, inherited: i });
          deps[d].push(p.index);
        });
      });
    });

    // Topological order (Kahn). Nodes left over are in a cycle.
    var indeg = tasks.map(function (_, i) { return deps[i].length; });
    var dependents = tasks.map(function () { return []; });
    deps.forEach(function (list, i) { list.forEach(function (j) { dependents[j].push(i); }); });
    var queue = [], order = [];
    indeg.forEach(function (d, i) { if (d === 0) queue.push(i); });
    while (queue.length) {
      var n = queue.shift();
      order.push(n);
      dependents[n].forEach(function (m) { if (--indeg[m] === 0) queue.push(m); });
    }
    var inCycle = {};
    if (order.length < tasks.length) {
      tasks.forEach(function (t, i) {
        if (indeg[i] > 0) { inCycle[i] = true; t.cycle = true; }
      });
      warnings.push('Circular dependency involving rows: ' +
        Object.keys(inCycle).map(function (i) { return tasks[i].id; }).join(', '));
      // Still process the cyclic ones (without their constraints) so values stay sane.
      Object.keys(inCycle).forEach(function (i) { order.push(Number(i)); });
    }

    order.forEach(function (i) {
      var t = tasks[i];
      if (t.hasChildren) {
        rollUp(t, tasks, t.cal);
        return;
      }
      var cal = t.cal;
      if (t.preds.length && !inCycle[i]) {
        // Duration wins; start is driven by predecessors.
        if ((t.changed === 'end' || t.changed === 'start+end') && t.start != null && t.end != null) {
          t.duration = cal.count(cal.nextWorking(t.start), t.end);
        }
        var dur = t.duration != null && t.duration !== '' && !isNaN(t.duration)
          ? Math.max(0, Math.round(Number(t.duration)))
          : (t.start != null && t.end != null ? cal.count(t.start, t.end) : 1);
        var earliest = linkStarts(t, tasks, cal, dur).earliest;
        if (earliest != null && t.start != null && (t.changed === 'start' || t.changed === 'start+end') &&
            cal.nextWorking(t.start) !== earliest) {
          earliest = keepTypedStart(t, i, tasks, cal, dur, cal.nextWorking(t.start), warnings);
        }
        if (earliest != null) {
          t.start = earliest;
          t.duration = dur;
          t.end = cal.finish(t.start, dur);
          t.drivenByPredecessors = true;
          return;
        }
      }
      normalizeLeaf(t, cal);
    });

    if (opts.today != null) {
      forecast(tasks, order, inCycle, opts);
      criticalPath(tasks, order, inCycle);
    }

    return { tasks: tasks, warnings: warnings };
  }

  /** Constraint per link (null when the predecessor has no dates) and the latest one. */
  function linkStarts(t, tasks, cal, dur) {
    var earliest = null;
    var list = t.preds.map(function (p) {
      var pr = tasks[p.index];
      if (pr.start == null || pr.end == null) return null;
      var s = constraintStart(cal, p, pr.start, pr.end, pr.duration, dur);
      if (earliest == null || s > earliest) earliest = s;
      return s;
    });
    return { list: list, earliest: earliest };
  }

  /**
   * The user typed (or dragged) a start date on a task whose start comes from
   * its predecessors. Keep the links and change their lag so the task lands on
   * the typed date: "6" becomes "6+3". Links inherited from a parent row can't
   * be edited here: to start later we add the task's own link with a bigger
   * lag; to start earlier than the parent allows is refused with a warning.
   * @return {number} the new earliest start
   */
  function keepTypedStart(t, i, tasks, cal, dur, S, warnings) {
    var cons = linkStarts(t, tasks, cal, dur);
    var cmax = cons.earliest, added = [], blocked = null, changed = false;
    t.preds.forEach(function (p, k) {
      var c = cons.list[k];
      if (c == null || (c !== cmax && c <= S)) return;
      var delta = workDiff(cal, c, S);
      if (!delta) return;
      if (p.inherited != null) {
        if (delta < 0) { blocked = blocked || p; return; }
        var own = t.preds.filter(function (q) { return q.inherited == null && q.index === p.index && q.type === p.type; })[0];
        if (!own) added.push({ index: p.index, type: p.type, lag: p.lag + delta });
      } else {
        p.lag += delta; p.tok = null; changed = true;
      }
    });
    added.forEach(function (p) { t.preds.push(p); changed = true; });
    if (blocked) {
      var par = tasks[blocked.inherited];
      warnings.push('Row ' + t.id + ': cannot start that early — parent row ' + par.id + ' (' + (par.name || '') +
        ') depends on ' + tasks[blocked.index].id + '. Change the parent\'s predecessors instead.');
    }
    if (changed) {
      var before = t.predecessors;
      t.predecessors = t.preds.filter(function (p) { return p.inherited == null; }).map(function (p) {
        return p.tok || formatLink(tasks[p.index].id, p.type, p.lag);
      }).join(', ');
      t.predecessorsChanged = true;
      warnings.push('Row ' + t.id + ': kept your start date by changing predecessors from "' + (before || '') + '" to "' + t.predecessors + '"');
    }
    return linkStarts(t, tasks, cal, dur).earliest;
  }

  /** Earliest start a predecessor link allows (dates may be planned or expected). */
  function constraintStart(cal, p, prStart, prEnd, prDur, dur) {
    var s;
    // Smartsheet rule: a milestone (duration 0) after a task falls on the day the task finishes;
    // anything else starts on the successor's first working day after it. Lag uses the successor's calendar.
    if (p.type === 'FS') s = cal.add(cal.nextWorking(Number(dur) === 0 ? prEnd : prEnd + 1), p.lag);
    else if (p.type === 'SS') s = cal.add(prStart, p.lag);
    else if (p.type === 'FF') s = cal.startFor(cal.add(prEnd, p.lag), dur);
    else /* SF */ s = cal.startFor(cal.add(prStart, p.lag - 1), dur);
    return s;
  }

  /** Signed working-day difference: positive when b is later than a. */
  function workDiff(cal, a, b) {
    if (a == null || b == null || a === b) return 0;
    return b > a ? cal.count(a + 1, b) : -cal.count(b + 1, a);
  }

  /**
   * ETA pass: expected start/end from today's date and % complete, pushed
   * through the dependency graph.
   *  - complete            → expected = plan
   *  - in progress (pct>0) → remaining work from today, never earlier than plan end
   *  - not started         → not before today, not before predecessors' expected dates
   */
  function forecast(tasks, order, inCycle, opts) {
    order.forEach(function (i) {
      var t = tasks[i], cal = t.cal;
      var tw = cal.nextWorking(opts.today);
      if (t.hasChildren) {
        var s = null, e = null;
        t.children.forEach(function (c) {
          var ch = tasks[c];
          if (ch.eStart != null && (s == null || ch.eStart < s)) s = ch.eStart;
          if (ch.eEnd != null && (e == null || ch.eEnd > e)) e = ch.eEnd;
        });
        t.eStart = s; t.eEnd = e;
      } else if (t.start == null || t.end == null) {
        t.eStart = t.start; t.eEnd = t.end;
      } else {
        var dur = Math.max(0, Math.round(Number(t.duration) || 0));
        var pct = Number(t.pct) || 0;
        var done = pct >= 1 || (opts.completeStatus && t.status === opts.completeStatus);
        if (done) {
          t.eStart = t.start; t.eEnd = t.end;
        } else if (pct > 0) {
          var remaining = Math.ceil(dur * (1 - pct) - 1e-9);
          var byProgress = remaining > 0 ? cal.add(tw, remaining - 1) : tw;
          t.eStart = t.start;
          t.eEnd = Math.max(t.end, byProgress);
        } else {
          var st = t.start;
          if (!inCycle[i]) {
            t.preds.forEach(function (p) {
              var pr = tasks[p.index];
              if (pr.eStart == null || pr.eEnd == null) return;
              var c = constraintStart(cal, p, pr.eStart, pr.eEnd, pr.duration, dur);
              if (c > st) st = c;
            });
          }
          if (st < tw) st = tw;
          t.eStart = cal.nextWorking(st);
          t.eEnd = cal.finish(t.eStart, dur);
        }
      }
      var base = t.bEnd != null ? t.bEnd : t.end;
      t.variance = t.eEnd != null && base != null ? workDiff(cal, base, t.eEnd) : null;
    });
  }

  /**
   * Backward pass over expected dates: latest finish without moving the
   * project's expected finish. float = working days of slack; 0 → critical.
   */
  function criticalPath(tasks, order, inCycle) {
    var projectEnd = null;
    tasks.forEach(function (t) { if (t.eEnd != null && (projectEnd == null || t.eEnd > projectEnd)) projectEnd = t.eEnd; });
    if (projectEnd == null) return;
    var LF = tasks.map(function () { return projectEnd; });
    for (var k = order.length - 1; k >= 0; k--) {
      var i = order[k], t = tasks[i], cal = t.cal;
      if (t.parentIndex >= 0 && LF[t.parentIndex] < LF[i]) LF[i] = LF[t.parentIndex];
      if (t.eEnd == null) { t.float = null; continue; }
      t.float = workDiff(cal, t.eEnd, LF[i]);
      if (t.hasChildren || inCycle[i]) continue;
      var dur = Math.max(0, Math.round(Number(t.duration) || 0));
      var LS = cal.startFor(LF[i], dur);
      t.preds.forEach(function (p) {
        var pr = tasks[p.index], pc = pr.cal;
        var pdur = Math.max(0, Math.round(Number(pr.duration) || 0));
        var bound;
        // Mirror of constraintStart: lag in the successor's calendar, snapping in the predecessor's.
        if (p.type === 'FS') {
          var x = cal.add(LS, -p.lag);
          bound = dur === 0 ? pc.prevWorking(x) : pc.prevWorking(x - 1);
        } else if (p.type === 'SS') bound = pc.finish(cal.add(LS, -p.lag), pdur);
        else if (p.type === 'FF') bound = pc.prevWorking(cal.add(LF[i], -p.lag));
        else bound = pc.finish(cal.add(LF[i], -(p.lag - 1)), pdur);
        if (bound < LF[p.index]) LF[p.index] = bound;
      });
    }
    // A parent's float is the tightest float among its children.
    for (var q = tasks.length - 1; q >= 0; q--) {
      var pt = tasks[q];
      if (!pt.hasChildren) continue;
      var mf = null;
      pt.children.forEach(function (c) {
        var ch = tasks[c];
        if ((Number(ch.pct) || 0) >= 1 || ch.float == null) return;
        if (mf == null || ch.float < mf) mf = ch.float;
      });
      pt.float = mf;
    }
    tasks.forEach(function (t) {
      var pct = Number(t.pct) || 0;
      t.critical = t.float != null && t.float <= 0 && pct < 1;
    });
    // A parent is critical when any child is.
    for (var j = tasks.length - 1; j >= 0; j--) {
      if (tasks[j].critical && tasks[j].parentIndex >= 0) tasks[tasks[j].parentIndex].critical = true;
    }
  }

  function rollUp(t, tasks, cal) {
    var s = null, e = null, w = 0, done = 0;
    t.children.forEach(function (c) {
      var ch = tasks[c];
      if (ch.start != null && (s == null || ch.start < s)) s = ch.start;
      if (ch.end != null && (e == null || ch.end > e)) e = ch.end;
      var weight = Math.max(1, Number(ch.duration) || 0);
      w += weight;
      done += weight * (Number(ch.pct) || 0);
    });
    t.start = s;
    t.end = e;
    t.duration = s != null && e != null ? cal.count(s, e) : null;
    t.pct = w ? Math.round((done / w) * 1000) / 1000 : 0;
  }

  return {
    Calendar: Calendar,
    dow: dow,
    parsePredecessors: parsePredecessors,
    parseWorkingDays: parseWorkingDays,
    formatLink: formatLink,
    buildHierarchy: buildHierarchy,
    schedule: schedule,
    workDiff: workDiff,
    DOW_NAMES: DOW_NAMES
  };
}
var SS_SCHED = SS_SCHED_FACTORY_();
