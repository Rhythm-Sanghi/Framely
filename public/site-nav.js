(() => {
  const menu = document.querySelector('details.mobile-nav');
  if (menu) {
    const summary = menu.querySelector('summary');
    const closeMenu = (restoreFocus) => {
      if (!menu.open) return;
      menu.open = false;
      if (restoreFocus && summary instanceof HTMLElement) summary.focus();
    };
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.open) {
        e.preventDefault();
        closeMenu(true);
      }
    });
    document.addEventListener('click', (e) => {
      if (menu.open && e.target instanceof Node && !menu.contains(e.target)) {
        closeMenu(false);
      }
    });
    for (const link of menu.querySelectorAll('a')) {
      link.addEventListener('click', () => closeMenu(false));
    }
  }

  const toc = document.querySelector('details.mobile-toc');
  if (toc) {
    const mq = window.matchMedia('(min-width: 900px)');
    const syncToc = () => {
      toc.open = mq.matches;
    };
    syncToc();
    mq.addEventListener('change', syncToc);
  }

  for (const stage of document.querySelectorAll('.media-stage-body[data-video-src]')) {
    const btn = stage.querySelector('.media-play-pill');
    if (!btn) continue;
    btn.addEventListener('click', () => {
      const src = stage.getAttribute('data-video-src');
      if (!src) return;
      const video = document.createElement('video');
      video.controls = true;
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.width = 1280;
      video.height = 720;
      const poster = stage.getAttribute('data-video-poster');
      if (poster) video.poster = poster;
      const label = stage.getAttribute('data-video-label');
      if (label) video.setAttribute('aria-label', label);
      video.src = src;
      stage.replaceChildren(video);
      void video.play().catch(() => undefined);
    });
  }
})();
