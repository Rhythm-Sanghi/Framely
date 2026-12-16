import type { AnnotationSegment, SourceCropRect } from '../../types/project';
import { projectSourcePointToCanvas } from './cursorRenderer';
import type { FrameRect } from './renderFrame';
import { solveSpringScalar, type CameraTransform } from './springMath';

let mosaicScratch: HTMLCanvasElement | OffscreenCanvas | null = null;

function getMosaicCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (!mosaicScratch) {
    mosaicScratch =
      typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
  }
  if (mosaicScratch.width !== w || mosaicScratch.height !== h) {
    mosaicScratch.width = w;
    mosaicScratch.height = h;
  }
  return mosaicScratch;
}

function drawMosaicRegion(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  screenVideo: CanvasImageSource,
  frameRect: FrameRect,
  camera: CameraTransform,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pixelSize: number,
  radiusPx: number
): void {
  const mw = Math.max(2, Math.round(bw / pixelSize));
  const mh = Math.max(2, Math.round(bh / pixelSize));
  const scratch = getMosaicCanvas(mw, mh);
  const sCtx = scratch.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!sCtx) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, radiusPx);
    ctx.fill();
    ctx.restore();
    return;
  }
  sCtx.clearRect(0, 0, mw, mh);
  const zoomS = Math.max(1, camera.scale);
  const halfView = 0.5 / zoomS;
  const clampedX = Math.max(halfView, Math.min(1 - halfView, camera.targetX));
  const clampedY = Math.max(halfView, Math.min(1 - halfView, camera.targetY));
  const drawW = frameRect.width * zoomS;
  const drawH = frameRect.videoHeight * zoomS;
  const drawX = frameRect.x + frameRect.width / 2 - clampedX * drawW;
  const drawY = frameRect.videoY + frameRect.videoHeight / 2 - clampedY * drawH;

  sCtx.save();
  sCtx.scale(mw / bw, mh / bh);
  sCtx.translate(-bx, -by);
  sCtx.drawImage(screenVideo, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
  sCtx.restore();

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, radiusPx);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratch, bx, by, bw, bh);
  ctx.restore();
}

/**
 * Draws timed Annotations, Privacy Blur / Mosaic boxes, Glass Loupe, and Spotlight Dimmer
 * deterministically inside the screen viewport.
 */
export function drawAnnotations(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  screenVideo: CanvasImageSource,
  frameRect: FrameRect,
  camera: CameraTransform,
  timelineMs: number,
  annotations: AnnotationSegment[] | undefined,
  canvasHeight: number,
  sourceCrop?: SourceCropRect
): void {
  if (!annotations || annotations.length === 0) return;
  const s = canvasHeight / 720;

  const vidW =
    screenVideo instanceof HTMLVideoElement
      ? screenVideo.videoWidth || 1280
      : 'width' in screenVideo
      ? Number(screenVideo.width) || 1280
      : 1280;
  const vidH =
    screenVideo instanceof HTMLVideoElement
      ? screenVideo.videoHeight || 720
      : 'height' in screenVideo
      ? Number(screenVideo.height) || 720
      : 720;
  const cLeft = Math.max(0, Math.min(0.45, sourceCrop?.left ?? 0));
  const cRight = Math.max(0, Math.min(0.45, sourceCrop?.right ?? 0));
  const cTop = Math.max(0, Math.min(0.45, sourceCrop?.top ?? 0));
  const cBottom = Math.max(0, Math.min(0.45, sourceCrop?.bottom ?? 0));
  const sx = cLeft * vidW;
  const sy = cTop * vidH;
  const sw = Math.max(2, Math.max(0.1, 1 - cLeft - cRight) * vidW);
  const sh = Math.max(2, Math.max(0.1, 1 - cTop - cBottom) * vidH);

  for (const ann of annotations) {
    if (timelineMs < ann.startTimeMs || timelineMs > ann.endTimeMs) continue;

    const isPrivacyRedaction =
      ann.type === 'privacy-blur' ||
      ann.type === 'privacy-mosaic' ||
      ann.type === 'privacy-solid';
    const anim = isPrivacyRedaction
      ? 1
      : solveSpringScalar(
          (t) => (t >= ann.startTimeMs && t <= ann.endTimeMs ? 1 : 0),
          timelineMs,
          'snappy'
        );
    if (anim <= 0.03) continue;

    const topLeft = projectSourcePointToCanvas(ann.x, ann.y, frameRect, camera);
    const botRight = projectSourcePointToCanvas(
      ann.x + ann.width,
      ann.y + ann.height,
      frameRect,
      camera
    );
    const bx = topLeft.px;
    const by = topLeft.py;
    const bw = Math.max(12, botRight.px - topLeft.px);
    const bh = Math.max(12, botRight.py - topLeft.py);
    const cx = bx + bw / 2;
    const cy = by + bh / 2;

    if (ann.type === 'privacy-solid') {
      // Irreversible opaque concealment mask — draws no pixels from the underlying video
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = ann.color && ann.color !== '#ffffff' ? ann.color : '#09090b';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6 * s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.stroke();
      ctx.restore();
    } else if (ann.type === 'privacy-blur') {
      const supportsFilter = typeof (ctx as CanvasRenderingContext2D).filter === 'string';
      if (!supportsFilter) {
        // Fallback safely to coarse downsampled blocks if CSS canvas filter is unsupported
        drawMosaicRegion(
          ctx,
          screenVideo,
          frameRect,
          camera,
          sx,
          sy,
          sw,
          sh,
          bx,
          by,
          bw,
          bh,
          Math.max(12, Math.round(ann.blurStrength ?? 14)),
          8 * s
        );
      } else {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 8 * s);
        ctx.clip();
        ctx.fillStyle = '#09090b';
        ctx.fillRect(bx, by, bw, bh);
        ctx.filter = `blur(${Math.round(Math.max(10, ann.blurStrength ?? 14) * s)}px)`;
        const zoomS = Math.max(1, camera.scale);
        const halfView = 0.5 / zoomS;
        const clampedX = Math.max(halfView, Math.min(1 - halfView, camera.targetX));
        const clampedY = Math.max(halfView, Math.min(1 - halfView, camera.targetY));
        const drawW = frameRect.width * zoomS;
        const drawH = frameRect.videoHeight * zoomS;
        const drawX = frameRect.x + frameRect.width / 2 - clampedX * drawW;
        const drawY = frameRect.videoY + frameRect.videoHeight / 2 - clampedY * drawH;
        ctx.drawImage(screenVideo, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
        ctx.filter = 'none';
        ctx.fillStyle = 'rgba(9,9,11,0.22)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.restore();
      }
    } else if (ann.type === 'privacy-mosaic') {
      drawMosaicRegion(
        ctx,
        screenVideo,
        frameRect,
        camera,
        sx,
        sy,
        sw,
        sh,
        bx,
        by,
        bw,
        bh,
        Math.max(8, Math.round(ann.blurStrength ?? 12)),
        8 * s
      );
    } else if (ann.type === 'loupe') {
      const radius = (Math.min(bw, bh) / 2) * anim;
      const mag = ann.magnification ?? 2.0;
      const centerNormX = ann.x + ann.width / 2;
      const centerNormY = ann.y + ann.height / 2;
      const centerPt = projectSourcePointToCanvas(centerNormX, centerNormY, frameRect, camera);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 18 * s;
      ctx.shadowOffsetY = 6 * s;
      ctx.beginPath();
      ctx.arc(centerPt.px, centerPt.py, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#09090b';
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(centerPt.px, centerPt.py, radius, 0, Math.PI * 2);
      ctx.clip();

      const totalZoom = Math.max(1, camera.scale) * mag;
      const drawW = frameRect.width * totalZoom;
      const drawH = frameRect.videoHeight * totalZoom;
      const drawX = centerPt.px - centerNormX * drawW;
      const drawY = centerPt.py - centerNormY * drawH;
      ctx.drawImage(screenVideo, drawX, drawY, drawW, drawH);

      // Subtle glass reflection gradient
      const gloss = ctx.createLinearGradient(
        centerPt.px - radius,
        centerPt.py - radius,
        centerPt.px + radius,
        centerPt.py + radius
      );
      gloss.addColorStop(0, 'rgba(255,255,255,0.22)');
      gloss.addColorStop(0.45, 'rgba(255,255,255,0.03)');
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(centerPt.px - radius, centerPt.py - radius, radius * 2, radius * 2);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(centerPt.px, centerPt.py, radius, 0, Math.PI * 2);
      ctx.lineWidth = 3 * s;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();
      ctx.restore();
    } else if (ann.type === 'spotlight') {
      ctx.save();
      ctx.globalAlpha = 0.62 * Math.min(1, anim);
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.rect(frameRect.x, frameRect.videoY, frameRect.width, frameRect.videoHeight);
      ctx.roundRect(bx, by, bw, bh, 12 * s);
      ctx.fill('evenodd');
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = Math.min(1, anim);
      ctx.strokeStyle = ann.color || '#6366f1';
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 12 * s);
      ctx.stroke();
      ctx.restore();
    } else if (ann.type === 'box') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, anim);
      ctx.translate(cx, cy);
      ctx.scale(0.85 + 0.15 * anim, 0.85 + 0.15 * anim);
      ctx.translate(-cx, -cy);
      ctx.strokeStyle = ann.color || '#ef4444';
      ctx.lineWidth = 3.5 * s;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 10 * s);
      ctx.stroke();
      ctx.restore();
    } else if (ann.type === 'arrow') {
      ctx.save();
      ctx.globalAlpha = Math.min(1, anim);
      const x1 = bx;
      const y1 = by;
      const x2 = bx + bw;
      const y2 = by + bh;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 14 * s;
      ctx.strokeStyle = ann.color || '#6366f1';
      ctx.fillStyle = ann.color || '#6366f1';
      ctx.lineWidth = 4 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (ann.type === 'text') {
      const label = ann.text || 'Key Highlight';
      const fontSize = Math.round(16 * s);
      ctx.save();
      ctx.globalAlpha = Math.min(1, anim);
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      const textW = ctx.measureText(label).width;
      const padX = 14 * s;
      const pillW = textW + padX * 2;
      const pillH = 34 * s;

      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 12 * s;
      ctx.fillStyle = ann.color || '#6366f1';
      ctx.beginPath();
      ctx.roundRect(cx - pillW / 2, cy - pillH / 2, pillW, pillH, 10 * s);
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy);
      ctx.restore();
    }
  }
}
