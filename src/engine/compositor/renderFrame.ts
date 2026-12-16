import type {
  AspectRatio,
  CompositionLayoutMode,
  Project,
  SourceCropRect,
  WebcamConfig,
} from '../../types/project';
import { DEFAULT_CURSOR_CONFIG, DEFAULT_KEYSTROKE_HUD_CONFIG } from '../../types/telemetry';
import { drawAnnotations } from './annotationRenderer';
import {
  drawBackground,
  getSurfaceChromePolarity,
  getSurfaceStyleMetadata,
} from './backgrounds';
import {
  computeFloatingCameraBox,
  computeSplitOrPresenterRegions,
  getSafeMarginPx,
  resolveAspectCameraPlacement,
  resolveSceneLayout,
  type RectRegion,
} from './cameraLayout';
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

export function disposeRenderFrameCaches(): void {
  if (tiltScratchCanvas) {
    tiltScratchCanvas.width = 0;
    tiltScratchCanvas.height = 0;
    tiltScratchCanvas = null;
  }
  if (shadowScratchCanvas) {
    shadowScratchCanvas.width = 0;
    shadowScratchCanvas.height = 0;
    shadowScratchCanvas = null;
  }
  shadowScratchKey = '';
}

function getCachedGroundedShadowLayer(
  canvasWidth: number,
  canvasHeight: number,
  frameRect: FrameRect,
  scaledRadius: number,
  shadowIntensity: number,
  isLight: boolean,
  shadowTint: string
): HTMLCanvasElement | OffscreenCanvas {
  const key = `${canvasWidth}x${canvasHeight}|${frameRect.x.toFixed(1)},${frameRect.y.toFixed(1)},${frameRect.width.toFixed(1)},${frameRect.height.toFixed(1)}|${scaledRadius.toFixed(1)}|${shadowIntensity.toFixed(2)}|${isLight ? 'L' : 'D'}|${shadowTint}`;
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
    const si = Math.max(0, Math.min(1, shadowIntensity));
    const tiers = isLight
      ? [
          { blur: canvasHeight * 0.006, oy: canvasHeight * 0.002, alpha: 0.12 * si },
          { blur: canvasHeight * 0.02, oy: canvasHeight * 0.008, alpha: 0.14 * si },
          { blur: canvasHeight * 0.042, oy: canvasHeight * 0.017, alpha: 0.11 * si },
        ]
      : [
          { blur: canvasHeight * 0.008, oy: canvasHeight * 0.003, alpha: 0.24 * si },
          { blur: canvasHeight * 0.025, oy: canvasHeight * 0.011, alpha: 0.24 * si },
          { blur: canvasHeight * 0.052, oy: canvasHeight * 0.024, alpha: 0.18 * si },
        ];

    for (const tier of tiers) {
      sCtx.save();
      sCtx.shadowColor = `${shadowTint} ${tier.alpha.toFixed(3)})`;
      sCtx.shadowBlur = tier.blur;
      sCtx.shadowOffsetY = tier.oy;
      roundedRectPath(sCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
      sCtx.fillStyle = isLight ? '#ffffff' : '#09090b';
      sCtx.fill();
      sCtx.restore();
    }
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

export interface RenderFrameOptions {
  showSafeAreaGuides?: boolean;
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
  region?: RectRegion,
  compositionMode?: CompositionLayoutMode
): FrameRect {
  const { paddingPercent, macWindowChrome, deviceFrame } = project.canvasStyle;
  const effectivePad =
    compositionMode === 'full-bleed'
      ? 0
      : compositionMode === 'focused-crop'
      ? Math.min(paddingPercent, 3.5)
      : paddingPercent;

  const rx = region?.x ?? 0;
  const ry = region?.y ?? 0;
  const rw = region?.width ?? canvasWidth;
  const rh = region?.height ?? canvasHeight;

  const padX = (rw * effectivePad) / 100;
  const padY = (rh * effectivePad) / 100;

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
  const activeFrame =
    compositionMode === 'full-bleed'
      ? 'none'
      : deviceFrame ?? (macWindowChrome ? 'macos-sonoma' : 'none');
  const chromeHeight =
    activeFrame !== 'none'
      ? getDeviceChromeHeight(activeFrame, canvasHeight)
      : macWindowChrome && compositionMode !== 'full-bleed'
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
  skipChromeForCutout: boolean,
  isLightSurfaceBg: boolean
) {
  const cx = x + boxW / 2;
  const cy = y + boxH / 2;

  ctx.save();
  if (config.shadowEnabled && !skipChromeForCutout) {
    ctx.shadowColor = isLightSurfaceBg ? 'rgba(18, 20, 26, 0.24)' : 'rgba(0, 0, 0, 0.44)';
    ctx.shadowBlur = Math.max(10, canvasHeight * 0.022);
    ctx.shadowOffsetY = Math.max(3, canvasHeight * 0.008);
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
  const cropZoom = Math.max(1, Math.min(1.6, config.cropZoom ?? 1));
  const cropOffsetY = Math.max(-0.25, Math.min(0.25, config.cropOffsetY ?? 0));
  const coverScale = Math.max(boxW / Math.max(1, vidW), boxH / Math.max(1, vidH)) * cropZoom;
  const drawW = vidW * coverScale;
  const drawH = vidH * coverScale;
  const maxShiftY = Math.max(0, (drawH - boxH) / 2);
  const offsetY = cropOffsetY * maxShiftY;

  if (config.mirrored) {
    ctx.translate(cx, cy + offsetY);
    ctx.scale(-1, 1);
    ctx.drawImage(webcam, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.drawImage(webcam, cx - drawW / 2, cy - drawH / 2 + offsetY, drawW, drawH);
  }
  ctx.restore();

  if (!skipChromeForCutout && config.borderWidth > 0) {
    ctx.shadowColor = 'transparent';
    roundedRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.lineWidth = config.borderWidth * (canvasHeight / 720);
    const defaultBorder = isLightSurfaceBg
      ? 'rgba(255, 255, 255, 0.92)'
      : 'rgba(255, 255, 255, 0.24)';
    ctx.strokeStyle =
      config.borderColor && config.borderColor !== 'rgba(255,255,255,0.22)'
        ? config.borderColor
        : defaultBorder;
    ctx.stroke();
  }

  ctx.restore();
}

function drawSafeAreaGuides(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  aspectRatio: AspectRatio
): void {
  const isVert = canvasHeight > canvasWidth || aspectRatio === '9:16';
  const topInset = isVert ? canvasHeight * 0.12 : canvasHeight * 0.05;
  const bottomInset = isVert ? canvasHeight * 0.18 : canvasHeight * 0.08;
  const sideInset = isVert ? canvasWidth * 0.08 : canvasWidth * 0.05;
  const s = canvasHeight / 720;

  ctx.save();
  ctx.strokeStyle = 'rgba(143, 162, 242, 0.55)';
  ctx.lineWidth = Math.max(1, s);
  ctx.setLineDash([6 * s, 5 * s]);
  ctx.strokeRect(
    sideInset,
    topInset,
    canvasWidth - sideInset * 2,
    canvasHeight - topInset - bottomInset
  );
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(143, 162, 242, 0.78)';
  ctx.font = `600 ${Math.round(11 * s)}px Inter, sans-serif`;
  ctx.fillText(
    isVert ? '9:16 UI Safe Zone (Preview Guide)' : 'Title Safe Zone (Preview Guide)',
    sideInset + 6 * s,
    topInset - 6 * s
  );
  ctx.restore();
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
  canvasHeight: number,
  options?: RenderFrameOptions
): { camera: CameraTransform; frameRect: FrameRect } {
  const { canvasStyle, media, zoomSegments, webcamConfig } = project;
  const aspectRatio = canvasStyle.aspectRatio;
  const activePlacement = resolveAspectCameraPlacement(project);
  const surfaceMeta = getSurfaceStyleMetadata(canvasStyle);
  const chromePolarity = getSurfaceChromePolarity(canvasStyle);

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

  const sceneLayout = resolveSceneLayout(project, timelineMs);
  const effectiveMode = sceneLayout === 'screen-only' ? 'floating' : sceneLayout;
  const activeWebcamSource = activePlacement.visible && webcamConfig.enabled
    ? sources.segmentedWebcam ?? sources.webcamVideo
    : null;
  const isSplitLayout = (layout: ReturnType<typeof resolveSceneLayout>) =>
    layout === 'split' || layout === 'vertical-stack' || layout === 'presenter';
  const layoutMix = (matches: (layout: ReturnType<typeof resolveSceneLayout>) => boolean) => {
    if (!activeWebcamSource) return 0;
    if (!project.layoutSegments?.length) return Number(matches(sceneLayout));
    return Math.max(0, Math.min(1, solveSpringScalar(
      (time) => Number(matches(resolveSceneLayout(project, time))),
      timelineMs,
      'snappy',
      canvasStyle.springPhysics
    )));
  };
  const splitMix = layoutMix(isSplitLayout);
  const focusMix = layoutMix((layout) => layout === 'camera-focus');
  const screenOnlyMix = layoutMix((layout) => layout === 'screen-only');

  // 3. Compute Screen Frame Region
  let screenRegion: RectRegion | undefined;
  let splitCamRegion: RectRegion | null = null;
  if (splitMix > 0.01) {
    const regionMode =
      effectiveMode === 'presenter' || effectiveMode === 'vertical-stack' ? effectiveMode : 'split';
    const regions = computeSplitOrPresenterRegions(
      regionMode,
      canvasWidth,
      canvasHeight,
      canvasStyle.paddingPercent
    );
    if (splitMix >= 0.99) {
      screenRegion = regions.screenRegion;
    } else {
      screenRegion = {
        x: regions.screenRegion.x * splitMix,
        y: regions.screenRegion.y * splitMix,
        width: canvasWidth + (regions.screenRegion.width - canvasWidth) * splitMix,
        height: canvasHeight + (regions.screenRegion.height - canvasHeight) * splitMix,
      };
    }
    splitCamRegion = regions.camRegion;
  }

  const frameRect = computeScreenFrameRect(
    canvasWidth,
    canvasHeight,
    media.width,
    media.height,
    project,
    screenRegion,
    effectiveMode
  );

  const scaledRadius =
    effectiveMode === 'full-bleed' ? 0 : canvasStyle.borderRadius * (canvasHeight / 720);
  const screenAlpha = Math.max(0, 1 - focusMix);

  if (screenAlpha > 0.02) {
    const use3DTilt = (canvasStyle.tiltIntensity ?? 0) > 0.01 && effectiveMode !== 'full-bleed';
    const targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D = use3DTilt
      ? getTiltScratchCanvas(canvasWidth, canvasHeight).getContext('2d')!
      : ctx;

    if (use3DTilt) {
      targetCtx.clearRect(0, 0, canvasWidth, canvasHeight);
    }

    targetCtx.save();
    targetCtx.globalAlpha = screenAlpha;

    // 4. Calibrated 3-Tier Grounded Elevation Shadow
    if (canvasStyle.shadowIntensity > 0 && effectiveMode !== 'full-bleed') {
      const cachedShadow = getCachedGroundedShadowLayer(
        canvasWidth,
        canvasHeight,
        frameRect,
        scaledRadius,
        canvasStyle.shadowIntensity,
        surfaceMeta.isLight,
        surfaceMeta.shadowTint
      );
      targetCtx.drawImage(cachedShadow, 0, 0);
    }

    // 5. Clipped Screen Frame (Chrome + Zoomed Video + Synthetic Cursor + Annotations)
    const activeFrame =
      effectiveMode === 'full-bleed'
        ? 'none'
        : canvasStyle.deviceFrame ?? (canvasStyle.macWindowChrome ? 'macos-sonoma' : 'none');

    targetCtx.save();
    roundedRectPath(targetCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
    targetCtx.clip();

    if (
      activeFrame === 'macos-sonoma' ||
      activeFrame === 'windows-11' ||
      activeFrame === 'minimal-browser'
    ) {
      drawDeviceFrameChrome(
        targetCtx,
        activeFrame,
        frameRect,
        canvasStyle.macWindowTitle ?? '',
        canvasStyle.browserUrl ?? '',
        scaledRadius,
        canvasHeight,
        chromePolarity,
        canvasStyle.showWindowTitle ?? Boolean(canvasStyle.macWindowTitle?.trim())
      );
    }

    if (sources.screenVideo) {
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.rect(frameRect.x, frameRect.videoY, frameRect.width, frameRect.videoHeight);
      targetCtx.clip();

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
      if (project.media.captureSource === 'audio') {
        const cx = frameRect.x + frameRect.width / 2;
        const cy = frameRect.videoY + frameRect.videoHeight / 2;
        const scale = Math.max(0.5, frameRect.height / 640);
        targetCtx.save();
        targetCtx.fillStyle = '#7C8DF2';
        const bars = 9;
        const barW = 8 * scale;
        const gap = 8 * scale;
        const totalW = bars * barW + (bars - 1) * gap;
        for (let i = 0; i < bars; i++) {
          const phase = (timelineMs / 240 + i * 0.65) % (Math.PI * 2);
          const h = (18 + Math.abs(Math.sin(phase)) * 42) * scale;
          const bx = cx - totalW / 2 + i * (barW + gap);
          const by = cy - 16 * scale - h / 2;
          roundedRectPath(targetCtx, bx, by, barW, h, 4 * scale);
          targetCtx.fill();
        }
        targetCtx.fillStyle = '#F4F4F5';
        targetCtx.font = `600 ${Math.round(20 * scale)}px Inter, system-ui, sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.textBaseline = 'top';
        targetCtx.fillText(project.title || 'Voice Recording', cx, cy + 28 * scale);
        targetCtx.restore();
      }
    }
    targetCtx.restore();

    // Outer hardware/glass bezels
    if (
      activeFrame === 'macbook-pro' ||
      activeFrame === 'iphone-16-pro' ||
      activeFrame === 'glass-bezel'
    ) {
      drawDeviceFrameChrome(
        targetCtx,
        activeFrame,
        frameRect,
        canvasStyle.macWindowTitle ?? '',
        canvasStyle.browserUrl ?? '',
        scaledRadius,
        canvasHeight,
        chromePolarity,
        canvasStyle.showWindowTitle ?? false
      );
    }

    // 6. Surface-Polarized Hairline Border
    if ((canvasStyle.insetBorder || activeFrame === 'minimal') && effectiveMode !== 'full-bleed') {
      targetCtx.save();
      roundedRectPath(targetCtx, frameRect.x, frameRect.y, frameRect.width, frameRect.height, scaledRadius);
      targetCtx.lineWidth =
        activeFrame === 'minimal'
          ? Math.max(1.25, (canvasHeight / 720) * 1.5)
          : Math.max(1, canvasHeight / 720);
      targetCtx.strokeStyle = surfaceMeta.borderColor;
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

  // 7. Webcam Layer (Unified Canonical Solver for Floating, Split, Presenter, Vertical Stack, Camera Focus)
  let renderedCameraBox: { x: number; y: number; width: number; height: number } | null = null;

  if (activeWebcamSource) {
    const padPx = getSafeMarginPx(canvasWidth, canvasHeight);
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
        scaledRadius || (canvasHeight / 720) * 14,
        webcamConfig,
        canvasHeight,
        false,
        surfaceMeta.isLight
      );
      ctx.restore();
      renderedCameraBox = { x: padPx, y: padPx, width: boxW, height: boxH };
    } else if (splitCamRegion && splitMix > 0.15) {
      const camRadius = Math.min(splitCamRegion.width, splitCamRegion.height) * ((webcamConfig.cornerRadius ?? 14) / 100);
      ctx.save();
      ctx.globalAlpha = Math.min(1, splitMix * 1.15);
      drawWebcamInBox(
        ctx,
        activeWebcamSource,
        splitCamRegion.x,
        splitCamRegion.y,
        splitCamRegion.width,
        splitCamRegion.height,
        Math.max(scaledRadius, camRadius),
        webcamConfig,
        canvasHeight,
        false,
        surfaceMeta.isLight
      );
      ctx.restore();
      renderedCameraBox = splitCamRegion;
    } else {
      const pipScale = Math.max(0, 1 - screenOnlyMix);
      if (pipScale > 0.05) {
        const camBox = computeFloatingCameraBox(
          canvasWidth,
          canvasHeight,
          webcamConfig,
          activePlacement,
          camera.scale,
          pipScale
        );
        drawWebcamInBox(
          ctx,
          activeWebcamSource,
          camBox.x,
          camBox.y,
          camBox.width,
          camBox.height,
          camBox.radius,
          webcamConfig,
          canvasHeight,
          webcamConfig.bgMode === 'cutout',
          surfaceMeta.isLight
        );
        renderedCameraBox = {
          x: camBox.x,
          y: camBox.y,
          width: camBox.width,
          height: camBox.height,
        };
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

  // 9. Burned-In AI Captions (avoids overlapping active camera box!)
  drawCaptions(
    ctx,
    canvasWidth,
    canvasHeight,
    sourceTimeMs,
    project.transcript,
    project.captionConfig,
    renderedCameraBox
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
  const totalEditedMs = project.clips.reduce((acc, c) => acc + getClipDurationMs(c), 0);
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

  // 13. Preview-only Safe Area Guides (never drawn in exports)
  if (options?.showSafeAreaGuides) {
    drawSafeAreaGuides(ctx, canvasWidth, canvasHeight, aspectRatio);
  }

  return { camera, frameRect };
}
