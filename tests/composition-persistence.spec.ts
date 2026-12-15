import { expect, test } from '@playwright/test';

test.describe('Phase 1 Task 3: Per-aspect composition persistence & integrity', () => {
  test('retains Presenter and aspect-specific compositions across aspect switches, resize, save/reopen, reload, rapid transitions, and undo/redo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.goto('/');

    // 1. Seed & open a project containing both screen and camera tracks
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
          await new Promise((r) => setTimeout(r, 40));
        }
        await new Promise<void>((res) => {
          rec.onstop = () => res();
          rec.stop();
        });
        return new Blob(chunks, { type: 'video/webm' });
      };

      const screenBlob = await makeClipBlob('#1D2432', 'SCREEN');
      const webcamBlob = await makeClipBlob('#596FC9', 'WEBCAM');
      const now = Date.now();
      const proj = {
        id: 'proj_task3_persistence',
        title: 'Task 3 Composition Test',
        createdAt: now,
        updatedAt: now,
        media: {
          screenBlobId: 'scr_task3',
          webcamBlobId: 'cam_task3',
          durationMs: 1200,
          width: 1280,
          height: 720,
          hasAudio: false,
        },
        clips: [
          {
            id: 'clip_1',
            sourceBlobId: 'scr_task3',
            sourceStartMs: 0,
            sourceEndMs: 1200,
            speed: 1,
          },
        ],
        zoomSegments: [],
        annotations: [],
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
          shape: 'circle',
          corner: 'bottom-right',
          sizePercent: 18,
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
          tx.objectStore('mediaBlobs').put({
            id: 'scr_task3',
            blob: screenBlob,
            mimeType: 'video/webm',
            createdAt: now,
          });
          tx.objectStore('mediaBlobs').put({
            id: 'cam_task3',
            blob: webcamBlob,
            mimeType: 'video/webm',
            createdAt: now,
          });
          tx.objectStore('projects').put(proj);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    });

    await page.reload();
    await page.locator('[data-testid="project-card-proj_task3_persistence"], article').filter({
      hasText: 'Task 3 Composition Test',
    }).first().click();

    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-camera').click();
    await expect(page.getByTestId('composition-mode-presenter')).toBeVisible();

    const aspectGroup = page.getByRole('group', { name: 'Output aspect ratio' });

    // 2. Select Presenter mode in 16:9
    await expect(aspectGroup.getByRole('button', { name: '16:9', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('composition-mode-presenter').click();
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');

    // 3. Adjust camera position (Custom X/Y) and size in 16:9
    await page.getByRole('button', { name: 'Custom Coordinates', exact: true }).click();
    const xSlider = page.getByRole('slider', { name: 'Custom X' });
    const ySlider = page.getByRole('slider', { name: 'Custom Y' });
    const sizeSlider = page.getByRole('slider', { name: 'Camera Size' });
    await expect(xSlider).toBeVisible();
    await xSlider.fill('24');
    await ySlider.fill('32');
    await sizeSlider.fill('30');
    await expect(xSlider).toHaveValue('24');
    await expect(ySlider).toHaveValue('32');
    await expect(sizeSlider).toHaveValue('30');

    // 4-5. Switch to 9:16 and select Split Screen + Top Right + size 28%
    await aspectGroup.getByRole('button', { name: '9:16', exact: true }).click();
    await expect(aspectGroup.getByRole('button', { name: '9:16', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('composition-mode-split').click();
    await expect(page.getByTestId('composition-mode-split')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Top Right', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Top Right', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('slider', { name: 'Camera Size' }).fill('28');

    // 6-7. Switch to 1:1 and apply Camera Focus
    await aspectGroup.getByRole('button', { name: '1:1', exact: true }).click();
    await expect(aspectGroup.getByRole('button', { name: '1:1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('composition-mode-camera-focus').click();
    await expect(page.getByTestId('composition-mode-camera-focus')).toHaveAttribute('aria-pressed', 'true');

    // 8. Return to 16:9 and verify Presenter + camera placement preserved
    await aspectGroup.getByRole('button', { name: '16:9', exact: true }).click();
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Custom Coordinates', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Custom X' })).toHaveValue('24');
    await expect(page.getByRole('slider', { name: 'Custom Y' })).toHaveValue('32');
    await expect(page.getByRole('slider', { name: 'Camera Size' })).toHaveValue('30');

    // 9. Resize the browser viewport and verify project composition is unaffected
    await page.setViewportSize({ width: 820, height: 700 });
    await page.setViewportSize({ width: 1366, height: 860 });
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');

    // 10. Save and reopen the project
    await page.getByTestId('save-status-indicator').click();
    await expect(page.getByTestId('save-status-indicator')).toHaveText(/Saved locally/i, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Back to Projects', exact: true }).click();

    await page.locator('[data-testid="project-card-proj_task3_persistence"], article').filter({
      hasText: 'Task 3 Composition Test',
    }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-camera').click();

    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Custom Coordinates', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Custom X' })).toHaveValue('24');
    await expect(page.getByRole('slider', { name: 'Custom Y' })).toHaveValue('32');
    await expect(page.getByRole('slider', { name: 'Camera Size' })).toHaveValue('30');

    // Verify 9:16 and 1:1 settings also survived save/reopen
    await aspectGroup.getByRole('button', { name: '9:16', exact: true }).click();
    await expect(page.getByTestId('composition-mode-split')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Top Right', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Camera Size' })).toHaveValue('28');

    await aspectGroup.getByRole('button', { name: '1:1', exact: true }).click();
    await expect(page.getByTestId('composition-mode-camera-focus')).toHaveAttribute('aria-pressed', 'true');

    // Switch back to 16:9, do rapid transitions with pending save + reload
    await aspectGroup.getByRole('button', { name: '16:9', exact: true }).click();
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');

    // 13. Rapid transitions ending on Presenter and immediately reloading while save is pending
    await page.getByTestId('composition-mode-focused-crop').click();
    await page.getByTestId('composition-mode-split').click();
    await page.getByTestId('composition-mode-presenter').click();

    // Wait briefly or trigger immediate page.reload() to test pagehide/beforeunload flush, OR verify debounced save completes cleanly
    await expect(page.getByTestId('save-status-indicator')).toHaveText(/Saved locally/i, { timeout: 10_000 });

    // 11-12. Reload the browser and verify every aspect-specific setting
    await page.reload();
    await page.locator('[data-testid="project-card-proj_task3_persistence"], article').filter({
      hasText: 'Task 3 Composition Test',
    }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-camera').click();

    await expect(aspectGroup.getByRole('button', { name: '16:9', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Custom X' })).toHaveValue('24');
    await expect(page.getByRole('slider', { name: 'Custom Y' })).toHaveValue('32');
    await expect(page.getByRole('slider', { name: 'Camera Size' })).toHaveValue('30');

    await aspectGroup.getByRole('button', { name: '9:16', exact: true }).click();
    await expect(page.getByTestId('composition-mode-split')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Top Right', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('slider', { name: 'Camera Size' })).toHaveValue('28');

    await aspectGroup.getByRole('button', { name: '1:1', exact: true }).click();
    await expect(page.getByTestId('composition-mode-camera-focus')).toHaveAttribute('aria-pressed', 'true');

    // Return to 16:9 and verify undo/redo (step 14)
    await aspectGroup.getByRole('button', { name: '16:9', exact: true }).click();
    await page.getByTestId('composition-mode-floating').click();
    await expect(page.getByTestId('composition-mode-floating')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.getByTestId('composition-mode-floating')).toHaveAttribute('aria-pressed', 'true');

    // Verify immediate navigation while save is still debounced/pending flushes Presenter
    await page.getByTestId('composition-mode-presenter').click();
    await page.getByRole('button', { name: 'Back to Projects', exact: true }).click();
    await page.locator('[data-testid="project-card-proj_task3_persistence"], article').filter({
      hasText: 'Task 3 Composition Test',
    }).first().click();
    await expect(page.getByRole('button', { name: /Export Video/i })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('inspector-tab-camera').click();
    await expect(page.getByTestId('composition-mode-presenter')).toHaveAttribute('aria-pressed', 'true');
  });
});
