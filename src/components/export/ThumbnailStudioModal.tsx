import { useEffect, useRef, useState } from 'react';
import { X, Download, Sparkles, LayoutTemplate, Camera } from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import { drawBackground } from '../../engine/compositor/backgrounds';
import { computeScreenFrameRect, renderFrame } from '../../engine/compositor/renderFrame';
import { mapTimelineToSource } from '../../engine/compositor/timelineMath';
import { sanitizeExportFilename } from '../../engine/export/filenameUtils';
import { disposeCameraSegmenter, processWebcamFrame } from '../../engine/vision/cameraSegmenter';
import { useProjectStore } from '../../store/useProjectStore';

type ThumbnailFormat = '16:9' | '9:16';
type ThumbnailLayout = 'split-card' | 'bold-center' | 'corner-badge' | 'editorial';

const DIMENSIONS: Record<ThumbnailFormat, { width: number; height: number; label: string }> = {
  '16:9': { width: 1280, height: 720, label: 'YouTube / X (1280x720)' },
  '9:16': { width: 1080, height: 1920, label: 'Shorts / Reels (1080x1920)' },
};

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Product Demo'];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(trial).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    } else {
      cur = trial;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function ThumbnailStudioModal() {
  const isOpen = useProjectStore((s) => s.isThumbnailModalOpen);
  const setOpen = useProjectStore((s) => s.setThumbnailModalOpen);
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const addToast = useProjectStore((s) => s.addToast);

  const [format, setFormat] = useState<ThumbnailFormat>('16:9');
  const [layout, setLayout] = useState<ThumbnailLayout>('split-card');
  const [eyebrow, setEyebrow] = useState('NEW RELEASE');
  const [headline, setHeadline] = useState('');
  const [accentColor, setAccentColor] = useState('#596FC9');
  const [includeCamCutout, setIncludeCamCutout] = useState(true);
  const [darkScrim, setDarkScrim] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screenVidRef = useRef<HTMLVideoElement | null>(null);
  const webcamVidRef = useRef<HTMLVideoElement | null>(null);
  const segmentedCamRef = useRef<CanvasImageSource | null>(null);
  const [mediaReadyTick, setMediaReadyTick] = useState(0);

  useEffect(() => {
    if (isOpen && project && !headline) {
      setHeadline(project.title || 'Product Launch Demo');
    }
  }, [isOpen, project, headline]);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [isOpen, setOpen]);

  useEffect(() => {
    if (!isOpen || !project) return;
    let cancelled = false;
    const urls: string[] = [];

    const loadVideos = async () => {
      try {
        const rec = await loadMediaBlob(project.media.screenBlobId);
        if (!rec || cancelled) return;
        const url = URL.createObjectURL(rec.blob);
        urls.push(url);
        const sv = document.createElement('video');
        sv.muted = true;
        sv.playsInline = true;
        sv.preload = 'auto';
        sv.src = url;
        await new Promise<void>((res) => {
          sv.onloadeddata = () => res();
          sv.onerror = () => res();
          setTimeout(res, 1500);
        });
        const mapping = mapTimelineToSource(project.clips, currentTimeMs);
        const rawSeekSec = mapping ? mapping.sourceTimeMs / 1000 : 0;
        const safeSeekSec =
          rawSeekSec < 0.01 && Number.isFinite(sv.duration) && sv.duration > 0.05
            ? 0.005
            : rawSeekSec;
        if (safeSeekSec > 0) {
          sv.currentTime = safeSeekSec;
          await new Promise<void>((res) => {
            sv.onseeked = () => res();
            setTimeout(res, 400);
          });
        }
        if (cancelled) return;
        screenVidRef.current = sv;

        if (project.media.webcamBlobId) {
          const camRec = await loadMediaBlob(project.media.webcamBlobId);
          if (camRec && !cancelled) {
            const camUrl = URL.createObjectURL(camRec.blob);
            urls.push(camUrl);
            const wv = document.createElement('video');
            wv.muted = true;
            wv.playsInline = true;
            wv.src = camUrl;
            await new Promise<void>((res) => {
              wv.onloadeddata = () => res();
              wv.onerror = () => res();
              setTimeout(res, 800);
            });
            if (mapping) {
              wv.currentTime = mapping.sourceTimeMs / 1000;
              await new Promise<void>((res) => {
                wv.onseeked = () => res();
                setTimeout(res, 250);
              });
            }
            if (!cancelled) {
              webcamVidRef.current = wv;
              if (project.webcamConfig.bgMode !== 'original') {
                segmentedCamRef.current = await processWebcamFrame(wv, project.webcamConfig).catch(
                  () => null
                );
              } else {
                segmentedCamRef.current = null;
              }
            }
          }
        }
        if (!cancelled) setMediaReadyTick((t) => t + 1);
      } catch {
        // Fallback background still renders cleanly
      }
    };

    void loadVideos();
    return () => {
      cancelled = true;
      screenVidRef.current = null;
      webcamVidRef.current = null;
      if (segmentedCamRef.current) {
        segmentedCamRef.current = null;
        disposeCameraSegmenter();
      }
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [isOpen, project, currentTimeMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isOpen || !project || !canvas) return;
    const { width: W, height: H } = DIMENSIONS[format];
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Render base studio background + screen mockup
    const sv = screenVidRef.current;
    const thumbProject = {
      ...project,
      canvasStyle: {
        ...project.canvasStyle,
        aspectRatio: format,
      },
      captionConfig: project.captionConfig
        ? { ...project.captionConfig, enabled: false }
        : undefined,
      webcamConfig: { ...project.webcamConfig, enabled: false },
    };

    if (sv && sv.readyState >= 2) {
      if (layout === 'split-card') {
        drawBackground(ctx, W, H, thumbProject.canvasStyle, undefined, currentTimeMs);
        ctx.save();
        ctx.translate(W * 0.24, H * 0.04);
        ctx.scale(0.78, 0.78);
        const rect = computeScreenFrameRect(
          W,
          H,
          thumbProject.media.width,
          thumbProject.media.height,
          thumbProject
        );
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 42;
        ctx.shadowOffsetY = 20;
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.videoY, rect.width, rect.videoHeight, 22);
        ctx.clip();
        const crop = thumbProject.canvasStyle.sourceCrop;
        const vidW = sv.videoWidth || thumbProject.media.width || 1920;
        const vidH = sv.videoHeight || thumbProject.media.height || 1080;
        const cl = Math.max(0, Math.min(0.45, crop?.left ?? 0));
        const cr = Math.max(0, Math.min(0.45, crop?.right ?? 0));
        const ct = Math.max(0, Math.min(0.45, crop?.top ?? 0));
        const cb = Math.max(0, Math.min(0.45, crop?.bottom ?? 0));
        const sx = Math.round(vidW * cl);
        const sy = Math.round(vidH * ct);
        const sw = Math.max(10, Math.round(vidW * (1 - cl - cr)));
        const sh = Math.max(10, Math.round(vidH * (1 - ct - cb)));
        ctx.drawImage(sv, sx, sy, sw, sh, rect.x, rect.videoY, rect.width, rect.videoHeight);
        ctx.restore();
      } else {
        renderFrame(
          ctx,
          thumbProject,
          currentTimeMs,
          { screenVideo: sv },
          W,
          H
        );
      }
    } else {
      drawBackground(ctx, W, H, thumbProject.canvasStyle, undefined, currentTimeMs);
    }

    // 2. Scrim overlay for editorial punch
    if (darkScrim) {
      const grad =
        layout === 'split-card'
          ? ctx.createLinearGradient(0, 0, W * 0.75, 0)
          : ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, 'rgba(9, 9, 11, 0.78)');
      grad.addColorStop(0.55, 'rgba(9, 9, 11, 0.42)');
      grad.addColorStop(1, 'rgba(9, 9, 11, 0.75)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // 3. Headline + Eyebrow typography
    const safeHeadline = headline.trim() || project.title || 'Product Demo';
    const isVert = format === '9:16';
    const fontSize = isVert ? 82 : layout === 'bold-center' ? 76 : 64;
    ctx.save();
    ctx.font = `800 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    ctx.textBaseline = 'top';

    const maxTextW =
      layout === 'split-card' && !isVert ? W * 0.48 : W * 0.8;
    const lines = wrapLines(ctx, safeHeadline, maxTextW, 3);
    const lineH = fontSize * 1.12;

    let textX = W * 0.07;
    let textY = H * 0.28;
    if (layout === 'bold-center') {
      ctx.textAlign = 'center';
      textX = W * 0.5;
      textY = H * 0.5 - (lines.length * lineH) / 2;
    } else if (layout === 'corner-badge') {
      textX = W * 0.06;
      textY = H * 0.62;
    } else if (layout === 'editorial') {
      textX = W * 0.07;
      textY = H * 0.14;
    }

    if (eyebrow.trim()) {
      const tag = eyebrow.trim().toUpperCase();
      ctx.save();
      ctx.font = `700 ${Math.round(fontSize * 0.26)}px Inter, system-ui, sans-serif`;
      const tagMetrics = ctx.measureText(tag);
      const pillW = tagMetrics.width + 28;
      const pillH = Math.round(fontSize * 0.48);
      const pillX = layout === 'bold-center' ? textX - pillW / 2 : textX;
      const pillY = Math.max(24, textY - pillH - 18);

      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, pillX + pillW / 2, pillY + pillH / 2 + 1);
      ctx.restore();
    }

    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#ffffff';
    lines.forEach((line, idx) => {
      ctx.fillText(line, textX, textY + idx * lineH);
    });
    ctx.restore();

    // 4. Optional Camera Cutout Ring Badge (respects AI segmentation when active)
    const camSource = segmentedCamRef.current ?? webcamVidRef.current;
    const rawWv = webcamVidRef.current;
    if (includeCamCutout && rawWv && rawWv.readyState >= 2 && camSource) {
      const r = isVert ? 130 : 108;
      const cx = layout === 'bold-center' ? W * 0.5 : W - r - 48;
      const cy = layout === 'bold-center' ? H - r - 44 : H - r - 44;
      ctx.save();
      if (!segmentedCamRef.current) {
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 28;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
        ctx.fillStyle = accentColor;
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
      }
      const aspect = (rawWv.videoWidth || 16) / Math.max(1, rawWv.videoHeight || 9);
      const drawW = aspect >= 1 ? r * 2 * aspect : r * 2;
      const drawH = aspect >= 1 ? r * 2 : (r * 2) / aspect;
      ctx.drawImage(camSource, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      ctx.restore();
    }
  }, [
    isOpen,
    project,
    format,
    layout,
    eyebrow,
    headline,
    accentColor,
    includeCamCutout,
    darkScrim,
    currentTimeMs,
    mediaReadyTick,
  ]);

  if (!isOpen || !project) return null;

  const handleDownload = (mime: 'image/png' | 'image/webp', ext: 'png' | 'webp') => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = sanitizeExportFilename(`${project.title || 'framely'}-cover`, ext);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        addToast(
          `Downloaded ${DIMENSIONS[format].width}x${DIMENSIONS[format].height} ${ext.toUpperCase()} cover`,
          'success'
        );
      },
      mime,
      0.95
    );
  };

  return (
    <div
      data-testid="thumbnail-studio-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="thumbnail-studio-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-4xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] shadow-[var(--shadow-dialog)] overflow-hidden flex flex-col max-h-[calc(100vh-2rem)]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--divider-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--text-accent)]" />
            <h2 id="thumbnail-studio-title" className="text-sm font-semibold text-[var(--text-primary)]">
              Cover & Thumbnail Studio
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
              {DIMENSIONS[format].width}x{DIMENSIONS[format].height}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close cover thumbnail studio"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_280px] overflow-y-auto">
          {/* Live Cover Preview */}
          <div className="p-5 bg-[var(--bg-canvas)] flex items-center justify-center">
            <canvas
              ref={canvasRef}
              data-testid="thumbnail-studio-canvas"
              className="max-w-full max-h-[420px] rounded-[var(--radius-md)] border border-[var(--border-subtle)] shadow-2xl object-contain"
            />
          </div>

          {/* Controls */}
          <div className="p-4 border-l border-[var(--divider-subtle)] space-y-4 text-xs">
            <div className="space-y-1.5">
              <span className="text-[var(--text-secondary)] font-medium">Canvas Size</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['16:9', '9:16'] as ThumbnailFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormat(fmt)}
                    className={`py-1.5 rounded-[var(--radius-sm)] border font-medium cursor-pointer transition-colors ${
                      format === fmt
                        ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {fmt === '16:9' ? '1280x720' : '1080x1920'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1">
                <LayoutTemplate className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                Cover Layout
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['split-card', 'Split Card'],
                    ['bold-center', 'Bold Center'],
                    ['corner-badge', 'Lower Left'],
                    ['editorial', 'Editorial Top'],
                  ] as [ThumbnailLayout, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLayout(id)}
                    className={`py-1.5 px-2 rounded-[var(--radius-sm)] border text-[11px] font-medium cursor-pointer transition-colors ${
                      layout === id
                        ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[var(--text-secondary)] block">Eyebrow Pill</label>
              <input
                type="text"
                value={eyebrow}
                onChange={(e) => setEyebrow(e.target.value)}
                placeholder="NEW RELEASE"
                className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--action-primary)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[var(--text-secondary)] block">Cover Headline</label>
              <textarea
                data-testid="thumbnail-headline-input"
                rows={2}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Ship faster with clean demos..."
                className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--action-primary)] resize-none"
              />
            </div>

            <div className="flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-primary)]">Accent Color</span>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-6 h-5 bg-transparent cursor-pointer"
              />
            </div>

            <label className="flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
              <span className="text-[var(--text-primary)]">Contrast Scrim</span>
              <input
                type="checkbox"
                checked={darkScrim}
                onChange={(e) => setDarkScrim(e.target.checked)}
                className="accent-[var(--action-primary)] w-3.5 h-3.5"
              />
            </label>

            {project.media.webcamBlobId && (
              <label className="flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                <span className="text-[var(--text-primary)] flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  Webcam Badge
                </span>
                <input
                  type="checkbox"
                  checked={includeCamCutout}
                  onChange={(e) => setIncludeCamCutout(e.target.checked)}
                  className="accent-[var(--action-primary)] w-3.5 h-3.5"
                />
              </label>
            )}

            <div className="pt-2 space-y-2">
              <button
                type="button"
                data-testid="download-thumbnail-png"
                onClick={() => handleDownload('image/png', 'png')}
                className="w-full py-2.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG ({DIMENSIONS[format].width}x{DIMENSIONS[format].height})
              </button>
              <button
                type="button"
                onClick={() => handleDownload('image/webp', 'webp')}
                className="w-full py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                Download WebP
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
