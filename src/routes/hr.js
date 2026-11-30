import { exportData, buildWorkbook, exportFileName } from '../export.js';
import express from 'express';
import multer from 'multer';
import { one, many, query } from '../db.js';
import { requireHr, verifyCsrf } from '../auth/index.js';
import { parseId, closeReviewsWithoutSecondLevel } from '../access.js';
import { notionConfigured, readSkillBase, planSkillSync, applySkillSync } from '../notion.js';
import { flash } from '../app.js';
import { TALENT_BAR, SENIORITIES, LEVEL_KEYS } from '../shared/framework.js';
import { parseRoster, validateRoster } from '../roster.js';
import { buildTemplate } from '../template.js';
import { listReviews, STATUS_LABELS } from '../reviews.js';
import {
  saveRoster, initiateCycle, releaseReview, addReview, reassignReviewer,
  removeReview, reopenReview, cycleSummary, decideChange,
} from '../cycles.js';
import {
  EMAIL_KINDS, getEmailSettings, saveEmailSettings, emailSendingEnabled,
  notifyInitiated, notifyReviewReleased, notifyReopened, notifyChangeDecided, safely, resendFailed,
} from '../notify.js';
import { config } from '../config.js';
import { buildTree } from '../org.js';
import { parseTypedDate } from '../dates.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function skillNames() {
  return (await many('SELECT name FROM skills ORDER BY draft, name')).map((r) => r.name);
}

const NOTION_SETTING = 'notion_skills';
const getLastSync = async () => (await one('SELECT value FROM app_settings WHERE key = $1', [NOTION_SETTING]))?.value || null;
const recordSync = (by, changed) => query(
  `INSERT INTO app_settings (key, value) VALUES ($1, $2)
   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
  [NOTION_SETTING, JSON.stringify({ at: new Date().toISOString(), by, changed })],
);
/** Where the Notion check sends HR back to: the set-up page it was started from, or HR admin. */
const syncBack = (req) => (req.session.skillReturn ? `/hr/cycles/${req.session.skillReturn}/setup#skills` : '/hr#skills');

async function renderSetup(res, cycleId, extra = {}) {
  const summary = await cycleSummary(cycleId);
  if (!summary) return res.status(404).render('error', { title: 'Not found', message: "This cycle doesn't exist." });
  if (summary.cycle.status !== 'setup') return res.redirect(`/cycles/${cycleId}`);
  const saved = await listReviews('r.cycle_id = $1', [cycleId]);
  const skills = await many('SELECT id, name FROM skills');
  const skillName = new Map(skills.map((s) => [s.id, s.name]));
  const savedSkills = new Map(
    (await many('SELECT id, skill1_id, skill2_id, skill3_id FROM reviews WHERE cycle_id = $1', [cycleId]))
      .map((r) => [r.id, [r.skill1_id, r.skill2_id, r.skill3_id].map((id) => skillName.get(id) || '')]),
  );
  for (const r of saved) r.skills = savedSkills.get(r.id) || [];
  const tree = buildTree(saved, res.locals.user, summary.cycle);
  // The template can be downloaded once the skills were synced with Notion after this cycle was
  // created. Without a Notion connection there is nothing to sync, so it stays available.
  const notionReady = notionConfigured();
  const lastSync = await getLastSync();
  const skillsSynced = !notionReady || (!!lastSync && new Date(lastSync.at) >= new Date(summary.cycle.created_at));
  const skillCount = skills.length;
  return res.status(extra.status || 200).render('hr-setup', {
    title: `Set up ${summary.cycle.name}`,
    ...summary,
    notionReady,
    lastSync,
    skillsSynced,
    skillCount,
    skillBaseId: config.notion.skillBaseId,
    saved,
    roots: tree.roots,
    STATUS_LABELS,
    preview: null,
    ...extra,
  });
}

export function hrRoutes() {
  const router = express.Router();
  router.use(requireHr);
  // Every :id in these routes must be a valid id.
  router.param('id', (req, res, next, value) => {
    const id = parseId(value);
    if (!id) return res.status(404).render('error', { title: 'Not found', message: "This page doesn't exist." });
    req.params.id = id;
    return next();
  });

  // ---- Skills: update the questionnaires from the Notion Skill Base.
  router.get('/skills/notion', async (req, res) => {
    // Started from a cycle's set-up page? Then HR comes back there afterwards.
    const from = parseId(req.query.cycle);
    const fromCycle = from ? await one("SELECT id FROM cycles WHERE id = $1 AND status = 'setup'", [from]) : null;
    if (fromCycle) req.session.skillReturn = fromCycle.id; else delete req.session.skillReturn;
    const back = syncBack(req);
    if (!notionConfigured()) return res.redirect(back);
    let plan;
    try {
      plan = await planSkillSync(await readSkillBase());
    } catch (err) {
      console.error('Notion check failed:', err);
      flash(req, 'error', `Could not read Notion: ${err.message}`);
      return res.redirect(back);
    }
    // Nothing to apply: the app already matches Notion, so this counts as synced.
    if (!plan.some((p) => p.kind === 'new' || p.kind === 'update')) await recordSync(req.user.name, 0);
    // What HR sees is exactly what "Apply" applies.
    req.session.skillPlan = { at: Date.now(), plan };
    res.render('hr-skills-notion', { title: 'Update skills from Notion', plan, LEVEL_KEYS, back });
  });

  router.post('/skills/notion', async (req, res) => {
    const saved = req.session.skillPlan;
    delete req.session.skillPlan;
    const back = syncBack(req);
    delete req.session.skillReturn;
    if (!saved || Date.now() - saved.at > 30 * 60 * 1000) {
      flash(req, 'error', 'That check is too old. Check Notion again, then apply.');
      return res.redirect(back);
    }
    const changed = await applySkillSync(saved.plan);
    await recordSync(req.user.name, changed);
    flash(req, 'success', changed
      ? `${changed} skill(s) updated from Notion. Cycles initiated from now on use the new questionnaires; running and past cycles keep theirs.`
      : 'Everything was already up to date.');
    res.redirect(back);
  });

  router.get('/', async (req, res) => {
    const skills = await many(
      `SELECT s.name, s.draft, s.levels, s.updated_at, s.notion_page_id,
              (SELECT count(*)::int FROM reviews r JOIN cycles c ON c.id = r.cycle_id
                WHERE c.status = 'open' AND s.id IN (r.skill1_id, r.skill2_id, r.skill3_id)) AS in_use
         FROM skills s ORDER BY s.draft, s.name`,
    );
    const lastSync = await getLastSync();
    const cycles = await many(
      `SELECT c.*, (SELECT count(*)::int FROM reviews r WHERE r.cycle_id = c.id) AS people,
              (SELECT count(*)::int FROM reviews r WHERE r.cycle_id = c.id AND r.status = 'closed') AS closed,
              (SELECT count(*)::int FROM reviews r WHERE r.cycle_id = c.id AND r.released_at IS NOT NULL) AS released
         FROM cycles c ORDER BY c.created_at DESC`,
    );
    const requests = (await one("SELECT count(*)::int AS n FROM change_requests WHERE status = 'open'")).n;
    res.render('hr-index', { title: 'HR admin', cycles, requests, skills, lastSync, notionReady: notionConfigured(), LEVEL_KEYS });
  });

  router.post('/cycles', async (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const typedDeadline = String(req.body.deadline || '').trim();
    const deadline = typedDeadline ? parseTypedDate(typedDeadline) : null;
    if (!name) {
      flash(req, 'error', 'Give the cycle a name, e.g. "H2 2026".');
      return res.redirect('/hr');
    }
    if (typedDeadline && !deadline) {
      flash(req, 'error', `The deadline "${typedDeadline}" isn't a date I can read. Type it like 06/01/2027 (day first) or 6 Jan 2027, or leave it empty.`);
      return res.redirect('/hr');
    }
    if (await one('SELECT 1 FROM cycles WHERE lower(name) = lower($1)', [name])) {
      flash(req, 'error', `A cycle called "${name}" already exists.`);
      return res.redirect('/hr');
    }
    const c = await one(
      'INSERT INTO cycles (name, deadline, talent_bar, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
      [name, deadline, JSON.stringify(TALENT_BAR), req.user.id],
    );
    res.redirect(`/hr/cycles/${c.id}/setup`);
  });

  router.get('/template.xlsx', async (req, res) => {
    const buf = await buildTemplate(await skillNames());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="review-cycle-template.xlsx"');
    res.send(Buffer.from(buf));
  });

  router.get('/cycles/:id/setup', async (req, res) => renderSetup(res, Number(req.params.id), { setupWarnings: req.session.setupWarnings || [] }));

  router.post('/cycles/:id/roster', upload.single('file'), verifyCsrf, async (req, res) => {
    const cycleId = Number(req.params.id);
    if (!req.file) {
      flash(req, 'error', 'Choose the Excel file first.');
      return res.redirect(`/hr/cycles/${cycleId}/setup`);
    }
    const parsed = await parseRoster(req.file.buffer);
    if (parsed.fileErrors.length) {
      return renderSetup(res, cycleId, { status: 422, preview: { fileErrors: parsed.fileErrors, fileName: req.file.originalname } });
    }
    const validated = validateRoster(parsed, await skillNames());
    if (validated.errorCount) {
      return renderSetup(res, cycleId, { status: 422, preview: { ...validated, fileErrors: [], fileName: req.file.originalname } });
    }
    let n;
    try {
      n = await saveRoster(cycleId, validated, req.file.originalname);
    } catch (err) {
      flash(req, 'error', err.message);
      return res.redirect(`/cycles/${cycleId}`);
    }
    const warnings = validated.rows.flatMap((r) => r.warnings.map((w) => `Row ${r.rowNumber}: ${w}`));
    req.session.setupWarnings = warnings;
    flash(req, 'success', `List saved: ${n} people. Check it below, then initiate the cycle.`);
    res.redirect(`/hr/cycles/${cycleId}/setup`);
  });

  router.post('/cycles/:id/initiate', async (req, res) => {
    const cycleId = Number(req.params.id);
    const result = await initiateCycle(cycleId);
    if (!result.ok) {
      flash(req, 'error', result.error);
      return res.redirect(`/hr/cycles/${cycleId}/setup`);
    }
    delete req.session.setupWarnings;
    await safely(notifyInitiated(cycleId));
    flash(req, 'success', `Cycle initiated. ${result.count} reviews are now open for their managers.`);
    res.redirect(`/cycles/${cycleId}`);
  });

  router.post('/cycles/:id/delete', async (req, res) => {
    const cycleId = Number(req.params.id);
    const res1 = await query("DELETE FROM cycles WHERE id = $1 AND status = 'setup'", [cycleId]);
    flash(req, res1.rowCount ? 'success' : 'error', res1.rowCount ? 'Cycle deleted.' : 'Only cycles that are not initiated can be deleted.');
    res.redirect('/hr');
  });

  // Cancel an initiated cycle (open or released): deletes the cycle with all its reviews, ratings,
  // comments and change history. Final. HR must type the cycle's name. No emails are sent.
  router.post('/cycles/:id/cancel', async (req, res) => {
    const cycleId = Number(req.params.id);
    const cycle = await one('SELECT id, name, status FROM cycles WHERE id = $1', [cycleId]);
    if (!cycle) return res.status(404).render('error', { title: 'Not found', message: "This cycle doesn't exist." });
    if (cycle.status === 'setup') {
      flash(req, 'error', 'This cycle is not initiated yet. Delete it from its set-up page (Continue set-up).');
      return res.redirect(`/hr/cycles/${cycleId}/setup`);
    }
    if (String(req.body.confirmName || '').trim().toLowerCase() !== cycle.name.toLowerCase()) {
      flash(req, 'error', `Nothing was deleted: the name you typed doesn't match "${cycle.name}".`);
      return res.redirect(`/hr#cycle-${cycleId}`);
    }
    const n = (await one('SELECT count(*)::int AS n FROM reviews WHERE cycle_id = $1', [cycleId])).n;
    await query('DELETE FROM cycles WHERE id = $1', [cycleId]); // reviews, comments, history and frozen questionnaires go with it
    console.log(`Cycle "${cycle.name}" (${cycle.status}, ${n} reviews) cancelled and deleted by ${req.user.email}`);
    flash(req, 'success', `"${cycle.name}" was cancelled and deleted, with its ${n} review${n === 1 ? '' : 's'}.`);
    res.redirect('/hr');
  });

  // Late joiner while the cycle is open.
  router.post('/cycles/:id/add', async (req, res) => {
    const cycleId = Number(req.params.id);
    const b = req.body;
    const row = {
      rowNumber: 1,
      employeeName: String(b.employeeName || '').trim(),
      employeeEmail: String(b.employeeEmail || '').trim(),
      department: String(b.department || '').trim(),
      position: String(b.position || '').trim(),
      seniority: String(b.seniority || '').trim(),
      reviewerName: String(b.reviewerName || '').trim(),
      reviewerEmail: String(b.reviewerEmail || '').trim(),
      skill1: String(b.skill1 || '').trim(),
      skill2: String(b.skill2 || '').trim(),
      skill3: String(b.skill3 || '').trim(),
    };
    const v = validateRoster({ employees: [row] }, await skillNames());
    const errors = v.rows[0].errors;
    if (errors.length) {
      flash(req, 'error', `Not added: ${errors.join(' ')}`);
      return res.redirect(`/cycles/${cycleId}#add`);
    }
    let result;
    try {
      result = await addReview(cycleId, v.rows[0], v.namesByEmail, req.user.id);
    } catch (err) {
      result = { ok: false, error: err.message };
    }
    flash(req, result.ok ? 'success' : 'error', result.ok ? `${row.employeeName} added to the cycle.` : result.error);
    res.redirect(`/cycles/${cycleId}`);
  });

  router.post('/reviews/:id/reassign', async (req, res) => {
    const id = Number(req.params.id);
    const email = String(req.body.reviewerEmail || '').trim().toLowerCase();
    const name = String(req.body.reviewerName || '').trim();
    if (!EMAIL_RE.test(email) || !name) {
      flash(req, 'error', 'Enter the new manager\'s name and a valid email.');
      const r = await one('SELECT cycle_id FROM reviews WHERE id = $1', [id]);
      return res.redirect(r ? `/cycles/${r.cycle_id}` : '/hr');
    }
    const result = await reassignReviewer(id, email, name, req.user.id);
    flash(req, result.ok ? 'success' : 'error', result.ok ? `Manager changed to ${name}.` : result.error);
    res.redirect(result.cycleId ? `/cycles/${result.cycleId}` : '/hr');
  });

  router.post('/reviews/:id/remove', async (req, res) => {
    const result = await removeReview(Number(req.params.id));
    flash(req, result.ok ? 'success' : 'error', result.ok ? 'Removed from the cycle.' : result.error);
    res.redirect(result.cycleId ? `/cycles/${result.cycleId}` : '/hr');
  });

  router.post('/reviews/:id/reopen', async (req, res) => {
    const id = Number(req.params.id);
    const result = await reopenReview(id, req.user.id);
    if (result.ok) await safely(notifyReopened(id));
    flash(req, result.ok ? 'success' : 'error', result.ok ? 'Reopened. The manager and their manager can edit it again; it goes through both steps again.' : result.error);
    const view = ['tree', 'managers'].includes(req.body.view) ? `?view=${req.body.view}` : '';
    res.redirect(req.body.back === 'cycle' && result.cycleId ? `/cycles/${result.cycleId}${view}` : `/reviews/${id}`);
  });

  // Release one completed review to the employee (final). The confirmation step is in the page.
  router.post('/reviews/:id/release', async (req, res) => {
    const id = Number(req.params.id);
    if (req.body.confirm !== 'yes') {
      flash(req, 'error', 'Confirm the release first.');
      return res.redirect(`/reviews/${id}`);
    }
    const result = await releaseReview(id, req.user.id);
    if (result.ok) await safely(notifyReviewReleased(id));
    const who = result.ok ? (await one('SELECT e.name FROM reviews r JOIN users e ON e.id = r.employee_id WHERE r.id = $1', [id]))?.name : null;
    flash(req, result.ok ? 'success' : 'error', result.ok
      ? `Released. ${who} can now read their review and has been told by email.${result.cycleReleased ? ' That was the last one: every review in this cycle is now released.' : ''}`
      : result.error);
    const view = ['tree', 'managers'].includes(req.body.view) ? `?view=${req.body.view}` : '';
    res.redirect(req.body.back === 'cycle' && result.cycleId ? `/cycles/${result.cycleId}${view}` : `/reviews/${id}`);
  });

  // Requests from managers to reopen a review.
  router.get('/requests', async (req, res) => {
    const rows = await many(
      `SELECT q.*, u.name AS requester_name, d.name AS decider_name, e.name AS employee_name, c.name AS cycle_name,
              r.status AS review_status, c.status AS cycle_status
         FROM change_requests q
         JOIN users u ON u.id = q.requested_by
         LEFT JOIN users d ON d.id = q.decided_by
         JOIN reviews r ON r.id = q.review_id
         JOIN users e ON e.id = r.employee_id
         JOIN cycles c ON c.id = r.cycle_id
        ORDER BY (q.status = 'open') DESC, q.created_at DESC
        LIMIT 200`,
    );
    res.render('hr-requests', { title: 'Change requests', open: rows.filter((r) => r.status === 'open'), done: rows.filter((r) => r.status !== 'open'), STATUS_LABELS });
  });

  router.post('/requests/:id/decide', async (req, res) => {
    const approve = req.body.decision === 'approve';
    const note = String(req.body.note || '').trim().slice(0, 2000);
    const result = await decideChange(Number(req.params.id), req.user.id, approve, note);
    if (result.ok) {
      await safely(notifyChangeDecided(result.reviewId, result.requester, approve, note));
      if (approve) await safely(notifyReopened(result.reviewId, { skipEmail: result.requester.email }));
    }
    flash(req, result.ok ? 'success' : 'error', result.ok ? (approve ? 'Approved: the review is reopened.' : 'Declined. The manager has been told.') : result.error);
    res.redirect('/hr/requests');
  });

  // Automatic emails: settings and a log of every email.
  // Excel export of a cycle (HR admins only, like everything under /hr). Every download is recorded.
  router.get('/export', async (req, res) => {
    const cycles = await many(
      `SELECT c.id, c.name, c.status, c.deadline,
              count(r.id)::int AS people,
              count(r.id) FILTER (WHERE r.status = 'closed')::int AS completed,
              count(r.id) FILTER (WHERE r.released_at IS NOT NULL)::int AS released
         FROM cycles c LEFT JOIN reviews r ON r.cycle_id = c.id
        WHERE c.status <> 'setup'
        GROUP BY c.id ORDER BY c.created_at DESC`,
    );
    const downloads = await many(
      `SELECT x.*, u.name AS user_name FROM exports x LEFT JOIN users u ON u.id = x.user_id ORDER BY x.at DESC LIMIT 100`,
    );
    res.render('hr-export', { title: 'HR admin · Export', cycles, downloads });
  });

  router.get('/export/:id.xlsx', async (req, res) => {
    const id = Number(req.params.id);
    const data = Number.isInteger(id) ? await exportData(id, req.user.id) : null;
    if (!data || data.cycle.status === 'setup') return res.status(404).render('error', { title: 'Not found', message: 'This cycle has no reviews to export.' });
    const wb = buildWorkbook(data, `${req.user.name} (${req.user.email})`);
    const buffer = await wb.xlsx.writeBuffer();
    await query('INSERT INTO exports (cycle_id, cycle_name, user_id, rows) VALUES ($1, $2, $3, $4)', [id, data.cycle.name, req.user.id, data.rows.length]);
    console.log(`Export of "${data.cycle.name}" (${data.rows.length} reviews) downloaded by ${req.user.email}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(data.cycle)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(buffer));
  });

  router.get('/emails', async (req, res) => {
    const emails = await many('SELECT * FROM email_outbox ORDER BY created_at DESC, id DESC LIMIT 300');
    const counts = await one(
      "SELECT count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status = 'pending')::int AS pending FROM email_outbox",
    );
    res.render('hr-emails', {
      title: 'Automatic emails',
      emails,
      counts,
      settings: await getEmailSettings(),
      EMAIL_KINDS,
      sending: emailSendingEnabled(),
      mailFrom: config.mailFrom,
    });
  });

  router.post('/emails/resend', async (req, res) => {
    const n = await resendFailed();
    flash(req, n ? 'success' : 'error', n ? `Sending ${n} email${n === 1 ? '' : 's'} again.` : 'There are no failed emails to send again.');
    res.redirect('/hr/emails');
  });

  router.post('/emails/settings', async (req, res) => {
    await saveEmailSettings(Object.fromEntries(Object.keys(EMAIL_KINDS).map((k) => [k, req.body[k] === 'on'])));
    flash(req, 'success', 'Email settings saved.');
    res.redirect('/hr/emails');
  });

  router.get('/settings', async (req, res) => {
    const people = await many("SELECT * FROM users WHERE global_role IS NOT NULL ORDER BY global_role, name");
    res.render('hr-settings', { title: 'Access settings', people });
  });

  router.post('/settings/role', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const role = ['hr_admin', 'viewer_all'].includes(req.body.role) ? req.body.role : null;
    if (!EMAIL_RE.test(email)) {
      flash(req, 'error', 'Enter a valid email.');
      return res.redirect('/hr/settings');
    }
    if (!role && email === req.user.email) {
      flash(req, 'error', "You can't remove your own HR access.");
      return res.redirect('/hr/settings');
    }
    if (role === 'hr_admin') {
      const n = (await one("SELECT count(*)::int AS n FROM users WHERE global_role = 'hr_admin' AND email <> $1", [email])).n;
      if (n >= 2) {
        flash(req, 'error', 'There can be at most two HR admins (HR manager plus one backup).');
        return res.redirect('/hr/settings');
      }
    }
    const existing = await one('SELECT id FROM users WHERE email = $1', [email]);
    if (existing) await query('UPDATE users SET global_role = $2, name = COALESCE(NULLIF($3, \'\'), name) WHERE id = $1', [existing.id, role, name]);
    else if (role) {
      if (!name) {
        flash(req, 'error', 'Enter the person\'s name.');
        return res.redirect('/hr/settings');
      }
      await query('INSERT INTO users (email, name, global_role) VALUES ($1, $2, $3)', [email, name, role]);
    }
    // Someone who just became CEO is no longer a second level: reviews waiting for them are complete.
    const closed = await closeReviewsWithoutSecondLevel({ query });
    flash(req, 'success', closed ? `Access updated. ${closed} review(s) that were waiting for this person to confirm are now complete.` : 'Access updated.');
    res.redirect('/hr/settings');
  });

  return router;
}

export { STATUS_LABELS, SENIORITIES };
