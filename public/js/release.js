// "Release" buttons (dashboard and review page) open one confirmation window before anything is sent.
const dialog = document.getElementById('release-dialog');
if (dialog) {
  const form = dialog.querySelector('[data-release-form]');
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-release]');
    if (!btn) return;
    e.preventDefault();
    const name = btn.dataset.name || '';
    form.action = `/hr/reviews/${btn.dataset.release}/release`;
    form.elements.back.value = btn.dataset.back || '';
    form.elements.view.value = btn.dataset.view || '';
    dialog.querySelector('[data-release-name]').textContent = name;
    dialog.querySelector('[data-release-first]').textContent = name.split(' ')[0];
    dialog.showModal();
  });
  dialog.querySelector('[data-release-cancel]').addEventListener('click', () => dialog.close());
  // Clicking the dimmed background also cancels.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}
