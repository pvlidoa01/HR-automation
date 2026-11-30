// Dashboard → Statistics.
// - Everyone: the four overall grades as columns (Values Concern on the left, A-Player on the right).
// - A department / a seniority / a manager's team: one row per group with the share of people who
//   meet the bar (every rating at least the level expected for their own seniority), sorted best to
//   worst, with the company average as a line. Click a row to see its dimensions.
// "Meets the bar" is used to compare groups because everyone is measured against their own level,
// so groups with more junior or more senior people can be compared fairly (A-Player is not: it is
// out of reach at the most senior levels).
// The data comes from the JSON block the server writes in the page.
const ORDER = ['A_PLAYER', 'ABOVE_BAR', 'UNDERPERFORMER', 'VALUES_CONCERN'];
const COLUMNS = ['VALUES_CONCERN', 'UNDERPERFORMER', 'ABOVE_BAR', 'A_PLAYER']; // worst → best
const NAMES = { A_PLAYER: 'A-Player', ABOVE_BAR: 'Above the Bar', UNDERPERFORMER: 'Underperformer', VALUES_CONCERN: 'Values Concern' };
const COLORS = { A_PLAYER: '#1f7a43', ABOVE_BAR: '#2457a6', UNDERPERFORMER: '#c27a1a', VALUES_CONCERN: '#b3261e' };
const MEANS = {
  A_PLAYER: 'well above the bar in at least two areas',
  ABOVE_BAR: 'meets the bar everywhere',
  UNDERPERFORMER: 'below the bar somewhere',
  VALUES_CONCERN: 'a rating of 1 somewhere',
};
const TONE = {
  higher: ['Rates higher', 'st-tone-up'],
  inline: ['In line', 'st-tone-in'],
  lower: ['Rates lower', 'st-tone-down'],
  few: ['Too few to tell', 'st-tone-few'],
};
const SENIORITY = ['Junior', 'Mid', 'Senior', 'Lead', 'Head', 'VP'];
const BY_LABEL = { department: 'department', seniority: 'seniority', manager: "manager's team" };

const state = { by: 'all', pick: null }; // kept across the dashboard's live refresh
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

function summarise(people) {
  const dist = Object.fromEntries(ORDER.map((g) => [g, 0]));
  for (const p of people) dist[p.grade] += 1;
  return { n: people.length, dist, meet: dist.A_PLAYER + dist.ABOVE_BAR };
}

/** Everyone: one column per grade, height = share of people, count and % on top. */
function columns(sum) {
  const top = Math.max(...COLUMNS.map((g) => pct(sum.dist[g], sum.n)), 1);
  const scale = Math.min(100, Math.ceil(top / 10) * 10 + 10); // a little headroom above the tallest
  return `<div class="st-cols">
    ${COLUMNS.map((g) => {
      const v = pct(sum.dist[g], sum.n);
      return `<div class="st-col" title="${NAMES[g]}: ${sum.dist[g]} of ${sum.n} (${v}%)">
        <div class="st-col-area">
          <div class="st-col-bar" style="height:${(v / scale) * 100}%;background:${COLORS[g]}">
            <span class="st-col-label"><strong>${sum.dist[g]}</strong> <span>${v}%</span></span>
          </div>
        </div>
        <div class="st-col-name" style="color:${COLORS[g]}">${NAMES[g]}</div>
        <div class="st-col-means">${MEANS[g]}</div>
      </div>`;
    }).join('')}
  </div>`;
}

function dimBars(people, labels) {
  return `<h4>Meeting the bar, per dimension</h4>
    <p class="muted small">Share of ratings at or above the expected level for the person's seniority.</p>
    ${labels.map((label, i) => {
      const ok = people.reduce((a, p) => a + p.dims[i][0], 0);
      const n = people.reduce((a, p) => a + p.dims[i][1], 0);
      const v = pct(ok, n);
      return `<div class="st-meet-row"><span class="st-meet-label">${esc(label)}</span>
        <span class="st-meet-bar" title="${ok} of ${n} ratings at or above the bar"><span class="ok" style="width:${v}%"></span><span class="ko" style="width:${100 - v}%"></span></span>
        <span class="st-meet-n"><strong>${v}%</strong></span></div>`;
    }).join('')}
    <p class="st-key small"><span class="st-dot ok"></span>at or above the bar <span class="st-dot ko"></span>below the bar</p>`;
}

function everyoneView(data) {
  const sum = summarise(data.people);
  return `<div class="st-detail">
    <div>
      <h4>Overall grades</h4>
      <p class="muted small">${sum.n} completed review${sum.n === 1 ? '' : 's'} · <strong>${pct(sum.meet, sum.n)}%</strong> meet the bar (Above the Bar or A-Player)</p>
      ${columns(sum)}
    </div>
    <div>${dimBars(data.people, data.dimLabels)}</div>
  </div>`;
}

/** Calibration tag: a manager's team compared with the company's "meets the bar" share. */
function managerTone(team, company) {
  if (team.length < 2) return 'few';
  const diff = pct(summarise(team).meet, team.length) - company;
  return diff > 15 ? 'higher' : diff < -15 ? 'lower' : 'inline';
}

function groupView(data) {
  const company = pct(summarise(data.people).meet, data.people.length);
  const groups = new Map();
  for (const name of Object.keys(data.totals[state.by])) groups.set(name, []);
  for (const p of data.people) groups.get(p[state.by])?.push(p);
  const rows = [...groups].map(([name, people]) => ({ name, people, n: people.length, total: data.totals[state.by][name], meet: pct(summarise(people).meet, people.length) }));
  rows.sort((a, b) => (b.n ? 1 : 0) - (a.n ? 1 : 0) || b.meet - a.meet
    || (state.by === 'seniority' ? SENIORITY.indexOf(a.name) - SENIORITY.indexOf(b.name) : a.name.localeCompare(b.name)));
  if (!rows.some((r) => r.name === state.pick && r.n)) state.pick = null;

  const hint = state.by === 'manager'
    ? 'For calibration: a team far above or below the company may be rated more generously or more strictly.'
    : `Everyone is measured against the level expected for their own seniority, so ${BY_LABEL[state.by]}s can be compared fairly.`;
  const list = rows.map((r) => {
    const tone = state.by === 'manager' ? TONE[managerTone(r.people, company)] : null;
    const open = r.name === state.pick;
    return `<div class="st-rank${open ? ' open' : ''}${r.n ? '' : ' empty'}">
      <button type="button" class="st-rank-row" data-pick="${esc(r.name)}" ${r.n ? '' : 'disabled'} aria-expanded="${open}">
        <span class="st-rank-name"><strong>${esc(r.name)}</strong><span>${r.n} of ${r.total} completed</span></span>
        <span class="st-rank-track">${r.n ? `<span class="st-rank-fill" style="width:${r.meet}%"></span>` : ''}<span class="st-rank-avg" style="left:${company}%"></span></span>
        <span class="st-rank-n">${r.n ? `<strong>${r.meet}%</strong>` : '<span class="muted small">—</span>'}</span>
        <span class="st-rank-tag">${tone ? `<span class="st-tone ${tone[1]}">${tone[0]}</span>` : ''}</span>
        <span class="st-rank-go">${r.n ? (open ? 'Hide ▴' : 'Details ▾') : ''}</span>
      </button>
      ${open ? `<div class="st-rank-detail">${dimBars(r.people, data.dimLabels)}</div>` : ''}
    </div>`;
  }).join('');
  return `<p class="muted small">${hint}</p>
    <div class="st-rank-head"><span>${esc(BY_LABEL[state.by][0].toUpperCase() + BY_LABEL[state.by].slice(1))}</span><span>Meet the bar <span class="st-rank-avg-key"></span> company average ${company}%</span></div>
    <div class="st-ranks">${list}</div>`;
}

function render(root, data) {
  const out = root.querySelector('[data-stats-out]');
  for (const b of root.querySelectorAll('[data-by]')) b.classList.toggle('on', b.dataset.by === state.by);
  out.innerHTML = state.by === 'all' ? everyoneView(data) : groupView(data);
}

function init() {
  const root = document.querySelector('[data-stats-explore]');
  const json = document.getElementById('stats-data');
  if (!root || !json) return;
  const data = JSON.parse(json.textContent);
  render(root, data);
  root.addEventListener('click', (e) => {
    const by = e.target.closest('[data-by]');
    const pick = e.target.closest('[data-pick]');
    if (by) { state.by = by.dataset.by; state.pick = null; render(root, data); }
    if (pick) { state.pick = state.pick === pick.dataset.pick ? null : pick.dataset.pick; render(root, data); }
  });
}

init();
// The dashboard refreshes itself every minute: draw again with the same choice.
document.addEventListener('dashboard:refreshed', init);
