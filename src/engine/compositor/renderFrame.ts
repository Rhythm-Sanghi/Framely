import type { LayoutSegment, Project, SceneLayoutMode, SourceCropRect, WebcamConfig } from '../../types/project';
import { DEFAULT_CURSOR_CONFIG, DEFAULT_KEYSTROKE_HUD_CONFIG } from '../../types/telemetry';
import { drawAnnotations } from './annotationRenderer';
import { drawBackground } from './backgrounds';
import { drawCaptions } from './captionRenderer';
import { drawKeystrokeHud, drawSyntheticCursor, solveSmoothedCursor } from './cursorRenderer';
import {
  compositeWith3DTilt,
  drawDeviceFrameChrome,
  getDeviceChromeHeight,
} from './deviceFrameRenderer';
import { solveCameraTransform, solveSpringScalar, type CameraTransform } from './springMath';
import { getClipDurationMs, getClipTimelineBounds, mapTimelineToSource } from './timelineMath';
import { drawTitleCard } from './titleCardRenderer';
import {
  drawActiveChapterBadge,
  drawLowerThird,
  drawRetentionProgressBar,
} from './retentionRenderer';

let tiltScratchCanvas: HTMLCanvasElement | null = null;
function getTiltScratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!tiltScratchCanvas) tiltScratchCanvas = document.createElement('canvas');
  if (tiltScratchCanvas.width !== w || tiltScratchCanvas.height !== h) {
    tiltScratchCanvas.width = w;
    tiltScratchCanvas.height = h;
  }
  return tiltScratchCanvas;
}

let shadowScratchCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
let shadowScratchKey = '';

function getCachedDualShadowLayer(
  canvasWidth: number,
  canvasHeight: number,
  frameRect: FrameRect,
  scaledRadius: number,
  shadowIntensity: number,
  gradientId: string
): HTMLCanvasElement | OffscreenCanvas {
  const key = `${canvasWidth}x${canvasHeight}|${frameRect.x.toFixed(1)},${frameRect.y.toFixed(1)},${frameRect.width.toFixed(1)},${frameRect.height.toFixed(1)}|${scaledRadius.toFixed(1)}|${shadowIntensity.toFixed(2)}|${gradientId}`;
  if (
    shadowScratchCanvas &&
    shadowScratchKey === key &&
    shadowScratchCanvas.width === canvasWidth &&
    shadowScratchCanvas.height === canvasHeight
  ) {
    return shadowScratchCanvas;
  }

  if (
    !shadowScratchCanvas ||
    shadowScratchCanvas.width !== canvasWidth ||
    shadowScratchCanvas.height !== canvasHeight
  ) {
    shadowScratchCanvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(canvasWidth, canvasHeight)
        : Object.assign(document.createElement('canvas'), {
            width: canvasWidth,
            height: canvasHeight,
          });
  }

  const sCtx = shadowScratchCanvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (sCtx) {
    sCtx.clearRect(0, 0, canvasWidth, canvasHeight);
    const ambientRgba =
      gradientId === 'sunset-peach'
        ? `rgba(65, 22, 18, ${0.38 * shadowIntensity})`
        : gradientId === 'emerald-mist'
        ? `rgba(6, 48, 42, ${0.4 * shadowIntensity})`
        : gradientId === 'cyber-magenta'
        ? `rgba(58, 12, 42, ${0.4 * shadowIntensity})`
        : `rgba(12, 16, 42, ${0.42 * shadowIntensity})`;

    // Pass 1: Wide ambient shadow
    sCtx.save();
    sCtx.shadowColor = ambientRgba;
    sCtx.shadowBlur = canvasHeight * 0.088 * shadowIntensity;
    sCtx.shadowOffsetY = canvasHeight * 0.039 * shadowIntensity;
    roundedRectPath(sCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
    sCtx.fillStyle = '#09090b';
    sCtx.fill();
    sCtx.restore();

    // Pass 2: Tight dark contact shadow
    sCtx.save();
    sCtx.shadowColor = `rgba(0, 0, 0, ${0.62 * shadowIntensity})`;
    sCtx.shadowBlur = canvasHeight * 0.025 * shadowIntensity;
    sCtx.shadowOffsetY = canvasHeight * 0.011 * shadowIntensity;
    roundedRectPath(sCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
    sCtx.fillStyle = '#09090b';
    sCtx.fill();
    sCtx.restore();
  }

  shadowScratchKey = key;
  return shadowScratchCanvas;
}

export interface RenderMediaSources {
  screenVideo: CanvasImageSource | null;
  webcamVideo?: CanvasImageSource | null;
  segmentedWebcam?: CanvasImageSource | null;
  customBgImage?: CanvasImageSource | null;
  brandLogoImage?: CanvasImageSource | null;
}

export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
  chromeHeight: number;
  videoY: number;
  videoHeight: number;
}

export function computeScreenFrameRect(
  canvasWidth: number,
  canvasHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  project: Project,
  region?: { x: number; y: number; width: number; height: number }
): FrameRect {
  const { paddingPercent, macWindowChrome, deviceFrame } = project.canvasStyle;
  const rx = region?.x ?? 0;
  const ry = region?.y ?? 0;
  const rw = region?.width ?? canvasWidth;
  const rh = region?.height ?? canvasHeight;

  const padX = (rw * paddingPercent) / 100;
  const padY = (rh * paddingPercent) / 100;

  const availW = Math.max(10, rw - padX * 2);
  const availH = Math.max(10, rh - padY * 2);

  const crop = project.canvasStyle.sourceCrop;
  const cLeft = Math.max(0, Math.min(0.45, crop?.left ?? 0));
  const cRight = Math.max(0, Math.min(0.45, crop?.right ?? 0));
  const cTop = Math.max(0, Math.min(0.45, crop?.top ?? 0));
  const cBottom = Math.max(0, Math.min(0.45, crop?.bottom ?? 0));
  const effSrcW = Math.max(10, (sourceWidth || 1920) * Math.max(0.1, 1 - cLeft - cRight));
  const effSrcH = Math.max(10, (sourceHeight || 1080) * Math.max(0.1, 1 - cTop - cBottom));

  const srcAspect = effSrcW / effSrcH;
  const activeFrame = deviceFrame ?? (macWindowChrome ? 'macos-sonoma' : 'none');
  const chromeHeight =
    activeFrame !== 'none'
      ? getDeviceChromeHeight(activeFrame, canvasHeight)
      : macWindowChrome
      ? Math.max(22, Math.round(canvasHeight * 0.032))
      : 0;

  let videoW = availW;
  let videoH = videoW / srcAspect;

  if (videoH + chromeHeight > availH) {
    videoH = Math.max(10, availH - chromeHeight);
    videoW = videoH * srcAspect;
  }

  const totalH = videoH + chromeHeight;
  const x = rx + (rw - videoW) / 2;
  const y = ry + (rh - totalH) / 2;

  return {
    x,
    y,
    width: videoW,
    height: totalH,
    chromeHeight,
    videoY: y + chromeHeight,
    videoHeight: videoH,
  };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawMacChrome(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  rect: FrameRect,
  title: string
) {
  const { x, y, width, chromeHeight } = rect;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(x, y, width, chromeHeight);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(x, y + chromeHeight - 1, width, 1);

  const dotRadius = Math.max(3.5, chromeHeight * 0.19);
  const dotY = y + chromeHeight / 2;
  const startX = x + chromeHeight * 0.65;
  const spacing = dotRadius * 3.1;
  const colors = ['#ff5f57', '#febc2e', '#28c840'];

  colors.forEach((color, idx) => {
    ctx.beginPath();
    ctx.arc(startX + idx * spacing, dotY, dotRadius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });

  if (title) {
    ctx.fillStyle = 'rgba(244,244,245,0.65)';
    ctx.font = `500 ${Math.max(10, Math.round(chromeHeight * 0.42))}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + width / 2, dotY, width * 0.55);
  }
}

function drawZoomedScreen(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: CanvasImageSource,
  rect: FrameRect,
  camera: CameraTransform,
  motionBlurEnabled: boolean,
  sourceCrop?: SourceCropRect
) {
  const { x, videoY, width, videoHeight } = rect;
  const { w: vidW, h: vidH } = getImageDimensions(video);
  const cLeft = Math.max(0, Math.min(0.45, sourceCrop?.left ?? 0));
  const cRight = Math.max(0, Math.min(0.45, sourceCrop?.right ?? 0));
  const cTop = Math.max(0, Math.min(0.45, sourceCrop?.top ?? 0));
  const cBottom = Math.max(0, Math.min(0.45, sourceCrop?.bottom ?? 0));
  const sx = cLeft * vidW;
  const sy = cTop * vidH;
  const sw = Math.max(2, Math.max(0.1, 1 - cLeft - cRight) * vidW);
  const sh = Math.max(2, Math.max(0.1, 1 - cTop - cBottom) * vidH);

  const drawSinglePass = (scaleOffset: number, alpha: number) => {
    const s = Math.max(1, camera.scale + scaleOffset);
    const halfView = 0.5 / s;
    const clampedX = Math.max(halfView, Math.min(1 - halfView, camera.targetX));
    const clampedY = Math.max(halfView, Math.min(1 - halfView, camera.targetY));

    const drawW = width * s;
    const drawH = videoHeight * s;
    const drawX = x + width / 2 - clampedX * drawW;
    const drawY = videoY + videoHeight / 2 - clampedY * drawH;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(video, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
    ctx.restore();
  };

  drawSinglePass(0, 1);

  if (motionBlurEnabled && camera.velocity > 0.28) {
    const blurStrength = Math.min(0.26, (camera.velocity - 0.28) * 0.14);
    drawSinglePass(-0.025, blurStrength * 0.65);
    drawSinglePass(0.025, blurStrength * 0.55);
  }
}

function getImageDimensions(src: CanvasImageSource): { w: number; h: number } {
  if (src instanceof HTMLVideoElement) {
    return { w: src.videoWidth || 1280, h: src.videoHeight || 720 };
  }
  if (src instanceof HTMLCanvasElement || src instanceof OffscreenCanvas) {
    return { w: src.width || 1280, h: src.height || 720 };
  }
  if (typeof VideoFrame !== 'undefined' && src instanceof VideoFrame) {
    return { w: src.displayWidth || 1280, h: src.displayHeight || 720 };
  }
  return { w: 1280, h: 720 };
}

function drawWebcamInBox(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  webcam: CanvasImageSource,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  radius: number,
  config: WebcamConfig,
  canvasHeight: number,
  skipChromeForCutout: boolean
) {
  const cx = x + boxW / 2;
  const cy = y + boxH / 2;

  ctx.save();
  if (config.shadowEnabled && !skipChromeForCutout) {
    ctx.shadowColor = 'rgba(0,0,0,0.48)';
    ctx.shadowBlur = Math.max(14, canvasHeight * 0.025);
    ctx.shadowOffsetY = Math.max(4, canvasHeight * 0.008);
  }

  if (!skipChromeForCutout) {
    roundedRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.fillStyle = '#09090b';
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = 'transparent';
  if (!skipChromeForCutout) {
    roundedRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.clip();
  }

  const { w: vidW, h: vidH } = getImageDimensions(webcam);
  const coverScale = Math.max(boxW / Math.max(1, vidW), boxH / Math.max(1, vidH));
  const drawW = vidW * coverScale;
  const drawH = vidH * coverScale;

  if (config.mirrored) {
    ctx.translate(cx, cy);
    ctx.scale(-1, 1);
    ctx.drawImage(webcam, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.drawImage(webcam, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  }
  ctx.restore();

  if (!skipChromeForCutout && config.borderWidth > 0) {
    ctx.shadowColor = 'transparent';
    roundedRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.lineWidth = config.borderWidth * (canvasHeight / 720);
    ctx.strokeStyle = config.borderColor || 'rgba(255,255,255,0.22)';
    ctx.stroke();
  }

  ctx.restore();
}

function drawWebcamLayer(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  webcam: CanvasImageSource,
  canvasWidth: number,
  canvasHeight: number,
  config: WebcamConfig,
  cameraScale: number,
  scaleAnim = 1
) {
  if (!config.enabled || scaleAnim <= 0.05) return;

  const shortEdge = Math.min(canvasWidth, canvasHeight);
  let baseSize = ((shortEdge * config.sizePercent) / 100) * scaleAnim;

  if (config.autoShrinkOnZoom && cameraScale > 1.05) {
    const shrinkFactor = Math.max(0.72, 1 - (cameraScale - 1) * 0.18);
    baseSize *= shrinkFactor;
  }

  let boxW = baseSize;
  let boxH = baseSize;
  if (config.shape === 'vertical' || config.bgMode === 'cutout') {
    boxW = baseSize * (config.bgMode === 'cutout' ? 1.25 : 0.78);
    boxH = baseSize * (config.bgMode === 'cutout' ? 1.0 : 1.15);
  }

  const margin = Math.max(16, shortEdge * 0.032);
  let cx = margin + boxW / 2;
  let cy = margin + boxH / 2;

  switch (config.corner) {
    case 'top-left':
      cx = margin + boxW / 2;
      cy = margin + boxH / 2;
      break;
    case 'top-right':
      cx = canvasWidth - margin - boxW / 2;
      cy = margin + boxH / 2;
      break;
    case 'bottom-left':
      cx = margin + boxW / 2;
      cy = canvasHeight - margin - boxH / 2;
      break;
    case 'bottom-right':
      cx = canvasWidth - margin - boxW / 2;
      cy = canvasHeight - margin - boxH / 2;
      break;
    case 'custom':
      cx = Math.max(boxW / 2 + 8, Math.min(canvasWidth - boxW / 2 - 8, config.customX * canvasWidth));
      cy = Math.max(boxH / 2 + 8, Math.min(canvasHeight - boxH / 2 - 8, config.customY * canvasHeight));
      break;
  }

  const x = cx - boxW / 2;
  const y = cy - boxH / 2;
  const radius =
    config.shape === 'circle' ? Math.min(boxW, boxH) / 2 : Math.min(boxW, boxH) * 0.16;

  drawWebcamInBox(
    ctx,
    webcam,
    x,
    y,
    boxW,
    boxH,
    radius,
    config,
    canvasHeight,
    config.bgMode === 'cutout'
  );
}

function getLayoutAtTime(segments: LayoutSegment[] | undefined, tMs: number): SceneLayoutMode {
  if (!segments || segments.length === 0) return 'pip';
  for (const seg of segments) {
    if (tMs >= seg.startTimeMs && tMs <= seg.endTimeMs) return seg.layout;
  }
  return 'pip';
}

/**
 * Deterministic shared frame compositor used by BOTH the Preview Player and Offline Exporter.
 */
export function renderFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  project: Project,
  timelineMs: number,
  sources: RenderMediaSources,
  canvasWidth: number,
  canvasHeight: number
): { camera: CameraTransform; frameRect: FrameRect } {
  const { canvasStyle, media, zoomSegments, webcamConfig, layoutSegments } = project;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  // 1. Background Studio
  drawBackground(ctx, canvasWidth, canvasHeight, canvasStyle, sources.customBgImage, timelineMs);

  // 2. Solve Spring Camera, Scene Layout & Source Time
  const rawCamera = solveCameraTransform(zoomSegments, timelineMs, canvasStyle.springPhysics);
  const mapping = mapTimelineToSource(project.clips, timelineMs);
  const sourceTimeMs = mapping ? mapping.sourceTimeMs : timelineMs;

  // Smart 9:16 Vertical Follow-Crop: smoothly follows cursor/zoom horizontally when vertical
  const isVertical = canvasHeight > canvasWidth;
  let camera = rawCamera;
  if (isVertical && canvasStyle.smartFollowCrop && rawCamera.scale <= 1.08) {
    const cursorSample = solveSmoothedCursor(
      project.telemetry,
      sourceTimeMs,
      project.cursorConfig ?? DEFAULT_CURSOR_CONFIG
    );
    if (cursorSample.visible) {
      camera = {
        ...rawCamera,
        scale: 1.45,
        targetX: cursorSample.x,
        targetY: cursorSample.y,
      };
    }
  }

  const activeLayout = getLayoutAtTime(layoutSegments, timelineMs);
  const splitMix = solveSpringScalar(
    (t) => (getLayoutAtTime(layoutSegments, t) === 'split' ? 1 : 0),
    timelineMs,
    'snappy',
    canvasStyle.springPhysics
  );
  const focusMix = solveSpringScalar(
    (t) => (getLayoutAtTime(layoutSegments, t) === 'camera-focus' ? 1 : 0),
    timelineMs,
    'snappy',
    canvasStyle.springPhysics
  );
  const screenOnlyMix = solveSpringScalar(
    (t) => (getLayoutAtTime(layoutSegments, t) === 'screen-only' ? 1 : 0),
    timelineMs,
    'snappy',
    canvasStyle.springPhysics
  );

  // 3. Compute Screen Frame Region (interpolated between full canvas and 65% split)
  const screenRegion =
    splitMix > 0.01
      ? isVertical
        ? {
            x: 0,
            y: 0,
            width: canvasWidth,
            height: canvasHeight * (1 - 0.35 * splitMix),
          }
        : {
            x: 0,
            y: 0,
            width: canvasWidth * (1 - 0.35 * splitMix),
            height: canvasHeight,
          }
      : undefined;

  const frameRect = computeScreenFrameRect(
    canvasWidth,
    canvasHeight,
    media.width,
    media.height,
    project,
    screenRegion
  );

  const scaledRadius = canvasStyle.borderRadius * (canvasHeight / 720);
  const screenAlpha = Math.max(0, 1 - focusMix);

  if (screenAlpha > 0.02) {
    const use3DTilt = (canvasStyle.tiltIntensity ?? 0) > 0.01;
    const targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D = use3DTilt
      ? getTiltScratchCanvas(canvasWidth, canvasHeight).getContext('2d')!
      : ctx;

    if (use3DTilt) {
      targetCtx.clearRect(0, 0, canvasWidth, canvasHeight);
    }

    targetCtx.save();
    targetCtx.globalAlpha = screenAlpha;

    // 4. Dual-Layer Realistic Shadow (cached per geometry/style to eliminate per-frame CPU blur)
    if (canvasStyle.shadowIntensity > 0) {
      const cachedShadow = getCachedDualShadowLayer(
        canvasWidth,
        canvasHeight,
        frameRect,
        scaledRadius,
        canvasStyle.shadowIntensity,
        canvasStyle.gradientId
      );
      targetCtx.drawImage(cachedShadow, 0, 0);
    }

    // 5. Clipped Screen Frame (Chrome + Zoomed Video + Synthetic Cursor + Annotations)
    const activeFrame = canvasStyle.deviceFrame ?? (canvasStyle.macWindowChrome ? 'macos-sonoma' : 'none');
    targetCtx.save();
    roundedRectPath(targetCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
    targetCtx.clip();

    if (activeFrame === 'macos-sonoma' || activeFrame === 'minimal-browser') {
      drawDeviceFrameChrome(
        targetCtx,
        activeFrame,
        frameRect,
        canvasStyle.macWindowTitle,
        canvasStyle.browserUrl || 'app.framely.studio',
        scaledRadius,
        canvasHeight
      );
    } else if (activeFrame === 'none' && canvasStyle.macWindowChrome) {
      drawMacChrome(targetCtx, frameRect, canvasStyle.macWindowTitle);
    }

    if (sources.screenVideo) {
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(frameRect.x, frameRect.videoY, frameRect.width, frameRect.videoHeight);
      targetCtx.clip();

      // Clip transition support (Crossfade / Zoom-Blur near clip boundary)
      let transitionAlpha = 1;
      let extraZoomBlur = false;
      if (mapping && mapping.clipIndex > 0 && mapping.clip.transition && mapping.clip.transition !== 'cut') {
        const bounds = getClipTimelineBounds(project.clips, mapping.clipIndex);
        const sinceCut = timelineMs - bounds.startMs;
        if (sinceCut >= 0 && sinceCut < 350) {
          transitionAlpha = Math.max(0.15, sinceCut / 350);
          extraZoomBlur = mapping.clip.transition === 'zoom-blur';
        }
      }

      targetCtx.globalAlpha *= transitionAlpha;
      drawZoomedScreen(
        targetCtx,
        sources.screenVideo,
        frameRect,
        extraZoomBlur ? { ...camera, scale: camera.scale + (1 - transitionAlpha) * 0.25, velocity: 0.9 } : camera,
        canvasStyle.motionBlurEnabled || extraZoomBlur,
        canvasStyle.sourceCrop
      );
      drawAnnotations(
        targetCtx,
        sources.screenVideo,
        frameRect,
        camera,
        timelineMs,
        project.annotations,
        canvasHeight,
        canvasStyle.sourceCrop
      );
      drawSyntheticCursor(
        targetCtx,
        frameRect,
        camera,
        sourceTimeMs,
        project.telemetry,
        project.cursorConfig ?? DEFAULT_CURSOR_CONFIG,
        canvasHeight,
        canvasStyle.sourceCrop
      );
      targetCtx.restore();
    } else {
      targetCtx.fillStyle = '#09090b';
      targetCtx.fillRect(frameRect.x, frameRect.videoY, frameRect.width, frameRect.videoHeight);
    }
    targetCtx.restore();

    // Outer hardware/glass bezels (MacBook Pro, iPhone 16 Pro, Glass Bezel)
    if (
      activeFrame === 'macbook-pro' ||
      activeFrame === 'iphone-16-pro' ||
      activeFrame === 'glass-bezel'
    ) {
      drawDeviceFrameChrome(
        targetCtx,
        activeFrame,
        frameRect,
        canvasStyle.macWindowTitle,
        canvasStyle.browserUrl || '',
        scaledRadius,
        canvasHeight
      );
    }

    // 6. Subtle 1px Inset Border + Translucent Top-Highlight Rim Light
    if (canvasStyle.insetBorder) {
      targetCtx.save();
      roundedRectPath(targetCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
      const rimGrad = targetCtx.createLinearGradient(
        frameRect.x,
        frameRect.y,
        frameRect.x,
        frameRect.y + frameRect.height
      );
      rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
      rimGrad.addColorStop(0.25, 'rgba(255, 255, 255, 0.14)');
      rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
      targetCtx.lineWidth = Math.max(1, canvasHeight / 720);
      targetCtx.strokeStyle = rimGrad;
      targetCtx.stroke();
      targetCtx.restore();
    }

    targetCtx.restore();

    if (use3DTilt) {
      const tilt = canvasStyle.tiltIntensity ?? 0;
      const rotY = (camera.targetX - 0.5) * 0.24 * tilt + Math.sin(timelineMs / 1800) * 0.03 * tilt;
      const rotX = -(camera.targetY - 0.5) * 0.18 * tilt;
      const spec = Math.min(1, tilt * (0.4 + camera.velocity * 0.4));
      compositeWith3DTilt(
        ctx,
        targetCtx.canvas as HTMLCanvasElement,
        canvasWidth,
        canvasHeight,
        rotX,
        rotY,
        spec
      );
    }
  }

  // 7. Webcam Layer (PiP, Split-Screen, Camera Focus, or Animated Screen-Only exit)
  const activeWebcamSource = sources.segmentedWebcam ?? sources.webcamVideo;
  if (activeWebcamSource && webcamConfig.enabled) {
    const padPx = Math.max(16, Math.min(canvasWidth, canvasHeight) * 0.032);
    if (focusMix > 0.15) {
      const boxW = canvasWidth - padPx * 2;
      const boxH = canvasHeight - padPx * 2;
      ctx.save();
      ctx.globalAlpha = Math.min(1, focusMix * 1.1);
      drawWebcamInBox(
        ctx,
        activeWebcamSource,
        padPx,
        padPx,
        boxW,
        boxH,
        scaledRadius,
        webcamConfig,
        canvasHeight,
        false
      );
      ctx.restore();
    } else if (splitMix > 0.15 || activeLayout === 'split') {
      const camRegion = isVertical
        ? {
            x: padPx,
            y: canvasHeight * 0.65 + padPx * 0.5,
            w: canvasWidth - padPx * 2,
            h: canvasHeight * 0.35 - padPx * 1.5,
          }
        : {
            x: canvasWidth * 0.65,
            y: frameRect.y,
            w: canvasWidth * 0.35 - padPx,
            h: frameRect.height,
          };
      ctx.save();
      ctx.globalAlpha = Math.min(1, splitMix * 1.15);
      drawWebcamInBox(
        ctx,
        activeWebcamSource,
        camRegion.x,
        camRegion.y,
        camRegion.w,
        camRegion.h,
        scaledRadius,
        webcamConfig,
        canvasHeight,
        false
      );
      ctx.restore();
    } else {
      const pipScale = Math.max(0, 1 - screenOnlyMix);
      if (pipScale > 0.05) {
        drawWebcamLayer(
          ctx,
          activeWebcamSource,
          canvasWidth,
          canvasHeight,
          webcamConfig,
          camera.scale,
          pipScale
        );
      }
    }
  }

  // 8. Keystroke HUD Overlay
  drawKeystrokeHud(
    ctx,
    canvasWidth,
    canvasHeight,
    sourceTimeMs,
    project.telemetry,
    project.keystrokeHudConfig ?? DEFAULT_KEYSTROKE_HUD_CONFIG
  );

  // 9. Burned-In AI Captions
  drawCaptions(
    ctx,
    canvasWidth,
    canvasHeight,
    sourceTimeMs,
    project.transcript,
    project.captionConfig
  );

  // 10. Animated Title Cards (Intro / Chapter / Outro)
  drawTitleCard(
    ctx,
    canvasWidth,
    canvasHeight,
    timelineMs,
    project.titleCards,
    sources.brandLogoImage
  );

  // 11. Brand Watermark Corner Logo
  if (project.brandWatermark?.enabled && sources.brandLogoImage) {
    const bw = project.brandWatermark;
    const s = canvasHeight / 720;
    const size = bw.sizePx * s;
    const pad = 22 * s;
    let lx = pad;
    let ly = pad;
    if (bw.corner === 'top-right' || bw.corner === 'bottom-right') lx = canvasWidth - size - pad;
    if (bw.corner === 'bottom-left' || bw.corner === 'bottom-right') ly = canvasHeight - size - pad;
    ctx.save();
    ctx.globalAlpha = bw.opacity;
    ctx.drawImage(sources.brandLogoImage, lx, ly, size, size);
    ctx.restore();
  }

  // 12. Retention Overlays: Speaker Lower-Third, Active Chapter Pill & Progress Bar
  const totalEditedMs = project.clips.reduce(
    (acc, c) => acc + getClipDurationMs(c),
    0
  );
  drawLowerThird(ctx, canvasWidth, canvasHeight, timelineMs, project.lowerThird);
  drawActiveChapterBadge(ctx, canvasWidth, canvasHeight, timelineMs, project.chapters);
  drawRetentionProgressBar(
    ctx,
    canvasWidth,
    canvasHeight,
    timelineMs,
    totalEditedMs,
    project.retentionBar,
    project.chapters
  );

  return { camera, frameRect };
}
