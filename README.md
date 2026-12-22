# SwordSheets

Smartsheet-style project management built on Google Sheets + Apps Script.

**The files in `src/` are the source of truth.** Apps Script only holds a pasted copy of them (there's no clasp sync). Edit locally, run the tests, then paste the changed files into the Apps Script editor. See [Development](#development).

| Feature | Where |
|---|---|
| Project grid with ID, hierarchy (Level), Assignee, Status, Priority, Start/End/Duration, Predecessors, % Complete, Notes, plus any custom columns you add | Project sheets |
| Auto-scheduling: working-day calendar and holidays, dependencies `FS/SS/FF/SF` with lag (`3`, `5SS+2`, `7FF-1`), parent roll-ups (dates and duration-weighted %), loop detection | On every edit |
| Indent/outdent with collapsible row groups, bold parent rows, overdue highlighting, status/priority colours | Menu and sheet formatting |
| **Grid**: a spreadsheet-style editor. Type in any cell and every dependent task, parent roll-up and forecast updates instantly, with the moved cells flashing their shift (`+3d`). The selected row's predecessors and successors are highlighted. Has a formula bar, dropdowns for Status, Priority and Calendar, undo, indent/outdent, and insert/delete row | SwordSheets › Grid |
| **Roadmap**: one swimlane per phase, ETA bars with plan/baseline outlines, slip badges, dependency arrows, critical path, and the project's expected finish compared with plan or baseline | SwordSheets › Roadmap |
| **ETA forecasting**: Expected Start/End from today's date and % complete, carried through every dependency; Variance and Float (slack) columns; refreshed every morning | Automatic |
| **Baselines**: save the plan, measure slip against it, and re-plan late work from the ETAs | SwordSheets › Baseline & forecast |
| **Gantt**: zoom by days, weeks or months, critical-path highlighting, a hatched tail on late bars showing the ETA, dependency arrows, today line, drag a bar to move it or drag its right edge to resize, collapse/expand, add subtasks | SwordSheets › Gantt view |
| **Cards** (Kanban): group by Status, Priority or Assignee, drag between lanes, quick add, filters | SwordSheets › Card view |
| **Calendar**: month view with bars that span days, drag to reschedule, click a day to add a task | SwordSheets › Calendar view |
| **Dashboard**: KPIs, timeline progress compared with time elapsed, status/assignee/priority breakdowns, overdue and due-soon lists, activity feed | SwordSheets › Dashboard |
| **Row details**: a sidebar that follows your selection, with comments and a per-row change history | SwordSheets › Row details & comments |
| **Cell history**: who changed what and when (`_SS_History`, a hidden sheet) | Installable onEdit trigger |
| **Forms**: a builder (fields, labels, required fields, defaults, hidden values) that fills in rows from inside the sheet or through a shareable web-app link | SwordSheets › Forms |

## Install (copy and paste)

1. Open the spreadsheet, then go to **Extensions › Apps Script**.
2. In the editor, open **Project Settings** (the gear icon) and tick **Show "appsscript.json" manifest file in editor**.
3. Create these files and paste in the contents from `src/`. Use **+ › Script** for `.gs` files and **+ › HTML** for `.html` files, and type the name without its extension:

   | Script files (.gs) | HTML files (.html) |
   |---|---|
   | `Code` (replace the default `Code.gs` contents) | `Styles` |
   | `Config` | `Client` |
   | `Schedule` | `Gantt` |
   | `Data` | `Kanban` |
   | `History` | `Calendar` |
   | `Forms` | `Dashboard` |
   | | `Roadmap` |
   | | `Grid` |
   | | `Sidebar` |
   | | `FormBuilder` |
   | | `Form` |

   Also replace the contents of `appsscript.json` with `src/appsscript.json`. Change `timeZone` there if you need to (dates follow the spreadsheet's own time zone).
4. Click **Save**, then reload the spreadsheet. A **SwordSheets** menu appears.
5. Run **SwordSheets › New project sheet**, accept the authorization prompt and choose **Yes** to sample tasks. This also turns on history and auto-scheduling (the installable edit trigger).

To share forms by link: in Apps Script use **Deploy › New deployment › Web app**, execute as *Me*, and choose who has access. After that the form builder shows a link for each form.

## How scheduling works (Smartsheet rules)

- Durations are in **working days**. Set working days and holidays in the **SwordSheets Settings** sheet. A duration of `0` makes a milestone.
- If you edit Start, End is recalculated from Duration. If you edit End, Duration is recalculated. If you edit Duration, End is recalculated.
- A task with predecessors gets its Start from them. Add lag to shift it, for example `4FS+2`.
- **Typing or dragging a Start date on a task driven by predecessors keeps the link and changes its lag** so the task lands on that date (`6` becomes `6+3`; dragging back restores `6`). Smartsheet deletes the link instead. The change is shown in the views and written to the history log.
- Parent rows (rows with children, set with Level or Indent) roll up their children's earliest start, latest end, and % complete weighted by duration.
- A milestone (duration 0) after a task falls on the day that task finishes; a task after a milestone starts the next working day (Smartsheet behaviour).
- **Predecessors on a parent row (FS or SS) apply to every task inside it**, as in Smartsheet: tasks without their own predecessors start when the phase is allowed to start. A task can't be moved earlier than its phase's dependency allows; to start later it gets its own link with extra lag. A task can't depend on its own parent, and a parent can't depend on a task inside it.
- In the **Roadmap** you can drag bars: move a task, drag its right edge to change the end date, or drag a whole phase (a parent item). Moving a phase shifts its predecessor lag if it has one; otherwise it shifts the tasks inside it, and tasks chained to them follow.
- Setting Status to the "Complete status" sets % Complete to 100%.

## Window size

Views open as dialogs. Drag the grip in the bottom-right corner to resize, or make the view fill the Sheets window with the **⤢** button at the right of the toolbar, **⌘⇧↵** (Ctrl+Shift+Enter on Windows) or a double-click on the toolbar's title. Do it again to restore the previous size; the size is remembered. Google Sheets doesn't let a dialog go fully full screen; for the most space, put Chrome in full screen first (⌃⌘F on Mac, F11 on Windows).

## Grid view: editing with live dependencies

SwordSheets › **Grid (edit with live dependencies)** opens the project as a table that works like Sheets:

- **Select** a cell by clicking it, or move with the arrows, Tab, Enter, Page Up/Down and Home/End.
- **Edit** by typing, or with Enter, F2 or a double-click. Enter saves and moves down, Tab saves and moves right, Esc cancels. Delete clears a cell, ⌘C / ⌘V copy and paste a single cell, and ⌘Z undoes.
- **Indent and outdent** with ⌘] / ⌘[ or ⌥⇧→ / ⌥⇧←. ⌘↵ inserts a row below the selected one.
- **Dates** accept `2027-01-15`, `15/01/2027`, `15/1`, `15 Jan`, `today`, or `+3` / `-2` (days from the current value). While you type, a hint shows the weekday and warns if the day isn't a working day in the task's calendar.
- **Durations** accept `5`, `5d`, `2w` (a week is the task's own working week, so `2w` is 12 days on Mon–Sat) or `4h`. **% Complete** accepts `40`, `40%` or `0.4`.
- **The rest of the schedule updates as you type.** The same scheduler runs in the browser, so when you press Enter every dependent date, parent roll-up, Expected End, Variance and Float updates at once. Cells that moved flash yellow with their shift, and the info bar lists the dependent tasks that moved and any change to the project end. The change is then saved to the sheet in the background. The server's result is final: any cell where it differs from the browser's preview flashes purple.
- **Dependencies of the selected row** are tinted: blue rows (◀) are what it depends on, orange rows (▶) are what it drives. The status bar shows the same thing, plus the row's calendar, float and ETA.
- **Locked cells:** parent dates, durations and % Complete roll up from their children, and the calculated columns are grey. A start date with ⛓ is set by predecessors; typing a new date keeps the link and adjusts the lag.
- The view reloads from the sheet when you come back to its window, so edits made directly in the sheet show up.

## Working calendars (one per supplier)

Different teams or suppliers can work different days. Set this up in **SwordSheets Settings › Calendars** (columns F–I):

| Calendar | Working days | Holidays (comma separated) | Also use main holidays |
|---|---|---|---|
| SW | Mon-Fri | | ☑ |
| A1 | Mon-Sat | 2027-04-25 | ☑ |
| KF | Sun-Sun | | ☐ |

- Working days accept ranges (`Mon-Fri`, `Mon–Sat`, `Sun-Thu`, `Fri-Mon`), lists (`Mon, Wed, Fri`) or `all`. A range that starts and ends on the same day (`Sun-Sun`) means every day.
- Pick a calendar in each task's **Calendar** column (a dropdown) or in the task editor. Blank uses the main *Working days* and *Holidays*. A name that isn't in the table gives a warning and uses the default.
- Each task's duration, start/end snapping, ETA and float are counted in its own calendar. A link's lag is counted in the successor's calendar. A successor never starts on one of its own non-working days, e.g. a Mon–Fri task after a Mon–Sat task that finishes on Saturday starts on Monday.
- Parent rows span their children; their duration is shown in the default calendar.
- Editing the Settings sheet re-runs every project's schedule automatically.

## Importing an existing plan (Smartsheet, Excel, MS Project)

Open the sheet that holds the plan (row 1 = headers) and choose **SwordSheets › Import plan from this sheet**. A new project sheet is created; the source sheet is not changed.

- Columns are matched by name: Task/Task Name, Start/Start Date, End/End Date/Finish, Duration (`10d`, `2w`, `4h`), Predecessors, % Complete, Status, Assigned To/Owner, Priority, Notes, Baseline Start…/Baseline Finish… Everything else is copied as custom columns.
- Each task's ID is its source row number (sheet row 2 → ID 1), so Smartsheet predecessors such as `17FS -1d` keep working unchanged.
- The hierarchy comes from a Level column, or from WBS numbers (`1.2.3` → level 2).
- After the import, SwordSheets re-runs the schedule and lists the tasks whose dates came out different from the source.

## Forecasting (ETAs), baselines and the critical path

The **plan** is Start/End as scheduled above. The **forecast** is recalculated on every edit and every morning, and is written to grey columns:

- **Expected Start / Expected End**
  - Completed task: same as the plan.
  - In-progress task (% > 0): the remaining work, `duration × (1 − %)`, counted from today. Never earlier than the planned end.
  - Not-started task: no earlier than today and no earlier than its predecessors' *expected* dates. A slip early in the chain therefore moves the ETA of everything after it.
- **Variance**: working days between Expected End and Baseline End (or the planned End if there is no baseline). `+3d` means 3 days late.
- **Float**: working days a task can slip before the project's expected finish moves. `0d` means critical. The Roadmap and Gantt outline critical work in red.
- **Baseline & forecast › Set baseline** saves the current plan into *Baseline Start/End*.
- **Re-plan late work from ETAs** accepts the forecast as the new plan. Tasks driven by predecessors follow automatically.

## Notes and limits

- Columns are matched by header text. Rename them in `Config.gs` (`SS.COLUMNS`), not only in the sheet.
- Apps Script only gives editors' emails in history when they are in the same Google Workspace domain. Otherwise the user shows as `unknown`.
- History records the old value for single-cell edits only. Pastes and other bulk edits log `(bulk edit)`.
- Row groups are rebuilt when the structure changes, so groups you collapsed in the grid expand again. The Gantt remembers its own collapsed rows.
- The UI is checked by hand, in the local preview and then in a real spreadsheet. There are no automated UI tests.

## Development

### Project layout

```
SwordSheets/
├── README.md
├── src/                    ← everything that goes into Apps Script (source of truth)
│   ├── appsscript.json       manifest (time zone, V8 runtime)
│   ├── Code.gs               menu, dialogs, menu handlers
│   ├── Config.gs             SS.* constants: columns, colours, defaults
│   ├── Schedule.gs           scheduling engine: pure JS, no Apps Script services; also runs in the browser
│   ├── Data.gs               reading/writing project sheets, settings & calendars, recalc, server API for the views, importer
│   ├── History.gs            installable onEdit trigger, change log, daily refresh, triggers
│   ├── Forms.gs              form definitions and web-app endpoint
│   ├── Styles.html           shared CSS          ┐
│   ├── Client.html           shared JS (SW.*):   │ included into every view
│   │                         server calls, task  │ with <?!= include('…') ?>
│   │                         editor, resizable   ┘
│   └── Grid, Roadmap, Gantt, Kanban, Calendar, Dashboard, Sidebar, FormBuilder, Form (.html)   the views
├── tests/                  ← Node tests (no dependencies)
│   ├── run.sh                runs them all
│   ├── test_sched.js         dependencies, lag, roll-ups, cycles
│   ├── test_forecast.js      ETAs, variance, float / critical path
│   ├── test_phase.js         parent predecessors, typed-start lag rule
│   ├── test_cal.js           working-day parsing and per-task calendars
│   └── test_import.js        importer column mapping and durations
└── tools/
    ├── build-preview.js      builds a view that runs in a normal browser with a mock server
    └── fixtures/demo.tsv     made-up demo project used by the preview
```

### Run the tests

```bash
bash tests/run.sh            # needs Node 18+
```

Each test loads the real `src/Schedule.gs` (or `src/Data.gs`), so run them after every change to the engine.

### Preview a view without Google Sheets

```bash
node tools/build-preview.js            # Grid with the demo project → tools/preview/grid.html
node tools/build-preview.js Grid my-project.tsv   # or your own TSV export (header row required)
python3 -m http.server 8765 --bind 127.0.0.1 -d tools/preview
# open http://127.0.0.1:8765/grid.html
```

The preview swaps `google.script.run` for an in-memory mock that re-schedules with the real engine after a 700 ms delay, so edits, ripples, undo, indent and add/delete rows behave as they do in Sheets. Nothing is saved. `tools/preview/` is generated and ignored by git.

### Deploying a change

1. Edit the files in `src/`, then run `bash tests/run.sh`.
2. In the Apps Script editor, open each file you changed, select all and paste the new contents. For a new file use **+ › Script** or **+ › HTML** and give it the same name without the extension. Save.
3. Reload the spreadsheet so the menu picks up new items. Open views pick up new HTML when they're reopened.

Things to keep in mind:

- `Schedule.gs` defines `SS_SCHED_FACTORY_()`, and the Grid embeds that function's source (`<?!= SS_SCHED_FACTORY_.toString() ?>`). This keeps the browser and the server on exactly the same scheduler. Keep the engine self-contained: no Apps Script services and no references to other files.
- Dates are day numbers (days since 1970-01-01, UTC) everywhere except the sheet cells. `toDay_` / `toSerial_` in `Data.gs` convert between the two.
- Column headers are matched by text (`SS.COLUMNS` in `Config.gs`). A new core column needs an entry there, plus handling in `readProject_` and `payload_`.
