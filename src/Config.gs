/**
 * SwordSheets — configuration.
 * Column headers can be renamed here; the code always finds columns by header.
 * Any extra columns you add to a project sheet are kept and shown as custom fields.
 */

var SS = {
  APP_NAME: 'SwordSheets',
  // Internal key kept from the old name (SmartSword) so existing project sheets are still found.
  METADATA_KEY: 'smartsword',
  SETTINGS_SHEET: 'SwordSheets Settings',
  /** Settings sheet name before the rename; renamed to SETTINGS_SHEET when found. */
  OLD_SETTINGS_SHEET: 'SmartSword Settings',
  HISTORY_SHEET: '_SS_History',
  COMMENTS_SHEET: '_SS_Comments',
  DATE_FORMAT: 'yyyy-mm-dd',
  /** Calendars table on the settings sheet (columns F–I). */
  CALENDARS_COL: 6,
  CALENDARS_HEADERS: ['Calendar', 'Working days', 'Holidays (comma separated)', 'Also use main holidays'],

  COLUMNS: [
    { key: 'id',           header: 'ID',           width: 48 },
    { key: 'name',         header: 'Task',         width: 320 },
    { key: 'level',        header: 'Level',        width: 52 },
    { key: 'assignee',     header: 'Assignee',     width: 170 },
    { key: 'status',       header: 'Status',       width: 120 },
    { key: 'priority',     header: 'Priority',     width: 90 },
    { key: 'start',        header: 'Start',        width: 100 },
    { key: 'end',          header: 'End',          width: 100 },
    { key: 'duration',     header: 'Duration',     width: 76 },
    { key: 'predecessors', header: 'Predecessors', width: 110 },
    { key: 'calendar',     header: 'Calendar',     width: 90 },
    { key: 'pct',          header: '% Complete',   width: 96 },
    { key: 'notes',        header: 'Notes',        width: 280 },
    // Calculated by SwordSheets (forecast & critical path). Edits are overwritten.
    { key: 'eStart',       header: 'Expected Start', width: 112, computed: true },
    { key: 'eEnd',         header: 'Expected End',   width: 112, computed: true },
    { key: 'variance',     header: 'Variance',       width: 80,  computed: true },
    { key: 'float',        header: 'Float',          width: 64,  computed: true },
    // Added by SwordSheets › Set baseline.
    { key: 'bStart',       header: 'Baseline Start', width: 112, optional: true },
    { key: 'bEnd',         header: 'Baseline End',   width: 112, optional: true }
  ],

  /** Defaults written to the settings sheet the first time. */
  DEFAULT_SETTINGS: {
    'Working days': 'Mon, Tue, Wed, Thu, Fri',
    'Statuses': 'Not Started, In Progress, Blocked, On Hold, Complete',
    'Complete status': 'Complete',
    'Priorities': 'High, Medium, Low'
  },

  /** Cell colours for status values (background, text). Unknown values stay plain. */
  STATUS_COLORS: {
    'Not Started': { bg: '#efefef', fg: '#444444', bar: '#9c9c9c' },
    'In Progress': { bg: '#dbe9fb', fg: '#1757ac', bar: '#257de0' },
    'Blocked':     { bg: '#fbe0e0', fg: '#b42b2c', bar: '#dc3c3d' },
    'On Hold':     { bg: '#fff1cc', fg: '#8a5a00', bar: '#f2a600' },
    'Complete':    { bg: '#dff3e2', fg: '#006c10', bar: '#0aac23' }
  },
  PRIORITY_COLORS: {
    'High':   { bg: '#fbe0e0', fg: '#b42b2c' },
    'Medium': { bg: '#fff1cc', fg: '#8a5a00' },
    'Low':    { bg: '#efefef', fg: '#444444' }
  },

  /** Fields whose edits trigger a schedule recalculation. */
  SCHEDULE_KEYS: ['start', 'end', 'duration', 'predecessors', 'calendar', 'level', 'pct', 'status',
    'eStart', 'eEnd', 'variance', 'float', 'bStart', 'bEnd'],

  COMPUTED_STYLE: { bg: '#f6f7f9', fg: '#5f6368' }
};

function ssColumn_(key) {
  for (var i = 0; i < SS.COLUMNS.length; i++) if (SS.COLUMNS[i].key === key) return SS.COLUMNS[i];
  return null;
}
