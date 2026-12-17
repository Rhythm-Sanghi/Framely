import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const HANDOFF_BASE =
  process.env.FRAMELY_HANDOFF_DIR ||
  path.join(os.tmpdir(), 'framely-playwright-evidence', 'phase8-handoff');
const SHOT_DIR = path.join(HANDOFF_BASE, 'screenshots-phase8');

const ALL_STATIC_PATHS = [
  '/screen-recorder/',
  '/video-editor/',
  '/webcam-recorder/',
  '/auto-captions/',
  '/audio-cleanup/',
  '/auto-zoom/',
  '/for-developers/',
  '/for-educators/',
  '/for-creators/',
  '/loom-alternative/',
  '/screen-studio-alternative/',
  '/docs/',
  '/tools/',
  '/compatibility/',
  '/privacy/',
];

const EVIDENCE_PAGES = [
  { path: '/', slug: 'homepage', widths: [320, 390, 768, 1024, 1440, 1920] },
  { path: '/screen-recorder/', slug: 'screen-recorder', widths: [390, 1440] },
  { path: '/video-editor/', slug: 'video-editor', widths: [390, 1440] },
  { path: '/auto-captions/', slug: 'auto-captions', widths: [1440] },
  { path: '/for-developers/', slug: 'for-developers', widths: [1440] },
  { path: '/loom-alternative/', slug: 'loom-alternative', widths: [390, 1440] },
  { path: '/screen-studio-alternative/', slug: 'screen-studio-alternative', widths: [1440] },
  { path: '/docs/', slug: 'docs', widths: [390, 1440] },
  { path: '/compatibility/', slug: 'compatibility', widths: [1440] },
  { path: '/privacy/', slug: 'privacy', widths: [1440] },
];

test.describe('Phase 8: SEO, Static Pages, Internal Links, A11y & Zero-Studio-JS Isolation', () => {
  test('1. Static marketing pages load zero Studio JS, validate JSON-LD, check all internal links, and support offline reload', async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    test.setTimeout(120_000);
    const checkedLinks = new Set<string>();
    const brokenLinks: string[] = [];
    const loadedScriptsByPage: Record<string, string[]> = {};

    for (const p of ALL_STATIC_PATHS) {
      const scripts: string[] = [];
      const onReq = (req: { url: () => string; resourceType: () => string }) => {
        if (req.resourceType() === 'script') scripts.push(req.url());
      };
      page.on('request', onReq);
      const res = await page.goto(`${baseURL}${p}`, { waitUntil: 'domcontentloaded' });
      page.off('request', onReq);
      loadedScriptsByPage[p] = scripts;

      expect(res?.status(), `${p} did not return 200`).toBe(200);
      // Zero Studio JS bundles may load on static marketing/docs pages
      expect(
        scripts.some((s) => /\/assets\/(index|EditorWorkspace|RecordingStudio|ExportModal)-/i.test(s)),
        `${p} unexpectedly loaded Studio JS: ${scripts.join(', ')}`
      ).toBe(false);

      // Verify single H1 + valid JSON-LD without fabricated ratings/reviews + skip-link
      const audit = await page.evaluate(() => {
        const h1s = document.querySelectorAll('h1').length;
        const skip = document.querySelector('a.skip-link')?.getAttribute('href') ?? '';
        const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
          (n) => n.textContent ?? ''
        );
        const internalHrefs = Array.from(document.querySelectorAll('a[href]'))
          .map((a) => a.getAttribute('href') ?? '')
          .filter((h) => h.startsWith('/'));
        return { h1s, skip, ld, internalHrefs };
      });

      expect(audit.h1s, `${p} must have exactly 1 H1`).toBe(1);
      expect(audit.skip).toBe('#main');
      expect(audit.ld.length).toBeGreaterThanOrEqual(1);
      for (const raw of audit.ld) {
        expect(() => JSON.parse(raw)).not.toThrow();
        expect(raw).not.toMatch(/aggregateRating|reviewCount|ratingValue/i);
      }

      for (const href of audit.internalHrefs) {
        const pathOnly = href.split('#')[0] || '/';
        if (!checkedLinks.has(pathOnly)) {
          checkedLinks.add(pathOnly);
          const linkRes = await page.request.get(`${baseURL}${pathOnly}`);
          if (linkRes.status() !== 200) {
            brokenLinks.push(`${p} -> ${href} (${linkRes.status()})`);
          }
        }
      }
    }

    expect(brokenLinks).toEqual([]);

    // Offline reload check on newly added canonical marketing page (Chromium)
    if (browserName === 'chromium') {
      await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => navigator.serviceWorker?.ready);
      await page.goto(`${baseURL}/screen-recorder/`, { waitUntil: 'networkidle' });
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Free Browser Screen Recorder/i);
      await context.setOffline(false);
    }
  });

  test('2. Responsive reflow across 320..1920 widths & Phase 8 visual contact sheet evidence', async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Screenshot capture & multi-width reflow matrix runs in Chromium');
    test.setTimeout(120_000);

    const capture = process.env.CAPTURE_PHASE8_EVIDENCE === '1';
    if (capture) {
      await fs.mkdir(SHOT_DIR, { recursive: true });
    }
    const capturedFiles: { file: string; label: string }[] = [];

    for (const item of EVIDENCE_PAGES) {
      await page.goto(`${baseURL}${item.path}`, { waitUntil: 'domcontentloaded' });
      for (const w of item.widths) {
        const h = w <= 390 ? 844 : w === 768 ? 1024 : w === 1920 ? 1080 : 900;
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(100);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `${item.path} overflowed at ${w}px`).toBeLessThanOrEqual(2);

        if (capture) {
          const filename = `${item.slug}-${w}.png`;
          await page.screenshot({ path: path.join(SHOT_DIR, filename), fullPage: false });
          capturedFiles.push({ file: filename, label: `${item.path} (${w}px)` });
        }
      }
    }

    if (capture && capturedFiles.length > 0) {
      const sheetHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Phase 8 Visual Evidence Index</title><style>body{background:#0c0c0e;color:#f7f7f5;font-family:system-ui,sans-serif;padding:24px}h1{font-size:20px;margin:0 0 16px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px}.card{border:1px solid #2a2a32;border-radius:10px;padding:12px;background:#141418}img{width:100%;height:auto;border-radius:6px;display:block}p{margin:8px 0 0;font-size:13px;color:#a8a8b3}</style></head><body><h1>Framely Phase 8 Public Pages Visual Contact Sheet</h1><div class="grid">${capturedFiles
        .map((c) => `<div class="card"><img src="./${c.file}" alt="${c.label}"><p>${c.label}</p></div>`)
        .join('')}</div></body></html>`;
      await fs.writeFile(path.join(SHOT_DIR, 'contact-sheet.html'), sheetHtml, 'utf8');
    }
  });
});
