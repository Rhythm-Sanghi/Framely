import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { getCanvasDimensions } from '../../engine/compositor/timelineMath';
import { useProjectStore } from '../../store/useProjectStore';

interface StageViewportProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  viewMode: 'fit' | 'actual';
  onStageResize?: (dims: { width: number; height: number; zoomPercent: number }) => void;
  children: (stageStyle: { width: number; height: number; ready: boolean }) => ReactNode;
}

/**
 * Container-measured preview viewport that guarantees 100% unclipped canvas fitting
 * across any display resolution, inspector/timeline resize, aspect ratio, or browser zoom.
 */
export function StageViewport({
  canvasRef,
  viewMode,
  onStageResize,
  children,
}: StageViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const aspectRatio = useProjectStore((s) => s.project?.canvasStyle.aspectRatio ?? '16:9');
  const customAspectRatio = useProjectStore((s) => s.project?.canvasStyle.customAspectRatio);

  const [stageDims, setStageDims] = useState<{
    width: number;
    height: number;
    ready: boolean;
  }>({ width: 640, height: 360, ready: false });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container) return;

    const cs = window.getComputedStyle(container);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const availW = Math.max(120, container.clientWidth - padX);
    const availH = Math.max(80, container.clientHeight - padY);

    const bufW = canvas?.width && canvas.width > 0 ? canvas.width : 1280;
    const bufH = canvas?.height && canvas.height > 0 ? canvas.height : 720;
    const fallbackLogical = getCanvasDimensions(
      aspectRatio,
      bufW,
      bufH,
      '720p',
      customAspectRatio
    );
    const aspect = bufW > 0 && bufH > 0 ? bufW / bufH : fallbackLogical.width / fallbackLogical.height;

    let nextW: number;
    let nextH: number;

    if (viewMode === 'actual') {
      nextW = fallbackLogical.width;
      nextH = fallbackLogical.height;
    } else {
      if (availW / availH > aspect) {
        nextH = Math.floor(availH);
        nextW = Math.min(Math.floor(availW), Math.floor(nextH * aspect));
      } else {
        nextW = Math.floor(availW);
        nextH = Math.min(Math.floor(availH), Math.floor(nextW / aspect));
      }
      nextW = Math.max(64, nextW);
      nextH = Math.max(48, nextH);
    }

    const zoomPercent = Math.max(
      5,
      Math.round((nextW / Math.max(1, fallbackLogical.width)) * 100)
    );

    setStageDims((prev) => {
      if (prev.width === nextW && prev.height === nextH && prev.ready) return prev;
      return { width: nextW, height: nextH, ready: true };
    });

    onStageResize?.({ width: nextW, height: nextH, zoomPercent });
  }, [aspectRatio, canvasRef, customAspectRatio, onStageResize, viewMode]);

  useLayoutEffect(() => {
    measure();

    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ro = new ResizeObserver(() => measure());
    if (container) ro.observe(container);

    let mo: MutationObserver | null = null;
    if (canvas) {
      mo = new MutationObserver(() => measure());
      mo.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
    }

    const onWinResize = () => measure();
    window.addEventListener('resize', onWinResize);
    window.visualViewport?.addEventListener('resize', onWinResize);

    return () => {
      ro.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', onWinResize);
      window.visualViewport?.removeEventListener('resize', onWinResize);
    };
  }, [canvasRef, measure]);

  return (
    <div
      ref={containerRef}
      data-testid="preview-stage-container"
      data-view-mode={viewMode}
      className={`relative flex-1 w-full min-h-0 flex ${
        viewMode === 'actual'
          ? 'overflow-auto p-3 xl:p-4 items-start justify-start'
          : 'overflow-hidden p-1.5 sm:p-2.5 xl:p-4 items-center justify-center'
      }`}
    >
      <div
        data-testid="preview-stage-frame"
        style={{
          width: `${stageDims.width}px`,
          height: `${stageDims.height}px`,
          visibility: stageDims.ready ? 'visible' : 'hidden',
        }}
        className={`relative shrink-0 rounded-[var(--radius-md)] ring-1 ring-[var(--border-subtle)] shadow-[0_10px_36px_rgba(0,0,0,0.42)] ${
          viewMode === 'actual' ? 'm-auto' : ''
        }`}
      >
        {children(stageDims)}
      </div>
    </div>
  );
}
