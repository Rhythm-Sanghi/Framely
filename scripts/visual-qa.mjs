import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const REPO = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(REPO, 'package.json'));
const { chromium } = require('@playwright/test');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (k === '--video-dir' && argv[i + 1]) args.videoDir = argv[++i];
    else if (k === '--port' && argv[i + 1]) args.port = Number(argv[++i]);
  }
  return args;
}

const cli = parseArgs(process.argv.slice(2));
const BASE_OUT = path.resolve(
  cli.out || process.env.FRAMELY_QA_OUT || path.join(os.tmpdir(), 'framely-visual-qa')
);
const OUT = path.join(BASE_OUT, 'screenshots');
const VIDEO_DIR = path.resolve(cli.videoDir || path.join(BASE_OUT, 'workflow-video'));
const PORT = Number.isFinite(cli.port) && cli.port > 0 ? cli.port : 4179;
const URL = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, ms = 25000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timeout waiting for preview server at ${url}`);
}

function stopProcessTree(proc) {
  if (!proc?.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {}
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  await fs.mkdir(VIDEO_DIR, { recursive: true });

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const proc = spawn(
    npxCmd,
    ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'],
    { cwd: REPO, stdio: 'ignore', shell: process.platform === 'win32' }
  );

  const onSig = () => {
    stopProcessTree(proc);
    process.exit(130);
  };
  process.once('SIGINT', onSig);
  process.once('SIGTERM', onSig);

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const errors = [];
  const externalRequests = [];
  const workerRequests = [];
  const report = {
    outputDir: OUT,
    viewports: [],
    perf: {},
    workflowVideo: '',
    imagesLoaded: false,
    lazyAiAssetsLoadedOnStartup: [],
    errors: [],
    externalRequests: [],
  };

  try {
    await waitForServer(URL);

    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['camera', 'microphone'],
      acceptDownloads: true,
      recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    page.on('request', (req) => {
      const u = req.url();
      if (!u.startsWith('http://127.0.0.1') && !u.startsWith('blob:') && !u.startsWith('data:')) {
        externalRequests.push(u);
      }
      if (/whisperWorker|vision_bundle|tesseract/i.test(u)) {
        workerRequests.push(u);
      }
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await sleep(300);

    // 01 Empty studio / first-visit landing
    await page.screenshot({ path: path.join(OUT, '01-empty-studio.png'), fullPage: false });

    // Scroll & decode all lazy images before fullPage desktop screenshot
    await page.evaluate(async () => {
      const imgs = Array.from(document.querySelectorAll('img'));
      imgs.forEach((img) => {
        img.loading = 'eager';
      });
      for (let y = 0; y <= document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? img.decode().catch(() => {})
            : new Promise((resolve) => {
                img.addEventListener('load', resolve, { once: true });
                img.addEventListener('error', resolve, { once: true });
              })
        )
      );
      window.scrollTo(0, 0);
    });
    await sleep(350);
    report.imagesLoaded = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).every((img) => img.complete && img.naturalWidth > 0)
    );

    // 17 Desktop homepage
    await page.screenshot({ path: path.join(OUT, '17-homepage-desktop.png'), fullPage: true });

    // Responsive checks across 7 viewports + 18 Mobile homepage
    for (const vp of [
      { w: 1920, h: 1080 },
      { w: 1440, h: 900 },
      { w: 1280, h: 720 },
      { w: 1024, h: 768 },
      { w: 768, h: 1024 },
      { w: 390, h: 844 },
      { w: 360, h: 800 },
    ]) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await sleep(150);
      const ov = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      }));
      report.viewports.push({ width: vp.w, height: vp.h, ...ov });
      if (vp.w === 390) {
        await page.screenshot({ path: path.join(OUT, '18-homepage-mobile.png'), fullPage: false });
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await sleep(200);

    // 02 Recording setup
    await page.getByRole('button', { name: /Open studio recorder/i }).first().click();
    await page.getByRole('heading', { name: /Studio Capture Setup/i }).waitFor({ timeout: 10000 });
    await sleep(500);
    await page.screenshot({ path: path.join(OUT, '02-recording-setup.png'), fullPage: false });

    // 03 Active recording via synthetic getDisplayMedia stream
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1280;
      c.height = 720;
      const g = c.getContext('2d');
      let f = 0;
      const draw = () => {
        if (!g) return;
        g.fillStyle = '#14161D';
        g.fillRect(0, 0, 1280, 720);
        g.fillStyle = '#596FC9';
        g.fillRect(80, 90, 280, 44);
        g.fillStyle = '#F7F7F5';
        g.font = '600 28px Inter, sans-serif';
        g.fillText(`Recording frame ${f++}`, 80, 220);
      };
      draw();
      setInterval(draw, 100);
      const stream = c.captureStream(15);
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        configurable: true,
        value: async () => stream,
      });
    });
    await page.getByRole('button', { name: /Select Screen & Record/i }).click();
    await page.getByRole('button', { name: /Stop & Edit/i }).waitFor({ timeout: 15000 });
    await sleep(1600);
    await page.screenshot({ path: path.join(OUT, '03-active-recording.png'), fullPage: false });
    await page.getByRole('button', { name: /Stop & Edit/i }).click();
    await page.getByRole('button', { name: /Export Video/i }).waitFor({ timeout: 25000 });

    // Return to landing -> 15 Recent projects
    await page.getByTitle('Back to Projects').click();
    await page.getByRole('heading', { name: /Recent Local Projects/i }).waitFor({ timeout: 15000 });
    await page.evaluate(() => {
      document.querySelectorAll('button[aria-label="Dismiss notification"]').forEach((b) => b.click());
      window.scrollTo(0, 0);
    });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '15-recent-projects-returning.png'), fullPage: false });

    // Launch Demo -> 04 Editor
    await page.getByRole('button', { name: /Explore the demo/i }).first().click();
    await page.getByRole('button', { name: /Export Video/i }).waitFor({ timeout: 25000 });
    await page.locator('canvas[data-media-ready="true"]').first().waitFor({ timeout: 25000 });
    await sleep(500);

    report.perf = await page.evaluate(async () => {
      const btn = document.querySelector('button[aria-label="Play"]');
      if (btn) btn.click();
      const s = performance.now();
      let frames = 0;
      await new Promise((res) => {
        const tick = () => {
          frames++;
          if (performance.now() - s >= 1000) res();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const pauseBtn = document.querySelector('button[aria-label="Pause"]');
      if (pauseBtn) pauseBtn.click();
      return { framesPerSecondRAF: frames };
    });

    await page.evaluate(() => {
      document.querySelectorAll('button[aria-label="Dismiss notification"]').forEach((b) => b.click());
    });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '04-editor-1440.png'), fullPage: false });

    // 05 Editor at 1280x720
    await page.setViewportSize({ width: 1280, height: 720 });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '05-editor-1280x720.png'), fullPage: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    await sleep(250);

    // 06 Multi-track timeline with chapter
    await page.keyboard.press('m');
    await sleep(250);
    await page.screenshot({ path: path.join(OUT, '06-multi-track-timeline.png'), fullPage: false });

    // 07 Zoom editing
    await page.getByRole('button', { name: 'Zoom', exact: true }).click();
    await sleep(300);
    const zoomItem = page.getByRole('button', { name: /#1/i }).first();
    if (await zoomItem.count()) {
      await zoomItem.click();
    } else {
      await page.getByText(/1\.9x/i).first().click();
    }
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '07-zoom-editing.png'), fullPage: false });

    // 08 Cursor configuration
    await page.getByRole('button', { name: 'Cursor', exact: true }).click();
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '08-cursor-configuration.png'), fullPage: false });

    // 09 Background & framing
    await page.getByRole('button', { name: 'Frame', exact: true }).click();
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '09-background-framing.png'), fullPage: false });

    // 10 Caption editing
    await page.getByRole('button', { name: 'Script', exact: true }).click();
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '10-caption-editing.png'), fullPage: false });

    // 11 Camera & audio controls
    await page.getByRole('button', { name: 'Cam', exact: true }).click();
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '11-camera-audio-controls.png'), fullPage: false });

    // 12 Export config -> 13 Export progress -> 14 Export completion
    await page.getByRole('button', { name: /Export Video/i }).click();
    await sleep(300);
    await page.getByRole('button', { name: '720p', exact: true }).click();
    await page.getByRole('button', { name: '30 fps', exact: true }).click();
    await page.getByRole('button', { name: 'Draft', exact: true }).click();
    await sleep(200);
    await page.screenshot({ path: path.join(OUT, '12-export-config.png'), fullPage: false });

    const dlP = page.waitForEvent('download', { timeout: 60000 });
    await page.getByRole('button', { name: /Export MP4 Video/i }).click();
    await sleep(350);
    await page.screenshot({ path: path.join(OUT, '13-export-progress.png'), fullPage: false });
    await dlP;
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, '14-export-completion.png'), fullPage: false });

    const videoObj = page.video();
    await ctx.close();
    if (videoObj) {
      const vp = await videoObj.path();
      const dest = path.join(VIDEO_DIR, 'phase5-workflow-demo.webm');
      await fs.copyFile(vp, dest);
      await fs.unlink(vp);
      report.workflowVideo = dest;
    }

    // 16 Unsupported & error state
    const uCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await uCtx.addInitScript(() => {
      if (navigator.mediaDevices) {
        Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: undefined, configurable: true });
      }
    });
    const uPage = await uCtx.newPage();
    await uPage.goto(URL, { waitUntil: 'networkidle' });
    await sleep(300);
    await uPage.screenshot({ path: path.join(OUT, '16-unsupported-and-error.png'), fullPage: false });
    await uCtx.close();

    report.lazyAiAssetsLoadedOnStartup = workerRequests;
    report.errors = errors;
    report.externalRequests = externalRequests;
    await fs.writeFile(path.join(OUT, 'qa-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    process.off('SIGINT', onSig);
    process.off('SIGTERM', onSig);
    await browser.close();
    stopProcessTree(proc);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
