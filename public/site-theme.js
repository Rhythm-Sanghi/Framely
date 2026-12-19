(() => {
  const key = 'framely.homeTheme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  const syncChoice = () => {
    try { choice = localStorage.getItem(key); } catch { /* Use the system preference. */ }
  };
  const render = () => {
    const dark = choice === 'dark' || (choice !== 'light' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#101014' : '#faf9f6';
    const button = document.querySelector('.site-theme');
    if (!button) return;
    button.hidden = false;
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  };
  syncChoice();
  render();
  system.addEventListener('change', render);
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    syncChoice();
    render();
  });
  document.addEventListener('DOMContentLoaded', () => {
    render();
    document.querySelector('.site-theme')?.addEventListener('click', () => {
      choice = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, choice); } catch { /* Session only. */ }
      render();
    });
  });
})();
