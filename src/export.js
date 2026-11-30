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
    ['Sheets', 'Overview: one row per person. Feedback: one row per person and dimension, then their action plan.'],
  ].forEach(([k, v], i) => {
    ab.getCell(`A${i + 1}`).value = k;
    ab.getCell(`A${i + 1}`).font = { bold: true };
    ab.getCell(`B${i + 1}`).value = v;
    ab.getCell(`B${i + 1}`).alignment = { wrapText: true, vertical: 'top' };
  });
  return wb;
}

export function exportFileName(cycle) {
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: config.timeZone }).slice(0, 16).replace(' ', '_').replace(':', 'h');
  return `${cycle.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'cycle'}_reviews_${stamp}.xlsx`;
}
