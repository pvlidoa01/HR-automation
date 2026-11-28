// How a grade is drawn: four small bars from Values Concern to A-Player with the grade's bar filled,
// and the name with an icon underneath. Shared by the server (EJS) and the review form (browser).
export const GRADE_ORDER = ['VALUES_CONCERN', 'UNDERPERFORMER', 'ABOVE_BAR', 'A_PLAYER'];

export const GRADE_ICONS = {
  A_PLAYER: '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor"/>',
  ABOVE_BAR: '<path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  UNDERPERFORMER: '<path d="M12 5v12M6.5 11.5L12 17l5.5-5.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  VALUES_CONCERN: '<path d="M12 3.5L22 20H2z" fill="currentColor"/><path d="M12 9.5v4.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.9" r="1.2" fill="#fff"/>',
};

/** Inner HTML of a grade (labels are fixed strings, so this is safe to insert). */
export function gradeScaleInner(code, label) {
  const bars = GRADE_ORDER.map((g) => `<span class="s${g === code ? ' on' : ''}"></span>`).join('');
  const icon = GRADE_ICONS[code] ? `<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">${GRADE_ICONS[code]}</svg>` : '';
  return `<span class="gscale-bars" aria-hidden="true">${bars}</span><span class="gscale-label">${icon}${label}</span>`;
}
