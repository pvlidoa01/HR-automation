// Dashboard → Statistics: pie charts of the overall grades for everyone, or for each department,
// seniority or manager. Click a pie to see that group in detail (grades + meeting the bar per
// dimension). The data comes from the JSON block the server writes in the page.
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

/** A pie (donut) of the grade mix, with "% meet the bar" in the middle. */
function pie(sum, size) {
  const r = 15.915; // circumference 100, so lengths are percentages
  let offset = 25; // start at 12 o'clock
  const gap = sum.n > 1 ? 0.6 : 0;
  const slices = ORDER.filter((g) => sum.dist[g]).map((g) => {
    const share = (sum.dist[g] / sum.n) * 100;
    const len = Math.max(share - (ORDER.filter((x) => sum.dist[x]).length > 1 ? gap : 0), 0.01);
    const el = `<circle class="st-slice" data-grade="${g}" r="${r}" cx="21" cy="21" fill="none" stroke="${COLORS[g]}" stroke-width="7"
      stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}">
      <title>${NAMES[g]}: ${sum.dist[g]} of ${sum.n} (${pct(sum.dist[g], sum.n)}%)</title></circle>`;
    offset -= share;
    return el;
  }).join('');
  return `<svg class="st-pie" viewBox="0 0 42 42" width="${size}" height="${size}" role="img"
      aria-label="${ORDER.map((g) => `${NAMES[g]} ${sum.dist[g]}`).join(', ')}">
    <circle r="${r}" cx="21" cy="21" fill="none" stroke="#eef0f3" stroke-width="7"/>${slices}
    <text x="21" y="20.5" text-anchor="middle" class="st-pie-big">${pct(sum.meet, sum.n)}%</text>
    <text x="21" y="26" text-anchor="middle" class="st-pie-small">meet the bar</text>
  </svg>`;
}

function legend(sum) {
  return `<ul class="st-pie-legend">${ORDER.map((g) => `
    <li data-grade="${g}"><span class="st-dot" style="background:${COLORS[g]}"></span>
      <span class="st-lg-name"><strong>${NAMES[g]}</strong><small>${MEANS[g]}</small></span>
      <span class="st-lg-n"><strong>${sum.dist[g]}</strong> <span class="muted">${pct(sum.dist[g], sum.n)}%</span></span></li>`).join('')}
  </ul>`;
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

function detail(title, people, data, extra = '') {
  const sum = summarise(people);
  return `<div class="st-detail">
    <div class="st-detail-pie">
      <h4>${esc(title)} ${extra}</h4>
      <p class="muted small">${sum.n} completed review${sum.n === 1 ? '' : 's'}</p>
      <div class="st-pie-wrap">${pie(sum, 190)}${legend(sum)}</div>
    </div>
    <div class="st-detail-dims">${dimBars(people, data.dimLabels)}</div>
  </div>`;
}

function render(root, data) {
  const out = root.querySelector('[data-stats-out]');
  for (const b of root.querySelectorAll('[data-by]')) b.classList.toggle('on', b.dataset.by === state.by);
  if (state.by === 'all') {
    out.innerHTML = detail('Everyone', data.people, data);
    return;
  }
  const groups = new Map();
  for (const name of Object.keys(data.totals[state.by])) groups.set(name, []);
  for (const p of data.people) groups.get(p[state.by])?.push(p);
  let names = [...groups.keys()];
  names.sort(state.by === 'seniority'
    ? (a, b) => SENIORITY.indexOf(a) - SENIORITY.indexOf(b)
    : (a, b) => a.localeCompare(b));
  if (!names.includes(state.pick)) state.pick = names.find((n) => groups.get(n).length) || null;
  const cards = names.map((name) => {
    const people = groups.get(name);
    const sum = summarise(people);
    const tone = state.by === 'manager' && data.managerTone[name] ? TONE[data.managerTone[name]] : null;
    return `<button type="button" class="st-card${name === state.pick ? ' on' : ''}" data-pick="${esc(name)}" ${sum.n ? '' : 'disabled'}>
      <span class="st-card-name">${esc(name)}</span>
      ${sum.n ? pie(sum, 96) : '<span class="st-card-empty">none completed yet</span>'}
      <span class="st-card-n muted">${sum.n} of ${data.totals[state.by][name]} completed</span>
      ${tone ? `<span class="st-tone ${tone[1]}">${tone[0]}</span>` : ''}
    </button>`;
  }).join('');
  const hint = state.by === 'manager'
    ? '<p class="muted small">Useful for calibration: the tag compares each manager\'s ratings with everyone else\'s. A manager who rates much higher or lower than the others may be more generous or stricter.</p>' : '';
  const picked = state.pick ? detail(state.pick, groups.get(state.pick), data) : '';
  out.innerHTML = `${hint}<p class="muted small">Click a chart to see it in detail.</p><div class="st-cards">${cards}</div>${picked}`;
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
  // Hovering a legend line or a slice highlights that grade in the big pie.
  root.addEventListener('mouseover', (e) => {
    const g = e.target.closest('[data-grade]')?.dataset.grade;
    for (const el of root.querySelectorAll('.st-detail [data-grade]')) el.classList.toggle('dim', !!g && el.dataset.grade !== g);
  });
  root.addEventListener('mouseleave', () => root.querySelectorAll('.dim').forEach((el) => el.classList.remove('dim')), true);
}

init();
// The dashboard refreshes itself every minute: draw again with the same choice.
document.addEventListener('dashboard:refreshed', init);
