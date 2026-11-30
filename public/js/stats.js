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

function summarise(people) {
  const dist = Object.fromEntries(ORDER.map((g) => [g, 0]));
  for (const p of people) dist[p.grade] += 1;
  return { n: people.length, dist, meet: dist.A_PLAYER + dist.ABOVE_BAR };
}

// Worst on the left, best on the right.
const COLUMNS = ['VALUES_CONCERN', 'UNDERPERFORMER', 'ABOVE_BAR', 'A_PLAYER'];

/**
 * Column chart of the grades: one column per grade, height = share of people, count and % on top.
 * When a group is shown, a slim grey column next to each one shows the share for everyone, to compare.
 */
function columns(sum, company, reach) {
  const top = Math.max(...COLUMNS.map((g) => pct(sum.dist[g], sum.n)), ...(company ? COLUMNS.map((g) => pct(company.dist[g], company.n)) : []), 1);
  const scale = Math.min(100, Math.ceil(top / 10) * 10 + 10); // a little headroom above the tallest
  return `<div class="st-cols" style="--scale:${scale}">
    ${COLUMNS.map((g) => {
      const v = pct(sum.dist[g], sum.n);
      const c = company ? pct(company.dist[g], company.n) : null;
      if (g === 'A_PLAYER' && reach === 'never') {
        return `<div class="st-col st-col-off" data-grade="${g}" title="A-Player cannot be reached at this seniority">
          <div class="st-col-area"><div class="st-col-blocked"><span>not reachable<br>at this level</span></div></div>
          <div class="st-col-name" style="color:${COLORS[g]}">${NAMES[g]}</div>
          <div class="st-col-means">the expected level is already the highest (5) in too many areas</div>
        </div>`;
      }
      return `<div class="st-col" data-grade="${g}" title="${NAMES[g]}: ${sum.dist[g]} of ${sum.n} (${v}%)${c != null ? ` · everyone: ${c}%` : ''}">
        <div class="st-col-area">
          <div class="st-col-bar" style="height:${(v / scale) * 100}%;background:${COLORS[g]}">
            <span class="st-col-label"><strong>${sum.dist[g]}</strong> <span>${v}%</span></span>
          </div>
          ${c != null ? `<div class="st-col-ghost" style="height:${(c / scale) * 100}%" title="Everyone: ${c}%"></div>` : ''}
        </div>
        <div class="st-col-name" style="color:${COLORS[g]}">${NAMES[g]}</div>
        <div class="st-col-means">${MEANS[g]}</div>
        ${c != null ? `<div class="st-col-every">everyone: ${c}%</div>` : ''}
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

function detail(title, people, data, company, reach) {
  const sum = summarise(people);
  const note = reach === 'never'
    ? `<p class="st-reach-note">⚠️ At ${esc(title)} level nobody can be an A-Player: it needs two areas rated a level above the expected one, and here the expected level is already the highest (5) in too many areas. Compare seniorities on <strong>meet the bar</strong>.</p>`
    : reach === 'hard'
      ? `<p class="st-reach-note">ℹ️ At ${esc(title)} level A-Player is hard to reach: it needs several ratings of 5 (Exceptional), because the expected level is already high. Compare seniorities on <strong>meet the bar</strong>.</p>`
      : '';
  return `<div class="st-detail">
    <div class="st-detail-chart">
      <h4>${esc(title)}</h4>
      <p class="muted small">${sum.n} completed review${sum.n === 1 ? '' : 's'} · <strong>${pct(sum.meet, sum.n)}%</strong> meet or exceed the bar${company ? ` <span class="muted">(everyone: ${pct(company.meet, company.n)}%)</span>` : ''}</p>
      ${note}
      ${columns(sum, company, reach)}
      ${company ? `<p class="st-key small"><span class="st-dot" style="background:#5b6472"></span>${esc(title)} <span class="st-dot" style="background:#d5dbe3;margin-left:10px"></span>everyone, for comparison</p>` : ''}
    </div>
    <div class="st-detail-dims">${dimBars(people, data.dimLabels)}</div>
  </div>`;
}

function render(root, data) {
  const out = root.querySelector('[data-stats-out]');
  for (const b of root.querySelectorAll('[data-by]')) b.classList.toggle('on', b.dataset.by === state.by);
  if (state.by === 'all') {
    out.innerHTML = detail('Everyone', data.people, data, null);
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
    const tone = state.by === 'manager' && data.managerTone[name] ? TONE[data.managerTone[name]] : null;
    const meet = state.by === 'seniority' && n ? ` <span class="st-pick-meet">${pct(summarise(groups.get(name)).meet, n)}% meet the bar</span>` : '';
    return `<button type="button" class="st-pick${name === state.pick ? ' on' : ''}" data-pick="${esc(name)}" ${n ? '' : 'disabled'}>
      ${esc(name)} <span class="st-pick-n">${n}/${data.totals[state.by][name]}</span>${meet}${tone ? ` <span class="st-tone ${tone[1]}">${tone[0]}</span>` : ''}</button>`;
  }).join('');
  const hint = state.by === 'seniority'
    ? '<p class="muted small">The expected level rises with seniority, so A-Player gets harder to reach (and is impossible for some levels). To compare seniorities fairly, look at <strong>meet the bar</strong>: everyone measured against their own level.</p>'
    : state.by === 'manager'
    ? '<p class="muted small">Useful for calibration: the tag compares each manager\'s ratings with everyone else\'s. A manager who rates much higher or lower than the others may be more generous or stricter.</p>' : '';
  const reach = state.by === 'seniority' ? data.aPlayerReach?.[state.pick] : null;
  const picked = state.pick ? detail(state.pick, groups.get(state.pick), data, summarise(data.people), reach) : '';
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
