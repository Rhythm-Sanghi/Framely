import { expect, test } from '@playwright/test';

const PUBLIC_VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 568 },
  { name: 'mobile-375', width: 375, height: 667 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-430', width: 430, height: 932 },
  { name: 'mobile-landscape', width: 667, height: 375 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'tablet-820', width: 820, height: 1180 },
  { name: 'tablet-900', width: 900, height: 1200 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'laptop-1280', width: 1280, height: 720 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

const STATIC_PUBLIC_ROUTES = [
  { path: '/screen-recorder/', canonical: 'https://framely.works/screen-recorder/', expectedHeading: /Record your screen\. Keep it yours\./i },
  { path: '/video-editor/', canonical: 'https://framely.works/video-editor/', expectedHeading: /Make every edit count\./i },
  { path: '/webcam-recorder/', canonical: 'https://framely.works/webcam-recorder/', expectedHeading: /Look natural on camera beside your work\./i },
  { path: '/auto-captions/', canonical: 'https://framely.works/auto-captions/', expectedHeading: /Give every word a caption\./i },
  { path: '/audio-cleanup/', canonical: 'https://framely.works/audio-cleanup/', expectedHeading: /Clear speech without a sound booth\./i },
  { path: '/auto-zoom/', canonical: 'https://framely.works/auto-zoom/', expectedHeading: /Guide attention right to the click\./i },
  { path: '/for-developers/', canonical: 'https://framely.works/for-developers/', expectedHeading: /Record bug repros without leaking secrets\./i },
  { path: '/for-educators/', canonical: 'https://framely.works/for-educators/', expectedHeading: /Teach clearly/i },
  { path: '/for-creators/', canonical: 'https://framely.works/for-creators/', expectedHeading: /One edit\. Ready for desktop and vertical feeds\./i },
  { path: '/loom-alternative/', canonical: 'https://framely.works/loom-alternative/', expectedHeading: /Framely as a free, local-first Loom alternative\./i },
  { path: '/screen-studio-alternative/', canonical: 'https://framely.works/screen-studio-alternative/', expectedHeading: /Framely vs\. Screen Studio for product demos\./i },
  { path: '/docs/', canonical: 'https://framely.works/docs/', expectedHeading: /Framely documentation/i },
  { path: '/tools/', canonical: 'https://framely.works/tools/', expectedHeading: /Framely Tools/i },
  { path: '/compatibility/', canonical: 'https://framely.works/compatibility/', expectedHeading: /Browser Compatibility/i },
  { path: '/privacy/', canonical: 'https://framely.works/privacy/', expectedHeading: /Privacy and local storage/i },
];

test.describe('Phase 5: Marketing, SEO, Docs, Metadata & Public Route Verification', () => {
  test('homepage and static public routes publish unique metadata, valid canonicals, JSON-LD, sitemap, and robots without soft 404s', async ({
    page,
    baseURL,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(baseURL!, { waitUntil: 'networkidle' });

    // Homepage canonical, title, description, and absolute OG/Twitter URLs
    const homeMeta = await page.evaluate(() => ({
      title: document.title,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
      description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
      ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
      twitterImage: document.querySelector('meta[name="twitter:image"]')?.getAttribute('content') ?? '',
      ogUrl: document.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '',
      jsonLdRaw: document.querySelector('script[type="application/ld+json"]')?.textContent ?? '',
    }));

    expect(homeMeta.title).toContain('Framely');
    expect(homeMeta.canonical).toBe('https://framely.works/');
    expect(homeMeta.description.length).toBeGreaterThan(60);
    expect(homeMeta.ogUrl).toBe('https://framely.works/');
    expect(homeMeta.ogImage).toMatch(/^https:\/\/framely\.works\/og-image\.png$/);
    expect(homeMeta.twitterImage).toMatch(/^https:\/\/framely\.works\/og-image\.png$/);

    const jsonLd = JSON.parse(homeMeta.jsonLdRaw);
    expect(JSON.stringify(jsonLd)).not.toMatch(/aggregateRating|reviewCount|ratingValue/i);

    // Robots and sitemap validation
    const robotsRes = await page.request.get(`${baseURL}/robots.txt`);
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain('Sitemap: https://framely.works/sitemap.xml');
    expect(robotsTxt).not.toMatch(/Disallow:\s*\/\s*$/m);

    const sitemapRes = await page.request.get(`${baseURL}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    const locs = Array.from(sitemapXml.matchAll(/<loc>(.*?)<\/loc>/g)).map((m) => m[1]);
    expect(locs).toEqual([
      'https://framely.works/',
      'https://framely.works/screen-recorder/',
      'https://framely.works/video-editor/',
      'https://framely.works/webcam-recorder/',
      'https://framely.works/auto-captions/',
      'https://framely.works/audio-cleanup/',
      'https://framely.works/auto-zoom/',
      'https://framely.works/for-developers/',
      'https://framely.works/for-educators/',
      'https://framely.works/for-creators/',
      'https://framely.works/loom-alternative/',
      'https://framely.works/screen-studio-alternative/',
      'https://framely.works/docs/',
      'https://framely.works/tools/',
      'https://framely.works/compatibility/',
      'https://framely.works/privacy/',
    ]);

    // Verify each public route resolves with HTTP 200, unique title/description, matching canonical, and zero runtime errors
    const seenTitles = new Set<string>([homeMeta.title]);
    const seenDescriptions = new Set<string>([homeMeta.description]);
    for (const route of STATIC_PUBLIC_ROUTES) {
      const res = await page.goto(`${baseURL}${route.path}`, { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1, name: route.expectedHeading })).toBeVisible();
      const routeMeta = await page.evaluate(() => ({
        title: document.title,
        canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
        description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
        ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
      }));
      expect(routeMeta.canonical).toBe(route.canonical);
      expect(routeMeta.ogImage).toBe('https://framely.works/og-image.png');
      expect(seenTitles.has(routeMeta.title)).toBe(false);
      expect(seenDescriptions.has(routeMeta.description)).toBe(false);
      seenTitles.add(routeMeta.title);
      seenDescriptions.add(routeMeta.description);
    }

    // Verify unknown route does not silently clone the homepage (explicit Not-Found + noindex)
    await page.goto(`${baseURL}/nonexistent-route-phase5`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: /This page does not exist/i })).toBeVisible();
    const robotsNoindex = await page.evaluate(() =>
      document.querySelector('meta[name="robots"]')?.getAttribute('content')
    );
    expect(robotsNoindex).toBe('noindex');
    await page.getByRole('link', { name: 'Go to Framely' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Great recordings\. Even better results/i })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('public routes stay overflow-free across mobile, tablet, and desktop viewports and showcase examples + nav + docs links work smoothly', async ({
    page,
    baseURL,
  }) => {
    await page.goto(baseURL!, { waitUntil: 'networkidle' });

    // Resources remain accessible in the compact footer.
    await page.getByRole('contentinfo').getByRole('button', { name: 'Resources' }).click();
    await expect(page.getByRole('navigation', { name: 'Resources' }).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs/');
    await expect(page.getByTestId('nav-support-btn')).toHaveAttribute('title', /Voluntary financial support/i);
    await expect(page.getByTestId('footer-support-btn')).toHaveAccessibleName(/Support Framely and donate/i);

    await page.getByRole('navigation', { name: 'Primary navigation' }).getByText('Features').click();
    await expect(page.locator('#features article')).toHaveCount(4);
    await expect(page.getByText(/automatic zoom suggestion/i)).toBeVisible();
    await expect(page.getByText(/optional speech model/i)).toBeVisible();

    for (const target of [baseURL!, `${baseURL}/docs/`, `${baseURL}/tools/`, `${baseURL}/compatibility/`, `${baseURL}/privacy/`]) {
      await page.goto(target, { waitUntil: 'domcontentloaded' });
      for (const vp of PUBLIC_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        );
        expect(overflow, `${target} overflowed at ${vp.name} (${vp.width}x${vp.height})`).toBe(false);
      }
    }
  });

  test('privacy and reference pages carry the homepage theme across navigation', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: /switch to dark mode/i }).click();
    await page.getByRole('link', { name: 'Your videos stay on your device.' }).click();
    await expect(page).toHaveURL(/\/privacy\/$/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('link', { name: 'Local storage', exact: true }).click();
    await expect(page).toHaveURL(/#storage$/);

    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await page.getByRole('navigation', { name: 'Footer', exact: true }).getByRole('link', { name: 'For developers' }).click();
    await expect(page).toHaveURL(/\/for-developers\/$/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Docs', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Framely documentation' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});

test('Studio excludes the editor and restores the landing page indexing policy on exit', async ({ page }) => {
  await page.goto('/');
  const directives = page.locator('meta[name="robots"]');
  const initial = await directives.evaluateAll(nodes => nodes.map(n => n.getAttribute('content')));
  await page.getByRole('button', { name: 'Try the demo', exact: true }).first().click();
  await expect(page.getByTestId('timeline-clip-0')).toBeVisible();
  await expect(directives.last()).toHaveAttribute('content', /noindex/);
  await page.getByTitle('Back to Projects').click();
  await expect(page.getByRole('button', { name: 'Try the demo', exact: true }).first()).toBeVisible();
  await expect.poll(() => directives.evaluateAll(nodes => nodes.map(n => n.getAttribute('content')))).toEqual(initial);
});
