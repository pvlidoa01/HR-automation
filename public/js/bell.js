// Closes the bell's list when clicking elsewhere or pressing Escape.
document.addEventListener('click', (e) => {
  document.querySelectorAll('details[data-bell][open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('details[data-bell][open]').forEach((d) => { d.open = false; });
});
