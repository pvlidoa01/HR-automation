// The bell in the top bar for HR and the CEO: recent messages and changes on reviews in open cycles,
// newest first. Each item links to where something can be seen or done (the message, the change,
// the review, or for HR the reopen request with its Approve / Decline buttons).
import { config } from './config.js';
import { many, query } from './db.js';

const LIMIT = 15;

function timeAgo(date) {
  const d = new Date(date);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60 && d.toDateString() === new Date().toDateString()) return `${Math.round(mins / 60)} h ago`;
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: config.timeZone });
  const yesterday = new Date(Date.now() - 864e5).toLocaleDateString('en-GB', { timeZone: config.timeZone });
  if (d.toLocaleDateString('en-GB', { timeZone: config.timeZone }) === yesterday) return `yesterday, ${time}`;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: config.timeZone })}, ${time}`;
}

const shorten = (s, n = 90) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// How each logged event reads, and where it leads.
function describe(ev, isHr) {
  const review = `/reviews/${ev.review_id}`;
  const base = { actor: ev.actor, employee: ev.employee, cycle: ev.cycle_name };
  if (ev.kind === 'comment') {
    return { ...base, before: 'wrote on', after: "'s review", quote: shorten(ev.body), href: `${review}#comment-${ev.id}` };
  }
  switch (ev.field) {
    case 'Submitted by the manager':
      return { ...base, before: 'submitted', after: "'s review", note: 'waiting for confirmation', href: review };
    case 'Submitted (final)':
      return { ...base, before: 'submitted', after: "'s review", note: 'complete', href: review };
    case 'Confirmed (final)':
      return { ...base, before: 'confirmed', after: "'s review", note: 'complete', href: review };
    case 'Asked HR to reopen':
      if (isHr && ev.open_request_id) {
        return { ...base, before: 'asked to reopen', after: "'s review", quote: shorten(ev.new_value), action: 'Needs your decision', href: `/hr/requests#request-${ev.open_request_id}` };
      }
      return { ...base, before: 'asked to reopen', after: "'s review", quote: shorten(ev.new_value), href: `${review}#change-${ev.id}` };
    case 'Request to reopen declined':
      return { ...base, before: 'declined reopening', after: "'s review", href: `${review}#change-${ev.id}` };
    case 'Reopened by HR':
      return { ...base, before: 'reopened', after: "'s review", href: review };
    case 'Reviewer':
      return { ...base, before: 'changed the manager of', after: "'s review", href: `${review}#change-${ev.id}` };
    case 'Added to the cycle by HR':
      return { ...base, before: 'added', after: ' to the cycle', href: review };
    default:
      return { ...base, before: 'edited', after: "'s review", note: ev.fields.length > 1 ? `${ev.fields[0]} (+${ev.fields.length - 1} more)` : ev.fields[0], href: `${review}#change-${ev.id}` };
  }
}

const STEP_FIELDS = new Set(['Submitted by the manager', 'Submitted (final)', 'Confirmed (final)', 'Asked HR to reopen',
  'Request to reopen declined', 'Reopened by HR', 'Reviewer', 'Added to the cycle by HR']);

/** Items for the bell. HR and the CEO see every review in open cycles, except their own. */
export async function getNotifications(user, { isHr }) {
  const seenAt = user.notif_seen_at ? new Date(user.notif_seen_at) : null;
  const rows = await many(
    `WITH ev AS (
       SELECT 'change' AS kind, l.id, l.review_id, l.user_id, l.at, l.field, l.new_value, NULL::text AS body FROM change_log l
       UNION ALL
       SELECT 'comment', k.id, k.review_id, k.user_id, k.created_at, NULL, NULL, k.body FROM review_comments k
     )
     SELECT ev.*, a.name AS actor, e.name AS employee, c.name AS cycle_name, rs.seen_at AS review_seen_at,
            q.id AS open_request_id
       FROM ev
       JOIN reviews r ON r.id = ev.review_id
       JOIN cycles c ON c.id = r.cycle_id AND c.status = 'open'
       JOIN users e ON e.id = r.employee_id
       JOIN users a ON a.id = ev.user_id
       LEFT JOIN review_seen rs ON rs.review_id = ev.review_id AND rs.user_id = $1
       LEFT JOIN change_requests q ON q.review_id = ev.review_id AND q.status = 'open'
      WHERE ev.at > now() - interval '30 days' AND ev.user_id <> $1 AND r.employee_id <> $1
      ORDER BY ev.at DESC, ev.id DESC
      LIMIT 200`,
    [user.id],
  );
  // One save writes one entry per dimension: show it as one item.
  const events = [];
  for (const r of rows) {
    const prev = events[events.length - 1];
    const isEdit = r.kind === 'change' && !STEP_FIELDS.has(r.field);
    if (isEdit && prev && prev.isEdit && prev.review_id === r.review_id && prev.user_id === r.user_id
        && Math.abs(new Date(prev.at) - new Date(r.at)) < 3 * 60 * 1000) {
      prev.fields.push(r.field);
      continue;
    }
    events.push({ ...r, isEdit, fields: isEdit ? [r.field] : [] });
  }
  const items = events.map((ev) => {
    const isNew = (!seenAt || new Date(ev.at) > seenAt) && (!ev.review_seen_at || new Date(ev.at) > new Date(ev.review_seen_at));
    return { ...describe(ev, isHr), isNew, when: timeAgo(ev.at) };
  });
  return { items: items.slice(0, LIMIT), newCount: items.filter((i) => i.isNew).length, more: items.length > LIMIT };
}

export async function markAllRead(userId) {
  await query('UPDATE users SET notif_seen_at = now() WHERE id = $1', [userId]);
}
