import {
  BRAND_COLORS,
  BRAND_MASTER_COMPOUND,
  BRAND_WORDMARK_COMPOUND,
  BRAND_LOCKUP_SPECS,
} from '../src/components/brand/tokens.ts';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderBrandLockupSvg(height = 28) {
  const spec = BRAND_LOCKUP_SPECS.compact;
  const width = ((height * spec.width) / spec.height).toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" width="${width}" height="${height}" fill="none" role="img" aria-label="Framely"><g transform="${spec.symbolTransform}"><path d="${BRAND_MASTER_COMPOUND}" fill="${BRAND_COLORS.periwinkle}"/></g><g transform="${spec.wordmarkTransform}"><path d="${BRAND_WORDMARK_COMPOUND}" fill="${BRAND_COLORS.porcelain}" fill-rule="nonzero"/></g></svg>`;
}

const NAV_LINKS = [
  { href: '/#features', label: 'Features' },
  { href: '/screen-recorder/', label: 'Recorder' },
  { href: '/video-editor/', label: 'Studio' },
  { href: '/docs/', label: 'Docs' },
  { href: '/compatibility/', label: 'Compatibility' },
  { href: '/privacy/', label: 'Privacy' },
];

export function renderPublicHeader(activeHref, ctaHref = '/?intent=record', ctaLabel = 'Open Framely') {
  const desktopLinks = NAV_LINKS.map((item) => {
    const current = item.href === activeHref ? ' aria-current="page"' : '';
    return `<a href="${item.href}"${current}>${escapeHtml(item.label)}</a>`;
  }).join('\n          ');

  const mobileLinks = [
    ...NAV_LINKS,
    { href: '/tools/', label: 'Studio Tools' },
    { href: '/loom-alternative/', label: 'Loom Alternative' },
    { href: '/screen-studio-alternative/', label: 'Screen Studio Alternative' },
  ]
    .map((item) => {
      const current = item.href === activeHref ? ' aria-current="page"' : '';
      return `<a href="${item.href}"${current}>${escapeHtml(item.label)}</a>`;
    })
    .join('\n            ');

  return `<header class="site-header">
      <div class="header-inner">
        <a class="brand-link" href="/" aria-label="Framely home">
          ${renderBrandLockupSvg(28)}
        </a>
        <nav class="top-nav" aria-label="Primary navigation">
          ${desktopLinks}
        </nav>
        <div class="header-actions">
          <button class="site-theme" type="button" aria-label="Switch to dark mode" hidden>
            <svg class="theme-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20.9 13.35A9 9 0 1 1 10.65 3.1a7 7 0 0 0 10.25 10.25Z"/></svg>
            <svg class="theme-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></svg>
          </button>
          <a class="cta-link" href="${escapeHtml(ctaHref)}">${escapeHtml(ctaLabel)}</a>
          <details class="mobile-nav">
            <summary aria-label="Open navigation menu">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <line x1="4" y1="7" x2="20" y2="7"/>
                <line x1="4" y1="12" x2="20" y2="12"/>
                <line x1="4" y1="17" x2="20" y2="17"/>
              </svg>
            </summary>
            <nav class="mobile-drawer" aria-label="Mobile navigation">
              ${mobileLinks}
            </nav>
          </details>
        </div>
      </div>
    </header>`;
}

export function renderPublicFooter() {
  return `<footer class="site-footer">
      <div class="footer-inner">
        <div class="footer-grid">
          <div>
            <a class="brand-link" href="/" aria-label="Framely home">
              ${renderBrandLockupSvg(26)}
            </a>
            <p class="footer-note">Your videos stay on your device.</p>
          </div>
          <nav class="footer-links" aria-label="Footer">
            <a href="/privacy/">Privacy</a>
            <a href="/docs/">Documentation</a>
            <a href="/for-developers/">For developers</a>
            <a href="https://github.com/Rhythm-Sanghi/Framely">GitHub</a>
          </nav>
        </div>
        <details class="footer-resources">
          <summary>Resources</summary>
          <div class="footer-cols">
            <div class="footer-col">
              <h3>Product</h3>
              <ul>
                <li><a href="/screen-recorder/">Screen Recorder</a></li>
                <li><a href="/video-editor/">Video Editor</a></li>
                <li><a href="/webcam-recorder/">Webcam Recorder</a></li>
                <li><a href="/auto-captions/">Auto Captions</a></li>
                <li><a href="/audio-cleanup/">Audio Cleanup</a></li>
                <li><a href="/auto-zoom/">Auto Zoom</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <h3>Workflows</h3>
              <ul>
                <li><a href="/for-developers/">For Developers</a></li>
                <li><a href="/for-educators/">For Educators</a></li>
                <li><a href="/for-creators/">For Creators</a></li>
                <li><a href="/loom-alternative/">Loom Alternative</a></li>
                <li><a href="/screen-studio-alternative/">Screen Studio Alternative</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <h3>Resources</h3>
              <ul>
                <li><a href="/docs/">User Guide</a></li>
                <li><a href="/tools/">Studio Tools</a></li>
                <li><a href="/compatibility/">Compatibility</a></li>
                <li><a href="/privacy/">Privacy &amp; Storage</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <h3>Open Source</h3>
              <ul>
                <li><a href="https://github.com/Rhythm-Sanghi/Framely" target="_blank" rel="noreferrer">GitHub</a></li>
                <li><a href="https://github.com/Rhythm-Sanghi/Framely/releases" target="_blank" rel="noreferrer">Releases</a></li>
                <li><a href="https://github.com/Rhythm-Sanghi/Framely/issues/new/choose" target="_blank" rel="noreferrer">Report an issue</a></li>
                <li><a href="https://github.com/Rhythm-Sanghi/Framely/blob/main/LICENSE" target="_blank" rel="noreferrer">MIT License</a></li>
              </ul>
            </div>
          </div>
        <div class="footer-bottom">
          <span>framely.works &middot; Free, ad-free, MIT open source</span>
          <div class="footer-socials" aria-label="Official social channels">
            <a href="https://x.com/framelyworks" target="_blank" rel="noreferrer">X</a>
            <a href="https://bsky.app/profile/framely.bsky.social" target="_blank" rel="noreferrer">Bluesky</a>
            <a href="https://youtube.com/@framelyworks" target="_blank" rel="noreferrer">YouTube</a>
            <a href="https://instagram.com/framelyworks" target="_blank" rel="noreferrer">Instagram</a>
            <a href="https://www.threads.com/@framelyworks" target="_blank" rel="noreferrer">Threads</a>
            <a href="https://reddit.com/user/framelyworks/" target="_blank" rel="noreferrer">Reddit</a>
          </div>
        </div>
        </details>
      </div>
    </footer>
    <script src="/site-nav.js" defer></script>`;
}
