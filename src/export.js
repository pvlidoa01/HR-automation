// The Excel export of a cycle for HR (Daria, 30 Nov): an "Overview" sheet with one row per person
// (who, status, grades, ratings, HR action points) and a "Feedback" sheet with one row per person
// and dimension (level, expected level, gap, feedback), plus each person's action plan.
// No checklist answers, no discussion or change log. A snapshot: any time, open or released cycle.
// The person downloading never gets their own review (as in the dashboard).
import ExcelJS from 'exceljs';
import { many, one } from './db.js';
import { listReviews, STATUS_LABELS } from './reviews.js';
import { DIMENSIONS, CATEGORIES, levelLabel } from './shared/framework.js';
import { GRADES } from './shared/scoring.js';
import { config } from './config.js';
import { cycleStats } from './stats.js';

const GRADE_FILL = {
  A_PLAYER: 'FFD6EFDD',
  ABOVE_BAR: 'FFE3F0FA',
  UNDERPERFORMER: 'FFFCE8C8',
  VALUES_CONCERN: 'FFF8D3D3',
};
const SKILL_COLS = { skill1: 'skill1_id', skill2: 'skill2_id', skill3: 'skill3_id' };

const when = (d) => (d ? new Date(d).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: config.timeZone,
}) : '');
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: config.timeZone }) : '');
const gradeText = (code) => (code ? GRADES[code] : 'Not complete');
const levelText = (v) => (v == null ? '' : `${v} · ${levelLabel(v)}`);

/** Loads everything the export needs for one cycle. */
export async function exportData(cycleId, excludeUserId) {
  const cycle = await one('SELECT * FROM cycles WHERE id = $1', [cycleId]);
  if (!cycle) return null;
  const rows = (await listReviews('r.cycle_id = $1', [cycleId])).filter((r) => r.employee_id !== excludeUserId);
  const extra = new Map((await many(
    `SELECT id, action_plan, hr_action_points, skill1_id, skill2_id, skill3_id FROM reviews WHERE cycle_id = $1`,
    [cycleId],
  )).map((r) => [r.id, r]));
  const dims = await many(
    `SELECT d.review_id, d.dimension, d.feedback FROM review_dimensions d JOIN reviews r ON r.id = d.review_id WHERE r.cycle_id = $1`,
    [cycleId],
  );
  const feedback = new Map(dims.map((d) => [`${d.review_id}:${d.dimension}`, d.feedback]));
  // Skill names as the cycle froze them (falls back to the current name).
  const skills = new Map((await many(
    `SELECT s.id, COALESCE(cs.name, s.name) AS name
       FROM skills s LEFT JOIN cycle_skills cs ON cs.skill_id = s.id AND cs.cycle_id = $1`,
    [cycleId],
  )).map((s) => [s.id, s.name]));
  // Second level: the manager's own manager in this cycle, never the CEO.
  const all = await listReviews('r.cycle_id = $1', [cycleId]);
  const byEmployee = new Map(all.map((r) => [r.employee_id, r]));
  for (const r of rows) {
    const up = byEmployee.get(r.reviewer_id);
    r.secondLevel = up && up.reviewer_role !== 'viewer_all' ? up.reviewer_name : '';
    const x = extra.get(r.id) || {};
    r.action_plan = x.action_plan || '';
    r.hr_action_points = x.hr_action_points || '';
    r.skillNames = Object.fromEntries(Object.entries(SKILL_COLS).map(([k, col]) => [k, x[col] ? skills.get(x[col]) || '' : '']));
    r.feedback = Object.fromEntries(DIMENSIONS.map((d) => [d.key, feedback.get(`${r.id}:${d.key}`) || '']));
  }
  rows.sort((a, b) => (a.department || '').localeCompare(b.department || '') || a.employee_name.localeCompare(b.employee_name));
  return { cycle, rows, excludedOwn: all.length !== rows.length };
}

function styleHeader(ws) {
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D5C78' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 32;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}

const fillGrade = (cell, code) => {
  if (GRADE_FILL[code]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRADE_FILL[code] } };
};

/** Builds the workbook. Returns an ExcelJS workbook. */
export function buildWorkbook({ cycle, rows, excludedOwn }, exportedBy) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'R3 Performance Review';
  wb.created = new Date();
  const dimLabel = (r, d) => (d.key.startsWith('skill') ? r.skillNames[d.key] || d.label : d.label);
  // "About this file" is the first tab (filled in at the end).
  const ab = wb.addWorksheet('About this file');
  const st = wb.addWorksheet('Statistics', { views: [{ showGridLines: false }] });

  // ---- Overview: one row per person
  const ov = wb.addWorksheet('Overview', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const cols = [
    { header: 'Employee', key: 'employee', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Position', key: 'position', width: 26 },
    { header: 'Seniority', key: 'seniority', width: 11 },
    { header: 'Manager', key: 'manager', width: 20 },
    { header: 'Second level', key: 'second', width: 20 },
    { header: 'Status', key: 'status', width: 22 },
    { header: 'Submitted by manager', key: 'submitted', width: 14 },
    { header: 'Completed', key: 'completed', width: 14 },
    { header: 'Released to employee', key: 'released', width: 14 },
    { header: 'Read by employee', key: 'read', width: 14 },
    { header: 'Overall grade', key: 'overall', width: 16 },
    ...CATEGORIES.map((c) => ({ header: `${c.label} grade`, key: `area_${c.key}`, width: 16 })),
  ];
  for (const d of DIMENSIONS) {
    if (d.key.startsWith('skill')) cols.push({ header: d.label, key: `${d.key}_name`, width: 22 });
    cols.push({ header: `${d.label} rating`, key: `${d.key}_rating`, width: 10 });
    cols.push({ header: `${d.label} vs bar`, key: `${d.key}_gap`, width: 9 });
  }
  cols.push({ header: 'HR action points (never shown to the employee)', key: 'hr', width: 60 });
  ov.columns = cols;
  for (const r of rows) {
    const g = r.grades;
    const values = {
      employee: r.employee_name,
      email: r.employee_email,
      department: r.department,
      position: r.position,
      seniority: r.seniority,
      manager: r.reviewer_name,
      second: r.secondLevel || '—',
      status: STATUS_LABELS[r.stage],
      submitted: day(r.first_submitted_at || r.submitted_at),
      completed: day(r.closed_at),
      released: day(r.released_at),
      read: day(r.employee_read_at),
      overall: gradeText(g.overall),
      hr: r.hr_action_points,
    };
    for (const c of CATEGORIES) values[`area_${c.key}`] = gradeText(g.areas[c.key]);
    for (const d of DIMENSIONS) {
      if (d.key.startsWith('skill')) values[`${d.key}_name`] = r.skillNames[d.key];
      values[`${d.key}_rating`] = g.dimensions[d.key].rating;
      values[`${d.key}_gap`] = g.dimensions[d.key].diff;
    }
    const row = ov.addRow(values);
    row.alignment = { vertical: 'top', wrapText: true };
    fillGrade(row.getCell('overall'), g.overall);
    for (const c of CATEGORIES) fillGrade(row.getCell(`area_${c.key}`), g.areas[c.key]);
    for (const d of DIMENSIONS) {
      const gap = row.getCell(`${d.key}_gap`);
      gap.numFmt = '+0;-0;0';
      if (typeof gap.value === 'number') gap.font = { color: { argb: gap.value < 0 ? 'FFB42318' : gap.value > 0 ? 'FF1F7A43' : 'FF555555' } };
    }
  }
  styleHeader(ov);

  // ---- Feedback: one row per person and dimension, then the action plan
  const fb = wb.addWorksheet('Feedback', { views: [{ state: 'frozen', ySplit: 1 }] });
  fb.columns = [
    { header: 'Employee', key: 'employee', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Seniority', key: 'seniority', width: 11 },
    { header: 'Manager', key: 'manager', width: 20 },
    { header: 'Area', key: 'area', width: 14 },
    { header: 'Dimension', key: 'dimension', width: 26 },
    { header: 'Level', key: 'level', width: 18 },
    { header: 'Expected (Talent Bar)', key: 'expected', width: 18 },
    { header: 'Vs bar', key: 'gap', width: 8 },
    { header: 'Feedback for the employee', key: 'text', width: 80 },
  ];
  const areaName = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
  for (const r of rows) {
    const base = { employee: r.employee_name, department: r.department, seniority: r.seniority, manager: r.reviewer_name };
    for (const d of DIMENSIONS) {
      const x = r.grades.dimensions[d.key];
      const row = fb.addRow({
        ...base,
        area: areaName[d.category],
        dimension: dimLabel(r, d),
        level: levelText(x.rating),
        expected: levelText(x.expected),
        gap: x.diff,
        text: r.feedback[d.key],
      });
      row.alignment = { vertical: 'top', wrapText: true };
      row.getCell('gap').numFmt = '+0;-0;0';
      if (typeof x.diff === 'number') row.getCell('gap').font = { color: { argb: x.diff < 0 ? 'FFB42318' : x.diff > 0 ? 'FF1F7A43' : 'FF555555' } };
    }
    const plan = fb.addRow({ ...base, area: 'Action plan', dimension: 'Action plan', text: r.action_plan });
    plan.alignment = { vertical: 'top', wrapText: true };
    plan.font = { italic: true };
    plan.border = { bottom: { style: 'thin', color: { argb: 'FF9AA3B2' } } };
  }
  styleHeader(fb);

  // ---- About: what this file is (later: statistics HR chooses to include)
  ab.getColumn(1).width = 26;
  ab.getColumn(2).width = 80;
  [
    ['Cycle', cycle.name],
    ['Exported', `${when(new Date())} (Luxembourg time)`],
    ['Exported by', exportedBy],
    ['People in this file', rows.length],
    ['Status of the cycle', cycle.status === 'released' ? 'Every review released' : 'Open: this file is a snapshot, reviews may still change'],
    ['Confidential', 'Contains HR action points on salary, equity and promotion. Share only with people allowed to see them.'],
    ...(excludedOwn ? [['Not included', 'Your own review (as in the app, you never see it here).']] : []),
    ['Sheets', 'Statistics: the figures of the dashboard\'s Statistics panel. Overview: one row per person. Feedback: one row per person and dimension, then their action plan.'],
  ].forEach(([k, v], i) => {
    ab.getCell(`A${i + 1}`).value = k;
    ab.getCell(`A${i + 1}`).font = { bold: true };
    ab.getCell(`B${i + 1}`).value = v;
    ab.getCell(`B${i + 1}`).alignment = { wrapText: true, vertical: 'top' };
  });
  fillStatistics(st, rows, cycle);
  return wb;
}

// ---- Statistics: the same figures as the dashboard's Statistics panel, as tables.
const GRADES_WORST_FIRST = ['VALUES_CONCERN', 'UNDERPERFORMER', 'ABOVE_BAR', 'A_PLAYER'];
const SENIORITY_ORDER = ['Junior', 'Mid', 'Senior', 'Lead', 'Head', 'VP'];

function fillStatistics(ws, rows, cycle) {
  const s = cycleStats(rows, null, cycle.talent_bar);
  ws.columns = [{ width: 30 }, { width: 13 }, { width: 13 }, { width: 15 }, { width: 15 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 13 }, { width: 26 }];
  const pctOf = (n, of) => (of ? n / of : null);
  const BLUE = 'FF0D5C78';
  let r = 1;
  const title = (text, note) => {
    if (r > 1) r += 1;
    const c = ws.getCell(r, 1);
    c.value = text;
    c.font = { bold: true, size: 13, color: { argb: BLUE } };
    r += 1;
    if (note) {
      ws.getCell(r, 1).value = note;
      ws.getCell(r, 1).font = { italic: true, color: { argb: 'FF6B7280' } };
      r += 1;
    }
  };
  const header = (labels) => {
    labels.forEach((l, i) => {
      const c = ws.getCell(r, i + 1);
      c.value = l;
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
      c.alignment = { vertical: 'middle', wrapText: true };
    });
    ws.getRow(r).height = 30;
    r += 1;
  };
  const bars = (col, from, to, color = 'FF1F7A43') => {
    if (to < from) return;
    const ref = `${col}${from}:${col}${to}`;
    ws.addConditionalFormatting({ ref, rules: [{ type: 'dataBar', minLength: 0, maxLength: 100, gradient: false, color: { argb: color },
      cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }] }] });
  };
  const percent = (cell) => { cell.numFmt = '0%'; };

  ws.getCell(r, 1).value = `Statistics · ${cycle.name}`;
  ws.getCell(r, 1).font = { bold: true, size: 16 };
  r += 1;
  ws.getCell(r, 1).value = `Based on the ${s.done} completed reviews out of ${s.total} in this file. Reviews still being written are not counted. `
    + '"Meets the bar" = Above the Bar or A-Player: every rating at least the level expected for the person\'s own seniority, so groups can be compared fairly.';
  ws.getCell(r, 1).font = { color: { argb: 'FF6B7280' } };
  r += 1;
  if (!s.done) return;

  // Summary
  title('Summary');
  header(['', 'People', 'Share']);
  for (const [label, n] of [['Completed reviews', s.done], ['Meet the bar', s.highlights.meet], ['A-Players', s.highlights.aPlayers]]) {
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 2).value = n;
    if (label !== 'Completed reviews') { ws.getCell(r, 3).value = pctOf(n, s.done); percent(ws.getCell(r, 3)); }
    r += 1;
  }

  // Overall grades
  title('Overall grades', 'From Values Concern (worst) to A-Player (best).');
  header(['Grade', 'People', 'Share']);
  const g0 = r;
  for (const g of GRADES_WORST_FIRST) {
    ws.getCell(r, 1).value = GRADES[g];
    ws.getCell(r, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRADE_FILL[g] } };
    ws.getCell(r, 2).value = s.dist[g];
    ws.getCell(r, 3).value = pctOf(s.dist[g], s.done);
    percent(ws.getCell(r, 3));
    r += 1;
  }
  bars('C', g0, r - 1, 'FF2457A6');

  // Per dimension
  title('Meeting the bar, per dimension', 'Share of ratings at or above the expected level for the person\'s seniority.');
  header(['Dimension', 'Ratings', 'At or above', 'Share at or above']);
  const d0 = r;
  for (const d of s.dims) {
    ws.getCell(r, 1).value = d.label;
    ws.getCell(r, 2).value = d.n;
    ws.getCell(r, 3).value = d.atOrAbove;
    ws.getCell(r, 4).value = pctOf(d.atOrAbove, d.n);
    percent(ws.getCell(r, 4));
    r += 1;
  }
  bars('D', d0, r - 1);

  // By department / seniority / manager
  const company = pctOf(s.highlights.meet, s.done);
  const groupTable = (heading, note, key, sorter, withTone) => {
    title(heading, note);
    header([heading.replace('By ', '').replace(/^./, (c) => c.toUpperCase()), 'Completed', 'In the cycle', 'Meet the bar', 'vs company (points)',
      ...GRADES_WORST_FIRST.map((g) => GRADES[g]), ...(withTone ? ['Compared with the company'] : [])]);
    const groups = new Map();
    for (const p of s.people) {
      if (!groups.has(p[key])) groups.set(p[key], []);
      groups.get(p[key]).push(p);
    }
    const list = [...groups].map(([name, people]) => {
      const dist = Object.fromEntries(GRADES_WORST_FIRST.map((g) => [g, people.filter((p) => p.grade === g).length]));
      return { name, people, dist, meet: pctOf(dist.A_PLAYER + dist.ABOVE_BAR, people.length) };
    }).sort(sorter);
    const t0 = r;
    for (const g of list) {
      const diff = Math.round((g.meet - company) * 100);
      const cells = [g.name, g.people.length, s.totals[key][g.name] ?? g.people.length, g.meet, diff, ...GRADES_WORST_FIRST.map((x) => g.dist[x])];
      if (withTone) cells.push(g.people.length < 2 ? 'Too few to tell' : diff > 15 ? 'Rates higher' : diff < -15 ? 'Rates lower' : 'In line');
      cells.forEach((v, i) => { ws.getCell(r, i + 1).value = v; });
      percent(ws.getCell(r, 4));
      ws.getCell(r, 5).numFmt = '+0;-0;0';
      ws.getCell(r, 5).font = { color: { argb: diff < 0 ? 'FFB42318' : diff > 0 ? 'FF1F7A43' : 'FF555555' } };
      r += 1;
    }
    bars('D', t0, r - 1);
  };
  const byMeet = (a, b) => b.meet - a.meet || a.name.localeCompare(b.name);
  groupTable('By department', `Company average: ${Math.round(company * 100)}% meet the bar.`, 'department', byMeet);
  groupTable('By seniority', null, 'seniority', (a, b) => SENIORITY_ORDER.indexOf(a.name) - SENIORITY_ORDER.indexOf(b.name));
  groupTable('By manager', 'For calibration: a team far above or below the company (more than 15 points) may be rated more generously or more strictly.', 'manager', byMeet, true);
}

export function exportFileName(cycle) {
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: config.timeZone }).slice(0, 16).replace(' ', '_').replace(':', 'h');
  return `${cycle.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'cycle'}_reviews_${stamp}.xlsx`;
}
