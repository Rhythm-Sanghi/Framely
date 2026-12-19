import {
  clampWebcamSize,
  createPlacementFromWebcam,
  type AspectCameraPlacement,
  type AspectRatio,
  type CompositionLayoutMode,
  type LayoutSegment,
  type Project,
  type WebcamConfig,
} from '../../types/project';

export interface CameraBox {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  cxNorm: number;
  cyNorm: number;
  radius: number;
}

export interface RectRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isPresetOriginLayoutSegment(seg: LayoutSegment): boolean {
  return seg.origin === 'preset' || seg.id.startsWith('lay_shorts_');
}

export function hasLegacyPresetLayoutSegments(project: Project): boolean {
  return (project.layoutSegments ?? []).some(isPresetOriginLayoutSegment);
}

export function resolveAspectCameraPlacement(project: Project): AspectCameraPlacement {
  const aspect = project.canvasStyle.aspectRatio;
  const saved = project.webcamConfig.aspectPlacements?.[aspect];
  if (saved) {
    return {
      visible: saved.visible,
      corner: saved.corner,
      customX: saved.customX,
      customY: saved.customY,
      sizePercent: clampWebcamSize(saved.sizePercent),
      shape: saved.shape,
    };
  }
  return createPlacementFromWebcam(project.webcamConfig);
}

export function resolveCompositionLayoutForAspect(
  project: Project,
  aspect: AspectRatio = project.canvasStyle.aspectRatio
): CompositionLayoutMode {
  return project.canvasStyle.compositionByAspect?.[aspect] ?? project.canvasStyle.compositionLayout ?? 'floating';
}

export function getActiveLayoutSegmentAtTime(
  segments: LayoutSegment[] | undefined,
  tMs: number,
  aspectRatio?: AspectRatio
): LayoutSegment | null {
  if (!segments || segments.length === 0) return null;
  let preset: LayoutSegment | null = null;
  for (const seg of segments) {
    if (tMs >= seg.startTimeMs && tMs <= seg.endTimeMs) {
      if (!isPresetOriginLayoutSegment(seg)) return seg;
      if (!aspectRatio || aspectRatio === '9:16') preset ??= seg;
    }
  }
  return preset;
}

export function resolveSceneLayout(
  project: Project,
  timelineMs: number
): CompositionLayoutMode | 'screen-only' {
  if (project.trackSettings?.layout?.hidden) {
    return resolveCompositionLayoutForAspect(project);
  }
  const segment = getActiveLayoutSegmentAtTime(
    project.layoutSegments,
    timelineMs,
    project.canvasStyle.aspectRatio
  );
  if (!segment) return resolveCompositionLayoutForAspect(project);
  return segment.layout === 'pip' ? 'floating' : segment.layout;
}

export function getSafeMarginPx(canvasWidth: number, canvasHeight: number): number {
  const shortEdge = Math.min(canvasWidth, canvasHeight);
  return Math.max(canvasHeight * 0.022, shortEdge * 0.034);
}

/**
 * Computes the canonical floating camera bounding box in canvas pixels.
 * Shared identically by preview compositor, on-canvas overlay drag handles, and all exporters.
 */
export function computeFloatingCameraBox(
  canvasWidth: number,
  canvasHeight: number,
  config: WebcamConfig,
  placement: AspectCameraPlacement,
  cameraScale = 1,
  scaleAnim = 1
): CameraBox {
  const shortEdge = Math.min(canvasWidth, canvasHeight);
  const clampedSizePct = clampWebcamSize(placement.sizePercent);
  let baseSize = ((shortEdge * clampedSizePct) / 100) * scaleAnim;

  if (config.autoShrinkOnZoom && cameraScale > 1.05) {
    const shrinkFactor = Math.max(0.74, 1 - (cameraScale - 1) * 0.16);
    baseSize *= shrinkFactor;
  }

  let boxW = baseSize;
  let boxH = baseSize;
  if (config.bgMode === 'cutout') {
    boxW = baseSize * 1.22;
    boxH = baseSize * 1.0;
  } else if (placement.shape === 'vertical') {
    boxW = baseSize * 0.78;
    boxH = baseSize * 1.12;
  } else if (placement.shape === 'rounded') {
    boxW = baseSize * 1.15;
    boxH = baseSize;
  }

  const margin = getSafeMarginPx(canvasWidth, canvasHeight);
  // Guarantee box fits inside safe margins even on small canvases
  const maxAvailW = Math.max(24, canvasWidth - margin * 2);
  const maxAvailH = Math.max(24, canvasHeight - margin * 2);
  if (boxW > maxAvailW || boxH > maxAvailH) {
    const fit = Math.min(maxAvailW / boxW, maxAvailH / boxH);
    boxW *= fit;
    boxH *= fit;
  }

  let cx = margin + boxW / 2;
  let cy = margin + boxH / 2;

  switch (placement.corner) {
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
    case 'custom': {
      const minX = margin + boxW / 2;
      const maxX = Math.max(minX, canvasWidth - margin - boxW / 2);
      const minY = margin + boxH / 2;
      const maxY = Math.max(minY, canvasHeight - margin - boxH / 2);
      cx = Math.max(minX, Math.min(maxX, placement.customX * canvasWidth));
      cy = Math.max(minY, Math.min(maxY, placement.customY * canvasHeight));
      break;
    }
  }

  const x = cx - boxW / 2;
  const y = cy - boxH / 2;
  const minSide = Math.min(boxW, boxH);
  const radiusPct = Math.max(0, Math.min(50, config.cornerRadius ?? 18)) / 100;
  const radius =
    placement.shape === 'circle'
      ? minSide / 2
      : placement.shape === 'square'
      ? minSide * Math.min(0.12, radiusPct)
      : minSide * radiusPct;

  return {
    x,
    y,
    width: boxW,
    height: boxH,
    cx,
    cy,
    cxNorm: cx / Math.max(1, canvasWidth),
    cyNorm: cy / Math.max(1, canvasHeight),
    radius,
  };
}

export function computeSplitOrPresenterRegions(
  layoutMode: 'split' | 'vertical-stack' | 'presenter',
  canvasWidth: number,
  canvasHeight: number,
  paddingPercent: number
): { screenRegion: RectRegion; camRegion: RectRegion } {
  const isVertical = canvasHeight > canvasWidth;
  const shortEdge = Math.min(canvasWidth, canvasHeight);
  const margin = Math.max(getSafeMarginPx(canvasWidth, canvasHeight), (shortEdge * paddingPercent) / 100);
  const gap = Math.max(12, shortEdge * 0.026);

  if (layoutMode === 'vertical-stack' || (layoutMode === 'split' && isVertical)) {
    const topRatio = layoutMode === 'vertical-stack' ? 0.58 : 0.61;
    const screenH = Math.round(canvasHeight * topRatio);
    const camY = screenH + gap * 0.35;
    const camAvailH = Math.max(40, canvasHeight - camY - margin);
    const camAvailW = Math.max(40, canvasWidth - margin * 2);
    const camW = layoutMode === 'vertical-stack' ? Math.min(camAvailW, camAvailH * 1.35) : camAvailW;
    return {
      screenRegion: { x: 0, y: 0, width: canvasWidth, height: screenH },
      camRegion: {
        x: (canvasWidth - camW) / 2,
        y: camY,
        width: camW,
        height: camAvailH,
      },
    };
  }

  if (layoutMode === 'presenter') {
    if (isVertical) {
      const screenH = Math.round(canvasHeight * 0.54);
      const camW = Math.min(canvasWidth - margin * 2, canvasWidth * 0.56);
      const camH = Math.min(canvasHeight - screenH - margin * 2.4, camW * 1.1);
      return {
        screenRegion: { x: 0, y: margin * 0.5, width: canvasWidth, height: screenH },
        camRegion: {
          x: (canvasWidth - camW) / 2,
          y: screenH + margin * 0.7,
          width: camW,
          height: camH,
        },
      };
    }
    const leftW = Math.round(canvasWidth * 0.72);
    const rightAvailW = Math.max(40, canvasWidth - leftW - margin - gap * 0.5);
    const camW = Math.min(rightAvailW, canvasWidth * 0.25);
    const camH = Math.min(canvasHeight - margin * 2, camW * 1.18);
    return {
      screenRegion: { x: 0, y: 0, width: leftW, height: canvasHeight },
      camRegion: {
        x: leftW + (canvasWidth - leftW - camW - margin * 0.4) / 2,
        y: (canvasHeight - camH) / 2,
        width: camW,
        height: camH,
      },
    };
  }

  // Landscape / Square Split
  const leftW = Math.round(canvasWidth * 0.65);
  return {
    screenRegion: { x: 0, y: 0, width: leftW, height: canvasHeight },
    camRegion: {
      x: leftW + gap * 0.4,
      y: margin,
      width: Math.max(40, canvasWidth - leftW - margin - gap * 0.4),
      height: Math.max(40, canvasHeight - margin * 2),
    },
  };
}
