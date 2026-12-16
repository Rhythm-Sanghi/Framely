import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  computeFloatingCameraBox,
  resolveAspectCameraPlacement,
  resolveSceneLayout,
} from '../../engine/compositor/cameraLayout';
import { projectSourcePointToCanvas } from '../../engine/compositor/cursorRenderer';
import { computeScreenFrameRect } from '../../engine/compositor/renderFrame';
import { solveCameraTransform } from '../../engine/compositor/springMath';
import { getCanvasDimensions, mapTimelineToSource } from '../../engine/compositor/timelineMath';
import { useProjectStore } from '../../store/useProjectStore';
import {
  clampWebcamSize,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_LOWER_THIRD,
  DEFAULT_SOURCE_CROP,
  DEFAULT_STAGE_TRANSFORM,
  type AnnotationSegment,
} from '../../types/project';

type HandleCorner = 'nw' | 'ne' | 'sw' | 'se';

export function CanvasOverlayController({
  stageElement,
  isPlaying,
}: {
  stageElement: HTMLCanvasElement | null;
  isPlaying: boolean;
}) {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => (isPlaying ? 0 : s.currentTimeMs));
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);
  const setSelectedAnnotationId = useProjectStore((s) => s.setSelectedAnnotationId);
  const setSelectedCanvasItem = useProjectStore((s) => s.setSelectedCanvasItem);
  const updateAnnotation = useProjectStore((s) => s.updateAnnotation);
  const updateWebcamConfig = useProjectStore((s) => s.updateWebcamConfig);
  const updateCaptionConfig = useProjectStore((s) => s.updateCaptionConfig);
  const updateLowerThird = useProjectStore((s) => s.updateLowerThird);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const setIsCroppingSource = useProjectStore((s) => s.setIsCroppingSource);
  const activeInspectorTab = useProjectStore((s) => s.activeInspectorTab);

  const [snapGuides, setSnapGuides] = useState<{ xPct: number | null; yPct: number | null }>({
    xPct: null,
    yPct: null,
  });
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
    };
  }, []);

  if (!project || isPlaying || !stageElement) return null;

  const baseDims = getCanvasDimensions(
    project.canvasStyle.aspectRatio,
    project.media.width,
    project.media.height,
    '720p',
    project.canvasStyle.customAspectRatio
  );
  const frameRect = computeScreenFrameRect(
    baseDims.width,
    baseDims.height,
    project.media.width,
    project.media.height,
    project
  );

  const camera = solveCameraTransform(
    project.zoomSegments,
    currentTimeMs,
    project.canvasStyle.springPhysics
  );

  const activeAnnotations = (project.annotations ?? []).filter(
    (ann) => currentTimeMs >= ann.startTimeMs && currentTimeMs <= ann.endTimeMs
  );

  const runTransactionalDrag = (
    e: ReactPointerEvent,
    captureInitial: () => () => void,
    onMoveStep: (dxNormCanvas: number, dyNormCanvas: number, ev: PointerEvent) => void,
    commitFinal: (dxNormCanvas: number, dyNormCanvas: number, ev: PointerEvent) => void
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const rect = stageElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let finished = false;

    const revertToInitial = captureInitial();
    useProjectStore.temporal.getState().pause();

    const cleanupListeners = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      activeDragCleanupRef.current = null;
    };

    const onMove = (ev: PointerEvent) => {
      if (finished) return;
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) moved = true;
      onMoveStep(dx, dy, ev);
    };

    const finishCancel = () => {
      if (finished) return;
      finished = true;
      cleanupListeners();
      setSnapGuides({ xPct: null, yPct: null });
      try {
        revertToInitial();
      } finally {
        useProjectStore.temporal.getState().resume();
      }
    };

    const onCancel = () => finishCancel();

    const onUp = (ev: PointerEvent) => {
      if (finished) return;
      finished = true;
      cleanupListeners();
      setSnapGuides({ xPct: null, yPct: null });

      if (!moved) {
        try {
          revertToInitial();
        } finally {
          useProjectStore.temporal.getState().resume();
        }
        return;
      }

      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      try {
        revertToInitial();
      } finally {
        useProjectStore.temporal.getState().resume();
      }
      commitFinal(dx, dy, ev);
    };

    activeDragCleanupRef.current = finishCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const computeAnnNext = (
    orig: AnnotationSegment,
    mode: 'move' | HandleCorner,
    dxCanvas: number,
    dyCanvas: number
  ) => {
    const scaleX = (frameRect.width * camera.scale) / baseDims.width;
    const scaleY = (frameRect.videoHeight * camera.scale) / baseDims.height;
    const dx = dxCanvas / Math.max(0.05, scaleX);
    const dy = dyCanvas / Math.max(0.05, scaleY);

    let x = orig.x;
    let y = orig.y;
    let width = orig.width;
    let height = orig.height;
    let snapX = false;
    let snapY = false;

    if (mode === 'move') {
      x = Math.max(0, Math.min(1 - width, orig.x + dx));
      y = Math.max(0, Math.min(1 - height, orig.y + dy));
      const cx = x + width / 2;
      const cy = y + height / 2;
      if (Math.abs(cx - 0.5) < 0.015) {
        x = 0.5 - width / 2;
        snapX = true;
      }
      if (Math.abs(cy - 0.5) < 0.015) {
        y = 0.5 - height / 2;
        snapY = true;
      }
    } else {
      const minSize = 0.04;
      if (mode.includes('w')) {
        const nextX = Math.max(0, Math.min(orig.x + orig.width - minSize, orig.x + dx));
        width = orig.width + (orig.x - nextX);
        x = nextX;
      }
      if (mode.includes('e')) {
        width = Math.max(minSize, Math.min(1 - orig.x, orig.width + dx));
      }
      if (mode.includes('n')) {
        const nextY = Math.max(0, Math.min(orig.y + orig.height - minSize, orig.y + dy));
        height = orig.height + (orig.y - nextY);
        y = nextY;
      }
      if (mode.includes('s')) {
        height = Math.max(minSize, Math.min(1 - orig.y, orig.height + dy));
      }
    }

    return { patch: { x, y, width, height }, snapX, snapY };
  };

  // Canonical Webcam PiP box calculation shared with renderFrame.ts
  const activePlacement = resolveAspectCameraPlacement(project);
  const activeComposition = resolveSceneLayout(project, currentTimeMs);
  const isFloatingLayout =
    activeComposition === 'floating' ||
    activeComposition === 'full-bleed' ||
    activeComposition === 'focused-crop';

  const showWebcamHandle =
    Boolean(project.media.webcamBlobId) &&
    activePlacement.visible &&
    project.webcamConfig.enabled &&
    isFloatingLayout;

  let webcamBoxPct: { left: number; top: number; width: number; height: number; cxNorm: number; cyNorm: number } | null = null;
  if (showWebcamHandle) {
    const camBox = computeFloatingCameraBox(
      baseDims.width,
      baseDims.height,
      project.webcamConfig,
      activePlacement,
      camera.scale,
      1
    );
    webcamBoxPct = {
      left: (camBox.x / baseDims.width) * 100,
      top: (camBox.y / baseDims.height) * 100,
      width: (camBox.width / baseDims.width) * 100,
      height: (camBox.height / baseDims.height) * 100,
      cxNorm: camBox.cxNorm,
      cyNorm: camBox.cyNorm,
    };
  }

  // Captions handle visibility
  const captionCfg = project.captionConfig ?? DEFAULT_CAPTION_CONFIG;
  const mapping = mapTimelineToSource(project.clips, currentTimeMs);
  const srcMs = mapping?.sourceTimeMs ?? currentTimeMs;
  const hasVisibleCaption =
    captionCfg.enabled &&
    (project.transcript ?? []).some(
      (w) => !w.deleted && srcMs >= w.startMs - 80 && srcMs <= w.endMs + 160
    );

  // Lower-third visibility
  const lt = project.lowerThird ?? DEFAULT_LOWER_THIRD;
  const hasVisibleLowerThird =
    lt.enabled &&
    Boolean(lt.name.trim()) &&
    currentTimeMs >= lt.startTimeMs &&
    currentTimeMs <= lt.startTimeMs + lt.durationMs;

  const showStageHandles =
    activeInspectorTab === 'frame' &&
    !isCroppingSource &&
    activeComposition !== 'full-bleed';
  const curStageTransform = {
    ...DEFAULT_STAGE_TRANSFORM,
    ...project.canvasStyle.stageTransform,
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[var(--radius-md)]">
      {/* Temporary Center / Safe-Area / Neighbor Alignment Guides (preview-only) */}
      {snapGuides.xPct !== null && (
        <div
          data-testid="alignment-guide-x"
          style={{ left: `${snapGuides.xPct}%` }}
          className="absolute top-0 bottom-0 -translate-x-1/2 w-px bg-[var(--brand-periwinkle)] shadow-[0_0_6px_rgba(89,111,201,0.75)]"
        />
      )}
      {snapGuides.yPct !== null && (
        <div
          data-testid="alignment-guide-y"
          style={{ top: `${snapGuides.yPct}%` }}
          className="absolute left-0 right-0 -translate-y-1/2 h-px bg-[var(--brand-periwinkle)] shadow-[0_0_6px_rgba(89,111,201,0.75)]"
        />
      )}

      {/* Direct Canvas Transform Box (active in Frame tab when not cropping) */}
      {showStageHandles && (
        <div
          data-testid="stage-transform-box"
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (project.trackSettings?.video?.locked) return;
            updateCanvasStyle({ stageTransform: { ...DEFAULT_STAGE_TRANSFORM } });
          }}
          onPointerDown={(e) => {
            if (project.trackSettings?.video?.locked) return;
            const orig = { ...curStageTransform };
            const computeStageMove = (dx: number, dy: number) => {
              let nx = Math.max(-0.4, Math.min(0.4, orig.offsetX + dx));
              let ny = Math.max(-0.4, Math.min(0.4, orig.offsetY + dy));
              let xPct: number | null = null;
              let yPct: number | null = null;
              if (Math.abs(nx) < 0.015) {
                nx = 0;
                xPct = 50;
              }
              if (Math.abs(ny) < 0.015) {
                ny = 0;
                yPct = 50;
              }
              return { nx, ny, xPct, yPct };
            };
            runTransactionalDrag(
              e,
              () => () => updateCanvasStyle({ stageTransform: orig }),
              (dx, dy) => {
                const m = computeStageMove(dx, dy);
                setSnapGuides({ xPct: m.xPct, yPct: m.yPct });
                updateCanvasStyle({
                  stageTransform: {
                    ...orig,
                    offsetX: Number(m.nx.toFixed(4)),
                    offsetY: Number(m.ny.toFixed(4)),
                  },
                });
              },
              (dx, dy) => {
                const m = computeStageMove(dx, dy);
                updateCanvasStyle({
                  stageTransform: {
                    ...orig,
                    offsetX: Number(m.nx.toFixed(4)),
                    offsetY: Number(m.ny.toFixed(4)),
                  },
                });
              }
            );
          }}
          style={{
            left: `${(frameRect.x / baseDims.width) * 100}%`,
            top: `${(frameRect.y / baseDims.height) * 100}%`,
            width: `${(frameRect.width / baseDims.width) * 100}%`,
            height: `${(frameRect.height / baseDims.height) * 100}%`,
            transform: `rotate(${curStageTransform.rotationDeg}deg)`,
          }}
          className="pointer-events-auto touch-none absolute border border-dashed border-[var(--brand-periwinkle)]/70 hover:border-[var(--brand-periwinkle)] cursor-move rounded-[var(--radius-sm)]"
          title="Drag frame to reposition (double-click to reset transform)"
        >
          {/* Rotation Handle */}
          <div
            data-testid="stage-rotate-handle"
            aria-label="Rotate screen frame"
            title="Drag to rotate frame (snaps to 0° / 15° increments)"
            onPointerDown={(e) => {
              if (project.trackSettings?.video?.locked) return;
              const orig = { ...curStageTransform };
              const rect = stageElement.getBoundingClientRect();
              const cxPx = rect.left + ((frameRect.x + frameRect.width / 2) / baseDims.width) * rect.width;
              const cyPx = rect.top + ((frameRect.y + frameRect.height / 2) / baseDims.height) * rect.height;
              const computeRot = (ev: PointerEvent) => {
                const rad = Math.atan2(ev.clientY - cyPx, ev.clientX - cxPx);
                let deg = (rad * 180) / Math.PI + 90;
                if (deg > 180) deg -= 360;
                deg = Math.max(-45, Math.min(45, Math.round(deg)));
                for (const anchor of [-45, -30, -15, 0, 15, 30, 45]) {
                  if (Math.abs(deg - anchor) <= 3) {
                    deg = anchor;
                    break;
                  }
                }
                return deg;
              };
              runTransactionalDrag(
                e,
                () => () => updateCanvasStyle({ stageTransform: orig }),
                (_dx, _dy, ev) =>
                  updateCanvasStyle({ stageTransform: { ...orig, rotationDeg: computeRot(ev) } }),
                (_dx, _dy, ev) =>
                  updateCanvasStyle({ stageTransform: { ...orig, rotationDeg: computeRot(ev) } })
              );
            }}
            className="touch-none absolute -top-6 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[var(--brand-periwinkle)] border-2 border-[var(--brand-porcelain)] shadow cursor-grab active:cursor-grabbing before:content-[''] before:absolute before:-inset-2"
          />

          {/* Bottom-right Proportional Scale Handle */}
          <div
            data-testid="stage-scale-handle"
            aria-label="Scale screen frame"
            title="Drag corner to scale screen frame"
            onPointerDown={(e) => {
              if (project.trackSettings?.video?.locked) return;
              const orig = { ...curStageTransform };
              runTransactionalDrag(
                e,
                () => () => updateCanvasStyle({ stageTransform: orig }),
                (dx, dy) => {
                  const nextScale = Math.max(0.4, Math.min(1.6, Number((orig.scale + (dx + dy)).toFixed(3))));
                  updateCanvasStyle({ stageTransform: { ...orig, scale: nextScale } });
                },
                (dx, dy) => {
                  const nextScale = Math.max(0.4, Math.min(1.6, Number((orig.scale + (dx + dy)).toFixed(3))));
                  updateCanvasStyle({ stageTransform: { ...orig, scale: nextScale } });
                }
              );
            }}
            className="touch-none absolute -bottom-2 -right-2 w-4 h-4 rounded-[3px] bg-[var(--brand-porcelain)] border-2 border-[var(--brand-periwinkle)] shadow cursor-nwse-resize before:content-[''] before:absolute before:-inset-3"
          />
        </div>
      )}

      {/* Annotation Overlay Bounding Boxes & Corner Handles */}
      {activeAnnotations.map((ann) => {
        const p0 = projectSourcePointToCanvas(ann.x, ann.y, frameRect, camera);
        const p1 = projectSourcePointToCanvas(
          ann.x + ann.width,
          ann.y + ann.height,
          frameRect,
          camera
        );
        const leftPct = (p0.px / baseDims.width) * 100;
        const topPct = (p0.py / baseDims.height) * 100;
        const widthPct = Math.max(2, ((p1.px - p0.px) / baseDims.width) * 100);
        const heightPct = Math.max(2, ((p1.py - p0.py) / baseDims.height) * 100);
        const isSelected = ann.id === selectedAnnotationId;

        return (
          <div
            key={ann.id}
            data-testid={`canvas-annotation-${ann.id}`}
            onPointerDown={(e) => {
              setSelectedAnnotationId(ann.id);
              if (project.trackSettings?.overlays?.locked) return;
              const snapOrig = { ...ann };
              runTransactionalDrag(
                e,
                () => () =>
                  updateAnnotation(ann.id, {
                    x: snapOrig.x,
                    y: snapOrig.y,
                    width: snapOrig.width,
                    height: snapOrig.height,
                  }),
                (dx, dy) => {
                  const res = computeAnnNext(snapOrig, 'move', dx, dy);
                  setSnapGuides({
                    xPct: res.snapX ? 50 : null,
                    yPct: res.snapY ? 50 : null,
                  });
                  updateAnnotation(ann.id, res.patch);
                },
                (dx, dy) => {
                  const res = computeAnnNext(snapOrig, 'move', dx, dy);
                  updateAnnotation(ann.id, res.patch);
                }
              );
            }}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
            }}
            className={`pointer-events-auto touch-none absolute cursor-move rounded-[var(--radius-xs)] transition-colors ${
              isSelected
                ? 'border-2 border-[var(--brand-periwinkle)] bg-[var(--action-primary)]/10 shadow-[0_0_0_1px_rgba(255,255,255,0.22)]'
                : 'border border-[var(--brand-periwinkle)]/45 hover:border-[var(--brand-periwinkle)]'
            }`}
            title={`Drag to move ${ann.type.replace('-', ' ')}`}
          >
            {isSelected &&
              (['nw', 'ne', 'sw', 'se'] as HandleCorner[]).map((corner) => (
                <div
                  key={corner}
                  onPointerDown={(e) => {
                    if (project.trackSettings?.overlays?.locked) return;
                    const snapOrig = { ...ann };
                    runTransactionalDrag(
                      e,
                      () => () =>
                        updateAnnotation(ann.id, {
                          x: snapOrig.x,
                          y: snapOrig.y,
                          width: snapOrig.width,
                          height: snapOrig.height,
                        }),
                      (dx, dy) => {
                        const res = computeAnnNext(snapOrig, corner, dx, dy);
                        updateAnnotation(ann.id, res.patch);
                      },
                      (dx, dy) => {
                        const res = computeAnnNext(snapOrig, corner, dx, dy);
                        updateAnnotation(ann.id, res.patch);
                      }
                    );
                  }}
                  className={`touch-none absolute w-3.5 h-3.5 rounded-[2px] bg-[var(--brand-porcelain)] border border-[var(--brand-periwinkle)] shadow before:content-[''] before:absolute before:-inset-2 ${
                    corner === 'nw'
                      ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                      : corner === 'ne'
                      ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                      : corner === 'sw'
                      ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                      : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                  }`}
                />
              ))}
          </div>
        );
      })}

      {/* Webcam PiP Drag & Resize Handle */}
      {webcamBoxPct && (
        <div
          onPointerDown={(e) => {
            setSelectedCanvasItem('webcam');
            if (project.trackSettings?.layout?.locked) return;
            const origCfg = { ...project.webcamConfig };
            const initCx = webcamBoxPct!.cxNorm;
            const initCy = webcamBoxPct!.cyNorm;
            const computeWebcamMove = (dx: number, dy: number) => {
              let nextX = Math.max(0.06, Math.min(0.94, initCx + dx));
              let nextY = Math.max(0.06, Math.min(0.94, initCy + dy));
              let xPct: number | null = null;
              let yPct: number | null = null;
              const frameRightNorm = (frameRect.x + frameRect.width) / baseDims.width;
              const frameLeftNorm = frameRect.x / baseDims.width;
              const frameBottomNorm = (frameRect.y + frameRect.height) / baseDims.height;
              const frameTopNorm = frameRect.y / baseDims.height;
              const halfCamW = webcamBoxPct ? webcamBoxPct.width / 200 : 0.08;
              const halfCamH = webcamBoxPct ? webcamBoxPct.height / 200 : 0.08;

              if (Math.abs(nextX - 0.5) < 0.015) {
                nextX = 0.5;
                xPct = 50;
              } else if (Math.abs(nextX + halfCamW - frameRightNorm) < 0.012) {
                nextX = frameRightNorm - halfCamW;
                xPct = frameRightNorm * 100;
              } else if (Math.abs(nextX - halfCamW - frameLeftNorm) < 0.012) {
                nextX = frameLeftNorm + halfCamW;
                xPct = frameLeftNorm * 100;
              }
              if (Math.abs(nextY - 0.5) < 0.015) {
                nextY = 0.5;
                yPct = 50;
              } else if (Math.abs(nextY + halfCamH - frameBottomNorm) < 0.012) {
                nextY = frameBottomNorm - halfCamH;
                yPct = frameBottomNorm * 100;
              } else if (Math.abs(nextY - halfCamH - frameTopNorm) < 0.012) {
                nextY = frameTopNorm + halfCamH;
                yPct = frameTopNorm * 100;
              }
              return { nextX, nextY, xPct, yPct };
            };
            runTransactionalDrag(
              e,
              () => () =>
                updateWebcamConfig({
                  corner: origCfg.corner,
                  customX: origCfg.customX,
                  customY: origCfg.customY,
                }),
              (dx, dy) => {
                const res = computeWebcamMove(dx, dy);
                setSnapGuides({ xPct: res.xPct, yPct: res.yPct });
                updateWebcamConfig({
                  corner: 'custom',
                  customX: res.nextX,
                  customY: res.nextY,
                });
              },
              (dx, dy) => {
                const res = computeWebcamMove(dx, dy);
                updateWebcamConfig({
                  corner: 'custom',
                  customX: res.nextX,
                  customY: res.nextY,
                });
              }
            );
          }}
          style={{
            left: `${webcamBoxPct.left}%`,
            top: `${webcamBoxPct.top}%`,
            width: `${webcamBoxPct.width}%`,
            height: `${webcamBoxPct.height}%`,
          }}
          data-testid="webcam-overlay-box"
          className="pointer-events-auto touch-none absolute border border-[var(--brand-periwinkle)]/65 hover:border-[var(--brand-periwinkle)] rounded-[var(--radius-md)] cursor-move group"
          title="Drag Webcam PiP position or resize corner"
        >
          <div
            data-testid="webcam-resize-handle"
            aria-label="Resize webcam overlay"
            title="Drag corner to resize camera overlay"
            onPointerDown={(e) => {
              const origSize = activePlacement.sizePercent;
              runTransactionalDrag(
                e,
                () => () => updateWebcamConfig({ sizePercent: origSize }),
                (dx, dy) => {
                  const next = clampWebcamSize(Math.round(origSize + (dx + dy) * 40));
                  updateWebcamConfig({ sizePercent: next });
                },
                (dx, dy) => {
                  const next = clampWebcamSize(Math.round(origSize + (dx + dy) * 40));
                  updateWebcamConfig({ sizePercent: next });
                }
              );
            }}
            className="touch-none opacity-90 hover:opacity-100 active:scale-110 absolute -bottom-2 -right-2 w-4 h-4 rounded-[3px] bg-[var(--brand-porcelain)] border-2 border-[var(--brand-periwinkle)] shadow cursor-nwse-resize transition-transform before:content-[''] before:absolute before:-inset-3"
          />
        </div>
      )}

      {/* Draggable Caption Vertical Position Handle */}
      {hasVisibleCaption && (
        <div
          onPointerDown={(e) => {
            const origPos = captionCfg.verticalPosition;
            runTransactionalDrag(
              e,
              () => () => updateCaptionConfig({ verticalPosition: origPos }),
              (_dx, dy) => {
                let next = Math.max(12, Math.min(92, Math.round(origPos + dy * 100)));
                const snapY = Math.abs(next - 50) <= 2;
                if (snapY) next = 50;
                setSnapGuides({ xPct: null, yPct: snapY ? 50 : null });
                updateCaptionConfig({ verticalPosition: next });
              },
              (_dx, dy) => {
                let next = Math.max(12, Math.min(92, Math.round(origPos + dy * 100)));
                if (Math.abs(next - 50) <= 2) next = 50;
                updateCaptionConfig({ verticalPosition: next });
              }
            );
          }}
          style={{ top: `${captionCfg.verticalPosition}%` }}
          className="pointer-events-auto absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-6 py-3 rounded-[var(--radius-sm)] border border-dashed border-[var(--brand-periwinkle)]/50 hover:border-[var(--brand-periwinkle)] hover:bg-[var(--action-primary)]/10 cursor-ns-resize transition-colors"
          title="Drag vertically to reposition captions"
        />
      )}

      {/* Draggable Speaker Lower-Third Position Handle */}
      {hasVisibleLowerThird && (
        <div
          onPointerDown={(e) => {
            setSelectedCanvasItem('lower-third');
            const origPos = lt.position;
            const rect = stageElement.getBoundingClientRect();
            const mapClientToPos = (ev: PointerEvent) => {
              const rx = (ev.clientX - rect.left) / Math.max(1, rect.width);
              const ry = (ev.clientY - rect.top) / Math.max(1, rect.height);
              if (ry < 0.45) return 'top-left' as const;
              return rx > 0.5 ? ('bottom-right' as const) : ('bottom-left' as const);
            };
            runTransactionalDrag(
              e,
              () => () => updateLowerThird({ position: origPos }),
              (_dx, _dy, ev) => updateLowerThird({ position: mapClientToPos(ev) }),
              (_dx, _dy, ev) => updateLowerThird({ position: mapClientToPos(ev) })
            );
          }}
          className={`pointer-events-auto absolute w-40 h-14 border border-dashed border-[var(--status-success)]/60 hover:border-[var(--status-success)] rounded-[var(--radius-sm)] cursor-move ${
            lt.position === 'top-left'
              ? 'top-3 left-3'
              : lt.position === 'bottom-right'
              ? 'bottom-3 right-3'
              : 'bottom-3 left-3'
          }`}
          title="Drag to snap Speaker Lower-Third corner"
        />
      )}
      {/* Draggable Source Crop Edge Handles */}
      {isCroppingSource && (
        <div
          style={{
            left: `${(frameRect.x / baseDims.width) * 100}%`,
            top: `${(frameRect.videoY / baseDims.height) * 100}%`,
            width: `${(frameRect.width / baseDims.width) * 100}%`,
            height: `${(frameRect.videoHeight / baseDims.height) * 100}%`,
          }}
          className="pointer-events-auto absolute border-2 border-[var(--status-warning)]/90 bg-[var(--status-warning)]/5"
        >
          {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
            <div
              key={edge}
              data-testid={`crop-handle-${edge}`}
              onPointerDown={(e) => {
                const origCrop = { ...(project.canvasStyle.sourceCrop ?? DEFAULT_SOURCE_CROP) };
                const computeNext = (dx: number, dy: number) => {
                  const next = { ...origCrop };
                  if (edge === 'top') next.top = Math.max(0, Math.min(0.45, origCrop.top + dy));
                  if (edge === 'bottom') next.bottom = Math.max(0, Math.min(0.45, origCrop.bottom - dy));
                  if (edge === 'left') next.left = Math.max(0, Math.min(0.45, origCrop.left + dx));
                  if (edge === 'right') next.right = Math.max(0, Math.min(0.45, origCrop.right - dx));
                  return next;
                };
                runTransactionalDrag(
                  e,
                  () => () => updateCanvasStyle({ sourceCrop: origCrop }),
                  (dx, dy) => updateCanvasStyle({ sourceCrop: computeNext(dx, dy) }),
                  (dx, dy) => updateCanvasStyle({ sourceCrop: computeNext(dx, dy) })
                );
              }}
              className={`absolute bg-[var(--status-warning)] shadow ${
                edge === 'top'
                  ? 'top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-2 rounded-full cursor-ns-resize'
                  : edge === 'bottom'
                  ? 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-12 h-2 rounded-full cursor-ns-resize'
                  : edge === 'left'
                  ? 'left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-12 rounded-full cursor-ew-resize'
                  : 'right-0 top-1/2 -translate-y-1/2 translate-x-1/2 w-2 h-12 rounded-full cursor-ew-resize'
              }`}
              title={`Drag to adjust ${edge} source crop`}
            />
          ))}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsCroppingSource(false);
            }}
            className="absolute top-2 right-2 px-2 py-0.5 rounded-[var(--radius-xs)] bg-[var(--status-warning)] text-[#0C0C0E] text-xs font-semibold shadow cursor-pointer"
          >
            Done Cropping
          </button>
        </div>
      )}
    </div>
  );
}
