import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { projectSourcePointToCanvas } from '../../engine/compositor/cursorRenderer';
import { computeScreenFrameRect } from '../../engine/compositor/renderFrame';
import { solveCameraTransform } from '../../engine/compositor/springMath';
import { getCanvasDimensions, mapTimelineToSource } from '../../engine/compositor/timelineMath';
import { useProjectStore } from '../../store/useProjectStore';
import {
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_LOWER_THIRD,
  DEFAULT_SOURCE_CROP,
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
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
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

  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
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
    '720p'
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
      setSnapGuides({ x: false, y: false });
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
      setSnapGuides({ x: false, y: false });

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

  // Webcam PiP box calculation matching renderFrame.ts
  const showWebcamHandle =
    Boolean(project.media.webcamBlobId) &&
    project.webcamConfig.enabled &&
    !(project.layoutSegments ?? []).some(
      (s) => currentTimeMs >= s.startTimeMs && currentTimeMs <= s.endTimeMs && s.layout !== 'pip'
    );

  let webcamBoxPct: { left: number; top: number; width: number; height: number; cxNorm: number; cyNorm: number } | null = null;
  if (showWebcamHandle) {
    const wc = project.webcamConfig;
    const shortEdge = Math.min(baseDims.width, baseDims.height);
    let baseSize = (shortEdge * wc.sizePercent) / 100;
    if (wc.autoShrinkOnZoom && camera.scale > 1.05) {
      baseSize *= Math.max(0.72, 1 - (camera.scale - 1) * 0.18);
    }
    let boxW = baseSize;
    let boxH = baseSize;
    if (wc.shape === 'vertical' || wc.bgMode === 'cutout') {
      boxW = baseSize * (wc.bgMode === 'cutout' ? 1.25 : 0.78);
      boxH = baseSize * (wc.bgMode === 'cutout' ? 1.0 : 1.15);
    }
    const margin = Math.max(16, shortEdge * 0.032);
    let cx = margin + boxW / 2;
    let cy = margin + boxH / 2;
    if (wc.corner === 'top-right') {
      cx = baseDims.width - margin - boxW / 2;
      cy = margin + boxH / 2;
    } else if (wc.corner === 'bottom-left') {
      cx = margin + boxW / 2;
      cy = baseDims.height - margin - boxH / 2;
    } else if (wc.corner === 'bottom-right') {
      cx = baseDims.width - margin - boxW / 2;
      cy = baseDims.height - margin - boxH / 2;
    } else if (wc.corner === 'custom') {
      cx = Math.max(boxW / 2 + 8, Math.min(baseDims.width - boxW / 2 - 8, wc.customX * baseDims.width));
      cy = Math.max(boxH / 2 + 8, Math.min(baseDims.height - boxH / 2 - 8, wc.customY * baseDims.height));
    }
    webcamBoxPct = {
      left: ((cx - boxW / 2) / baseDims.width) * 100,
      top: ((cy - boxH / 2) / baseDims.height) * 100,
      width: (boxW / baseDims.width) * 100,
      height: (boxH / baseDims.height) * 100,
      cxNorm: cx / baseDims.width,
      cyNorm: cy / baseDims.height,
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

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[var(--radius-md)]">
      {/* Magnetic Center Alignment Guides */}
      {snapGuides.x && (
        <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px bg-[var(--brand-periwinkle)] shadow-[0_0_6px_rgba(89,111,201,0.75)]" />
      )}
      {snapGuides.y && (
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-[var(--brand-periwinkle)] shadow-[0_0_6px_rgba(89,111,201,0.75)]" />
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
                  setSnapGuides({ x: res.snapX, y: res.snapY });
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
            className={`pointer-events-auto absolute cursor-move rounded-[var(--radius-xs)] transition-colors ${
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
                  className={`absolute w-2.5 h-2.5 rounded-[2px] bg-[var(--brand-porcelain)] border border-[var(--brand-periwinkle)] shadow ${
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
            const origCfg = { ...project.webcamConfig };
            const initCx = webcamBoxPct!.cxNorm;
            const initCy = webcamBoxPct!.cyNorm;
            const computeWebcamMove = (dx: number, dy: number) => {
              let nextX = Math.max(0.06, Math.min(0.94, initCx + dx));
              let nextY = Math.max(0.06, Math.min(0.94, initCy + dy));
              const sx = Math.abs(nextX - 0.5) < 0.015;
              const sy = Math.abs(nextY - 0.5) < 0.015;
              if (sx) nextX = 0.5;
              if (sy) nextY = 0.5;
              return { nextX, nextY, sx, sy };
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
                setSnapGuides({ x: res.sx, y: res.sy });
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
          className="pointer-events-auto absolute border border-[var(--brand-periwinkle)]/55 hover:border-[var(--brand-periwinkle)] rounded-[var(--radius-md)] cursor-move group"
          title="Drag Webcam PiP position or resize corner"
        >
          <div
            onPointerDown={(e) => {
              const origSize = project.webcamConfig.sizePercent;
              runTransactionalDrag(
                e,
                () => () => updateWebcamConfig({ sizePercent: origSize }),
                (dx, dy) => {
                  const next = Math.max(10, Math.min(42, Math.round(origSize + (dx + dy) * 45)));
                  updateWebcamConfig({ sizePercent: next });
                },
                (dx, dy) => {
                  const next = Math.max(10, Math.min(42, Math.round(origSize + (dx + dy) * 45)));
                  updateWebcamConfig({ sizePercent: next });
                }
              );
            }}
            className="opacity-0 group-hover:opacity-100 absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-[2px] bg-[var(--brand-porcelain)] border border-[var(--brand-periwinkle)] shadow cursor-nwse-resize transition-opacity"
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
                setSnapGuides({ x: false, y: snapY });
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
