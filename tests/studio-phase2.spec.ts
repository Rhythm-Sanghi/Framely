import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const PHASE2_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 520, height: 720 },
  { width: 667, height: 768 },
  { width: 768, height: 1024 },
  { width: 820, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

async function assertContainerControlsNonOverlapping(page: Page, testId: string, label: string) {
  const result = await page.evaluate((id) => {
    const container = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!container) return { overlaps: [`Missing ${id}`], overflowX: true };
    const box = container.getBoundingClientRect();
    const items = Array.from(
      container.querySelectorAll<HTMLElement>('button, a, select, input, [role="group"]')
    ).filter((el) => {
      if (el.closest('[role="group"]') && el.getAttribute('role') !== 'group') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });

    const overlaps: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const a = items[i].getBoundingClientRect();
      const aName =
        items[i].getAttribute('data-testid') ||
        items[i].getAttribute('aria-label') ||
        items[i].textContent?.trim() ||
        `item-${i}`;
      if (a.left < box.left - 1 || a.right > box.right + 1) {
        overlaps.push(`Clipped (${aName}) inside ${id} at ${label}`);
      }
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j].getBoundingClientRect();
        const bName =
          items[j].getAttribute('data-testid') ||
          items[j].getAttribute('aria-label') ||
          items[j].textContent?.trim() ||
          `item-${j}`;
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 1 && yOverlap > 1) {
          overlaps.push(`Overlap (${aName} <-> ${bName}) inside ${id} (${Math.round(xOverlap)}x${Math.round(yOverlap)})`);
        }
      }
    }
    return {
      overlaps,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  }, testId);

  expect(result.overflowX, `Horizontal overflow at ${label}`).toBe(false);
  expect(result.overlaps, `${testId} issues at ${label}: ${result.overlaps.join('; ')}`).toEqual([]);
}

async function seedFullStudioProject(page: Page) {
  await page.evaluate(async () => {
    const makeClipBlob = async (color: string, label: string) => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext('2d')!;
      const stream = c.captureStream(15);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.start();
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText(`${label} ${i}`, 40, 80);
        await new Promise((r) => setTimeout(r, 35));
      }
      await new Promise<void>((res) => {
        rec.onstop = () => res();
        rec.stop();
      });
      return new Blob(chunks, { type: 'video/webm' });
    };

    const screenBlob = await makeClipBlob('#1D2432', 'SCREEN');
    const webcamBlob = await makeClipBlob('#596FC9', 'CAM');
    const now = Date.now();
    const proj = {
      id: 'proj_phase2_matrix',
      title: 'Very Long Phase 2 Product Release Walkthrough Project Title',
      createdAt: now,
      updatedAt: now,
      media: {
        screenBlobId: 'scr_p2',
        webcamBlobId: 'cam_p2',
        durationMs: 3000,
        width: 1280,
        height: 720,
        hasAudio: false,
      },
      clips: [
        {
          id: 'clip_1',
          sourceBlobId: 'scr_p2',
          sourceStartMs: 0,
          sourceEndMs: 3000,
          speed: 1,
        },
      ],
      zoomSegments: [
        {
          id: 'zoom_1',
          startTimeMs: 400,
          endTimeMs: 1600,
          scale: 1.8,
          targetX: 0.5,
          targetY: 0.5,
          preset: 'snappy',
        },
      ],
      layoutSegments: [
        {
          id: 'lay_1',
          startTimeMs: 200,
          endTimeMs: 1200,
          layout: 'pip',
        },
      ],
      annotations: [
        {
          id: 'ann_1',
          type: 'privacy-blur',
          x: 0.1,
          y: 0.1,
          width: 0.25,
          height: 0.15,
          startTimeMs: 100,
          endTimeMs: 1800,
        },
      ],
      keystrokes: [],
      transcript: [],
      captionConfig: {
        enabled: false,
        preset: 'editorial-clean',
        fontSize: 34,
        verticalPosition: 84,
        accentColor: '#596FC9',
        fontFamily: 'sans',
      },
      webcamConfig: {
        enabled: true,
        shape: 'rounded',
        corner: 'bottom-right',
        sizePercent: 20,
        borderRadius: 18,
        borderColor: 'rgba(255,255,255,0.22)',
        borderWidth: 2,
        bgMode: 'original',
        backdropColor: '#0C0C0E',
        mirror: false,
      },
      canvasStyle: {
        aspectRatio: '16:9',
        backgroundType: 'gradient',
        gradientId: 'obsidian',
        solidColor: '#0C0C0E',
        paddingPercent: 8,
        borderRadius: 16,
        shadowIntensity: 0.55,
        insetBorder: true,
        deviceFrame: 'none',
        macWindowChrome: false,
        macWindowTitle: '',
      },
      cursorConfig: {
        enabled: true,
        size: 1.0,
        smoothness: 'smooth',
        highlightClicks: true,
        clickColor: '#596FC9',
        hideWhenIdle: false,
        motionBlur: false,
      },
      audioConfig: {
        gainDb: 0,
        noiseSuppression: false,
        duckingAmount: 0.45,
        muteScreenAudio: false,
        muteMicAudio: false,
      },
    };

    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('ScreenStudioWebDB');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['projects', 'mediaBlobs'], 'readwrite');
        tx.objectStore('mediaBlobs').put({ id: 'scr_p2', blob: screenBlob, mimeType: 'video/webm', createdAt: now });
        tx.objectStore('mediaBlobs').put({ id: 'cam_p2', blob: webcamBlob, mimeType: 'video/webm', createdAt: now });
        tx.objectStore('projects').put(proj);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
}

test.describe('Framely Phase 2: Studio UI, Mobile Sheet, Menus, Inspector & Touch Handles', () => {
  test('maintains collision-free toolbars, usable mobile preview + bottom-sheet inspector, viewport-contained menus, and accessible Overlays track across phone, tablet and desktop viewports', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/');
    await seedFullStudioProject(page);
    await page.reload();

    await page.locator('[data-testid="project-card-proj_phase2_matrix"], article').filter({
      hasText: 'Very Long Phase 2',
    }).first().click();
    await expect(page.getByRole('button', { name: /Export/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    for (const vp of PHASE2_VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(100);
      await assertContainerControlsNonOverlapping(page, 'editor-toolbar', `${vp.width}x${vp.height}`);
      await assertContainerControlsNonOverlapping(page, 'timeline-toolbar', `${vp.width}x${vp.height}`);

      // Verify preview canvas remains generously usable even on 320x568 (full 16:9 width = ~159px height vs old 55px collapse)
      const canvasBox = await page.locator('canvas[data-media-ready="true"]').first().boundingBox();
      expect(canvasBox, `Preview canvas missing at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(canvasBox!.height, `Preview canvas collapsed at ${vp.width}x${vp.height}`).toBeGreaterThanOrEqual(
        vp.width < 768 ? 150 : 200
      );

      // Verify Overlays track label & track row remain accessible and vertically scrolled cleanly into view
      const overlaysLabel = page.getByTestId('timeline-overlays-label');
      await overlaysLabel.scrollIntoViewIfNeeded();
      await expect(overlaysLabel).toBeVisible();

      // Check More dropdown stays strictly inside viewport bounds & closes via Escape returning focus
      const moreBtn = page.getByTestId('timeline-more-btn');
      await moreBtn.click();
      const menu = page.getByRole('menu', { name: 'Timeline actions' });
      await expect(menu).toBeVisible();
      const menuBox = await menu.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.x).toBeGreaterThanOrEqual(0);
      expect(menuBox!.y).toBeGreaterThanOrEqual(0);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(vp.width + 1);
      expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(vp.height + 1);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(moreBtn).toBeFocused();
    }

    // Mobile 320x568 bottom-sheet inspector keeps preview intact and dismisses cleanly
    await page.setViewportSize({ width: 320, height: 568 });
    const canvasBeforeOpen = await page.locator('canvas[data-media-ready="true"]').first().boundingBox();
    await page.getByTestId('inspector-tab-frame').click();
    await expect(page.getByTestId('mobile-inspector-backdrop')).toBeVisible();
    await expect(page.getByTestId('inspector-sidebar')).toBeVisible();
    const canvasWhileOpen = await page.locator('canvas[data-media-ready="true"]').first().boundingBox();
    expect(canvasWhileOpen!.height).toBeCloseTo(canvasBeforeOpen!.height, 0);
    await page.getByTestId('close-inspector-btn').click();
    await expect(page.getByTestId('mobile-inspector-backdrop')).toBeHidden();

    // Verify timeline segment click (<3px) doesn't drag & drag commits 1 Undo step cleanly
    await page.setViewportSize({ width: 1366, height: 768 });
    const zoomItem = page.getByRole('button', { name: /Zoom at 0\.4 seconds/i });
    const zoomBoxBefore = await zoomItem.boundingBox();
    await zoomItem.click();
    const zoomBoxAfterClick = await zoomItem.boundingBox();
    expect(Math.abs(zoomBoxAfterClick!.x - zoomBoxBefore!.x)).toBeLessThanOrEqual(1);

    await page.mouse.move(zoomBoxBefore!.x + zoomBoxBefore!.width / 2, zoomBoxBefore!.y + zoomBoxBefore!.height / 2);
    await page.mouse.down();
    await page.mouse.move(zoomBoxBefore!.x + zoomBoxBefore!.width / 2 + 50, zoomBoxBefore!.y + zoomBoxBefore!.height / 2, { steps: 4 });
    await page.mouse.up();
    const zoomBoxAfterDrag = await page.getByRole('button', { name: /Zoom at /i }).boundingBox();
    expect(Math.abs(zoomBoxAfterDrag!.x - zoomBoxBefore!.x)).toBeGreaterThan(10);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    const zoomBoxAfterUndo = await page.getByRole('button', { name: /Zoom at 0\.4 seconds/i }).boundingBox();
    expect(Math.abs(zoomBoxAfterUndo!.x - zoomBoxBefore!.x)).toBeLessThanOrEqual(2);
  });

  test('deduplicates Frame inputs, keeps webcam resize handle visible without hover, supports touch-friendly resize + PNG capture feedback', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1366, height: 820 });
    await page.goto('/');
    await seedFullStudioProject(page);
    await page.reload();

    await page.locator('[data-testid="project-card-proj_phase2_matrix"], article').filter({
      hasText: 'Very Long Phase 2',
    }).first().click();
    await expect(page.locator('canvas[data-media-ready="true"]').first()).toBeVisible({ timeout: 20_000 });

    // 1. Frame tab deduplication: Window Title & Browser Address Bar must each appear once
    await page.getByTestId('inspector-tab-frame').click();
    const frameSelect = page.getByLabel('Device Frame Mockup');
    await frameSelect.selectOption('macos-sonoma');
    const titleToggle = page.getByRole('switch', { name: 'Show Window Title' });
    if ((await titleToggle.getAttribute('aria-checked')) !== 'true') {
      await titleToggle.click();
    }
    await expect(page.getByLabel('Window Title', { exact: true })).toHaveCount(1);

    await frameSelect.selectOption('minimal-browser');
    await expect(page.getByLabel('Window Title', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel(/Address Bar/i)).toHaveCount(1);

    // 2. Touch-visible webcam resize handle (visible immediately without mouse hover!)
    const handle = page.getByTestId('webcam-resize-handle');
    await expect(handle).toBeVisible();
    const opacity = await handle.evaluate((el) => parseFloat(getComputedStyle(el).opacity));
    expect(opacity).toBeGreaterThan(0.5);
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();

    // Drag resize handle -> updates camera size and reverts cleanly in one Undo
    await page.getByTestId('inspector-tab-camera').click();
    const sizeSlider = page.getByRole('slider', { name: 'Camera Size' });
    const sizeBefore = await sizeSlider.inputValue();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + 45, box!.y + box!.height / 2 + 45, { steps: 5 });
    await page.mouse.up();
    const sizeAfter = await sizeSlider.inputValue();
    expect(Number(sizeAfter)).not.toBe(Number(sizeBefore));
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(sizeSlider).toHaveValue(sizeBefore);

    // 3. PNG Frame capture provides clean feedback & restores button after download
    await page.getByRole('button', { name: /Export Video/i }).click();
    const pngBtn = page.getByTestId('export-png-frame-btn');
    await expect(pngBtn).toBeEnabled();
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 25_000 }),
      pngBtn.click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.png$/i);
    const pngPath = path.join(testInfo.outputDir, dl.suggestedFilename());
    await dl.saveAs(pngPath);
    const stat = await fs.stat(pngPath);
    expect(stat.size).toBeGreaterThan(500);
    await expect(pngBtn).toBeEnabled();
    await expect(pngBtn).toHaveText(/PNG Frame/);
  });
});
