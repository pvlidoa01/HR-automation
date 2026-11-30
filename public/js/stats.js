// Dashboard → Statistics: a column chart of the overall grades (Values Concern on the left,
// A-Player on the right) for everyone, or for one department, seniority or manager, chosen with
// buttons; next to it, meeting the bar per dimension for the same people. The data comes from the JSON block the server writes in the page.
const ORDER = ['A_PLAYER', 'ABOVE_BAR', 'UNDERPERFORMER', 'VALUES_CONCERN'];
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

const state = { by: 'all', pick: null }; // kept across the dashboard's live refresh
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (n, of) => (of ? Math.round((n / of) * 100) : 0);

/**
 * Counts per grade. A-Player is counted against the people who can reach it (their seniority
 * allows it): Heads and VPs never can, so they must not pull the A-Player share down.
 */
function summarise(people) {
  const dist = Object.fromEntries(ORDER.map((g) => [g, 0]));
  for (const p of people) dist[p.grade] += 1;
  const aBase = people.filter((p) => p.canA).length;
  return { n: people.length, aBase, dist, meet: dist.A_PLAYER + dist.ABOVE_BAR };
}

/** Share (%) of each grade, A-Player among those who can reach it. */
function shares(sum) {
  return Object.fromEntries(COLUMNS.map((g) => [g, g === 'A_PLAYER' ? (sum.aBase ? (sum.dist[g] / sum.aBase) * 100 : null) : (sum.dist[g] / sum.n) * 100]));
}

/**
 * What to compare a group with, without the seniority bias: the company's results for each
 * seniority, weighted by how many people of that seniority the group has. (A department of Juniors
 * is compared with the company's Juniors, not with a mix that includes Heads.)
 */
function sameSeniorities(group, everyone) {
  const bySen = new Map();
  for (const p of everyone) {
    if (!bySen.has(p.seniority)) bySen.set(p.seniority, []);
    bySen.get(p.seniority).push(p);
  }
  const rate = new Map([...bySen].map(([sen, ps]) => [sen, summarise(ps)]));
  const out = Object.fromEntries(COLUMNS.map((g) => [g, 0]));
  let meet = 0;
  let aPeople = 0;
  for (const p of group) {
    const r = rate.get(p.seniority);
    for (const g of COLUMNS) if (g !== 'A_PLAYER') out[g] += r.dist[g] / r.n;
    meet += r.meet / r.n;
    if (p.canA && r.aBase) { out.A_PLAYER += r.dist.A_PLAYER / r.aBase; aPeople += 1; }
  }
  for (const g of COLUMNS) out[g] = g === 'A_PLAYER' ? (aPeople ? (out[g] / aPeople) * 100 : null) : (out[g] / group.length) * 100;
  return { shares: out, meet: (meet / group.length) * 100 };
}

/**
 * Calibration tag for a manager: their team's "meet the bar" share compared with what people at the
 * same seniority levels get across R3 (so a team of Juniors isn't mistaken for generous ratings).
 */
function managerTone(team, everyone) {
  if (team.length < 2) return 'few';
  const own = (summarise(team).meet / team.length) * 100;
  const diff = own - sameSeniorities(team, everyone).meet;
  return diff > 15 ? 'higher' : diff < -15 ? 'lower' : 'inline';
}

function everyoneRef(everyone) {
  const sum = summarise(everyone);
  return { shares: shares(sum), meet: (sum.meet / sum.n) * 100 };
}

// Worst on the left, best on the right.
const COLUMNS = ['VALUES_CONCERN', 'UNDERPERFORMER', 'ABOVE_BAR', 'A_PLAYER'];
const r0 = (x) => Math.round(x);

/**
 * Column chart of the grades: one column per grade, height = share, count and % on top.
 * ref (optional) = { label, shares, meet }: a slim grey column next to each one, to compare.
 */
function columns(sum, ref) {
  const own = shares(sum);
  const values = [...Object.values(own), ...(ref ? Object.values(ref.shares) : [])].filter((x) => x != null);
  const top = Math.max(...values, 1);
  const scale = Math.min(100, Math.ceil(top / 10) * 10 + 10); // a little headroom above the tallest
  return `<div class="st-cols">
    ${COLUMNS.map((g) => {
      const v = own[g];
      const c = ref ? ref.shares[g] : null;
      if (g === 'A_PLAYER' && v == null) {
        return `<div class="st-col st-col-off" data-grade="${g}" title="Nobody here can reach A-Player at their seniority">
          <div class="st-col-area"><div class="st-col-blocked"><span>not reachable<br>at this level</span></div></div>
          <div class="st-col-name" style="color:${COLORS[g]}">${NAMES[g]}</div>
          <div class="st-col-means">the expected level is already the highest (5) in too many areas</div>
        </div>`;
      }
      const of = g === 'A_PLAYER' ? sum.aBase : sum.n;
      const note = g === 'A_PLAYER' && sum.aBase < sum.n ? `<div class="st-col-of">of the ${sum.aBase} who can reach it</div>` : '';
      return `<div class="st-col" data-grade="${g}" title="${NAMES[g]}: ${sum.dist[g]} of ${of} (${r0(v)}%)${c != null ? ` · ${ref.label}: ${r0(c)}%` : ''}">
        <div class="st-col-area">
          <div class="st-col-bar" style="height:${(v / scale) * 100}%;background:${COLORS[g]}">
            <span class="st-col-label"><strong>${sum.dist[g]}</strong> <span>${r0(v)}%</span></span>
          </div>
          ${c != null ? `<div class="st-col-ghost" style="height:${(c / scale) * 100}%" title="${ref.label}: ${r0(c)}%"></div>` : ''}
        </div>
        <div class="st-col-name" style="color:${COLORS[g]}">${NAMES[g]}</div>
        <div class="st-col-means">${MEANS[g]}</div>
        ${note}
        ${c != null ? `<div class="st-col-every">${ref.label}: ${r0(c)}%</div>` : ''}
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

function detail(title, people, data, ref, reach) {
  const sum = summarise(people);
  const note = reach === 'never'
    ? `<p class="st-reach-note">⚠️ At ${esc(title)} level nobody can be an A-Player: it needs two areas rated a level above the expected one, and here the expected level is already the highest (5) in too many areas. Compare seniorities on <strong>meet the bar</strong>.</p>`
    : reach === 'hard'
      ? `<p class="st-reach-note">ℹ️ At ${esc(title)} level A-Player is hard to reach: it needs several ratings of 5 (Exceptional), because the expected level is already high. Compare seniorities on <strong>meet the bar</strong>.</p>`
      : '';
  return `<div class="st-detail">
    <div class="st-detail-chart">
      <h4>${esc(title)}</h4>
      <p class="muted small">${sum.n} completed review${sum.n === 1 ? '' : 's'} · <strong>${pct(sum.meet, sum.n)}%</strong> meet or exceed the bar${ref ? ` <span class="muted">(${ref.label}: ${r0(ref.meet)}%)</span>` : ''}</p>
      ${note}
      ${columns(sum, ref)}
      ${ref ? `<p class="st-key small"><span class="st-dot" style="background:#5b6472"></span>${esc(title)} <span class="st-dot" style="background:#d5dbe3;margin-left:10px"></span>${ref.long}</p>` : ''}
    </div>
    <div class="st-detail-dims">${dimBars(people, data.dimLabels)}</div>
  </div>`;
}

function render(root, data) {
  const out = root.querySelector('[data-stats-out]');
  for (const b of root.querySelectorAll('[data-by]')) b.classList.toggle('on', b.dataset.by === state.by);
  if (state.by === 'all') {
    out.innerHTML = detail('Everyone', data.people, data, null, null);
    return;
  }
  const groups = new Map();
  for (const name of Object.keys(data.totals[state.by])) groups.set(name, []);
  for (const p of data.people) groups.get(p[state.by])?.push(p);
  const names = [...groups.keys()].sort(state.by === 'seniority'
    ? (a, b) => SENIORITY.indexOf(a) - SENIORITY.indexOf(b)
    : (a, b) => a.localeCompare(b));
  if (!names.includes(state.pick) || !groups.get(state.pick).length) state.pick = names.find((n) => groups.get(n).length) || null;
  const chips = names.map((name) => {
    const n = groups.get(name).length;
    const tone = state.by === 'manager' ? TONE[managerTone(groups.get(name), data.people)] : null;
    const meet = state.by === 'seniority' && n ? ` <span class="st-pick-meet">${pct(summarise(groups.get(name)).meet, n)}% meet the bar</span>` : '';
    return `<button type="button" class="st-pick${name === state.pick ? ' on' : ''}" data-pick="${esc(name)}" ${n ? '' : 'disabled'}>
      ${esc(name)} <span class="st-pick-n">${n}/${data.totals[state.by][name]}</span>${meet}${tone ? ` <span class="st-tone ${tone[1]}">${tone[0]}</span>` : ''}</button>`;
  }).join('');
  const hint = state.by === 'seniority'
    ? '<p class="muted small">The expected level rises with seniority, so A-Player gets harder to reach (and is impossible for some levels). To compare seniorities fairly, look at <strong>meet the bar</strong>: everyone measured against their own level.</p>'
    : state.by === 'manager'
    ? '<p class="muted small">Useful for calibration: the tag compares how many of a manager\'s people meet the bar with people at the same seniority levels across R3. A manager whose team is far above or below may be rating more generously or more strictly.</p>' : '';
  const reach = state.by === 'seniority' ? data.aPlayerReach?.[state.pick] : null;
  // A seniority is compared with everyone; a department or a manager's team with people at the
  // same seniorities, so a group's seniority mix doesn't make it look better or worse.
  const ref = !state.pick ? null : state.by === 'seniority'
    ? { label: 'everyone', long: 'everyone, for comparison', ...everyoneRef(data.people) }
    : { label: 'same levels', long: 'same seniority levels across R3 (fair comparison)', ...sameSeniorities(groups.get(state.pick), data.people) };
  const picked = state.pick ? detail(state.pick, groups.get(state.pick), data, ref, reach) : '';
  out.innerHTML = `${hint}<div class="st-picks">${chips}</div>${picked}`;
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
    if (pick) { state.pick = pick.dataset.pick; render(root, data); }
  });
}

init();
// The dashboard refreshes itself every minute: draw again with the same choice.
document.addEventListener('dashboard:refreshed', init);
