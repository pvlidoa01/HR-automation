// Statistics for the dashboard's "Statistics" panel (HR and the CEO). Grades only count once a
// review is completed (or released); the viewer's own review is never included.
import { DIMENSIONS } from './shared/framework.js';
import { GRADE_ORDER } from './shared/grade-scale.js';

const emptyDist = () => Object.fromEntries(GRADE_ORDER.map((g) => [g, 0]));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Average gap to the bar over the nine dimensions of one review. */
const reviewGap = (r) => mean(DIMENSIONS.map((d) => r.grades.dimensions[d.key]?.diff).filter((x) => typeof x === 'number'));

function group(rows, done, keyOf) {
  const map = new Map();
  for (const r of rows) {
    const k = keyOf(r) || '—';
    if (!map.has(k)) map.set(k, { name: k, total: 0, done: 0, dist: emptyDist(), gaps: [] });
    map.get(k).total += 1;
  }
  for (const r of done) {
    const g = map.get(keyOf(r) || '—');
    g.done += 1;
    g.dist[r.grades.overall] += 1;
    const gap = reviewGap(r);
    if (gap != null) g.gaps.push(gap);
  }
  return [...map.values()].map((g) => ({
    ...g,
    gap: mean(g.gaps),
    meet: g.dist.A_PLAYER + g.dist.ABOVE_BAR, // at or above the bar overall
  }));
}

/**
 * @param {Array} rows review rows of one cycle (from listReviews, with grades and stage)
 * @param {number} viewerId
 * @param {object} talentBar the cycle's expected level per seniority and dimension
 */
export function cycleStats(rows, viewerId, talentBar = {}) {
  const all = rows.filter((r) => r.employee_id !== viewerId);
  const done = all.filter((r) => ['closed', 'released'].includes(r.stage) && r.grades.overall);
  const dist = emptyDist();
  for (const r of done) dist[r.grades.overall] += 1;

  // Ratings against the Talent Bar, per dimension (the three personal skills together).
  const dimGroups = [
    ...DIMENSIONS.filter((d) => !d.key.startsWith('skill')).map((d) => ({ label: d.label, keys: [d.key] })),
    { label: 'Personal skills (1–3)', keys: ['skill1', 'skill2', 'skill3'] },
  ];
  const dims = dimGroups.map(({ label, keys }) => {
    const xs = done.flatMap((r) => keys.map((k) => r.grades.dimensions[k]).filter((x) => typeof x?.diff === 'number'));
    return {
      label,
      rating: mean(xs.map((x) => x.rating)),
      gap: mean(xs.map((x) => x.diff)),
      below: xs.filter((x) => x.diff < 0).length,
      atOrAbove: xs.filter((x) => x.diff >= 0).length,
      n: xs.length,
    };
  });
  // Ranked by the share of ratings at or above the bar.
  const share = (d) => (d.n ? d.atOrAbove / d.n : null);
  const ranked = dims.filter((d) => d.n).sort((a, b) => share(b) - share(a) || b.gap - a.gap);
  const belowSomewhere = done.filter((r) => Object.values(r.grades.areas).includes('UNDERPERFORMER') || Object.values(r.grades.areas).includes('VALUES_CONCERN')).length;

  // Calibration: how each manager's ratings compare with everyone else's (average distance from
  // the bar, compared with the company's). Only said when the manager has at least 2 completed.
  const companyGap = mean(done.map(reviewGap).filter((x) => x != null));
  const byManager = group(all, done, (r) => r.reviewer_name).filter((g) => g.done).map((g) => {
    const d = g.gap == null || companyGap == null ? null : g.gap - companyGap;
    const tone = g.done < 2 || d == null ? 'few' : d > 0.3 ? 'higher' : d < -0.3 ? 'lower' : 'inline';
    return { ...g, tone };
  });
  // Compact rows for the interactive explorer (grades and, per dimension group, at/above the bar).
  const people = done.map((r) => ({
    department: r.department || '—',
    seniority: r.seniority || '—',
    manager: r.reviewer_name || '—',
    grade: r.grades.overall,
    canA: null, // filled in below, once we know which seniorities can reach A-Player
    dims: dimGroups.map(({ keys }) => {
      const xs = keys.map((k) => r.grades.dimensions[k]).filter((x) => typeof x?.diff === 'number');
      return [xs.filter((x) => x.diff >= 0).length, xs.length];
    }),
  }));
  // Can each seniority reach A-Player at all? An area needs all three ratings at least one level
  // above the expected one (impossible where 5 is expected); A-Player needs two such areas.
  const bar = talentBar || {};
  const AREAS = { culture: ['radical_transparency', 'impact', 'ownership'], deliverables: ['complexity', 'quality', 'speed'], skills: ['skill1', 'skill2', 'skill3'] };
  const aPlayerReach = {};
  for (const [sen, exp] of Object.entries(bar)) {
    const fivesNeeded = Object.values(AREAS)
      .map((keys) => (keys.some((k) => exp[k] >= 5) ? Infinity : keys.filter((k) => exp[k] + 1 >= 5).length))
      .sort((a, b) => a - b);
    const best = fivesNeeded[0] + fivesNeeded[1];
    aPlayerReach[sen] = best === Infinity ? 'never' : best >= 3 ? 'hard' : 'yes';
  }
  for (const p of people) p.canA = aPlayerReach[p.seniority] !== 'never';
  const aBase = people.filter((p) => p.canA).length;
  const result = {
    aPlayerReach,
    people,
    dimLabels: dimGroups.map((d) => d.label),
    totals: {
      department: Object.fromEntries(group(all, [], (r) => r.department).map((g) => [g.name, g.total])),
      seniority: Object.fromEntries(group(all, [], (r) => r.seniority).map((g) => [g.name, g.total])),
      manager: Object.fromEntries(group(all, [], (r) => r.reviewer_name).map((g) => [g.name, g.total])),
    },
    total: all.length,
    done: done.length,
    dist,
    highlights: {
      aPlayers: dist.A_PLAYER,
      aBase,
      meet: dist.A_PLAYER + dist.ABOVE_BAR,
      belowSomewhere,
      strongest: ranked[0] || null,
      weakest: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    },
    dims,
    byDepartment: group(all, done, (r) => r.department).sort((a, b) => a.name.localeCompare(b.name)),
    bySeniority: group(all, done, (r) => r.seniority)
      .sort((a, b) => ['Junior', 'Mid', 'Senior', 'Lead', 'Head', 'VP'].indexOf(a.name) - ['Junior', 'Mid', 'Senior', 'Lead', 'Head', 'VP'].indexOf(b.name)),
    byManager: byManager.sort((a, b) => (b.gap ?? -9) - (a.gap ?? -9)),
  };
  return result;
}
