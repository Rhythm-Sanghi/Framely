import { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  ZoomIn,
  Trash2,
  Wand2,
  AudioLines,
  Sparkles,
  VolumeX,
  Loader2,
  Gauge,
  Flag,
  Snowflake,
} from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import {
  decodeAudioFromBlob,
  detectSilences,
  downsampleToMono16k,
  extractTimelineWaveform,
  type MonoAudioSummary,
} from '../../engine/analysis/audioAnalyzer';
import { suggestZoomsFromMotion } from '../../engine/analysis/motionDetector';
import {
  extractClipFilmstrip,
  getCachedFilmstrip,
  type FilmstripFrame,
} from '../../engine/analysis/thumbnailStrip';
import { getClipTimelineBounds } from '../../engine/compositor/timelineMath';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import type { ClipTransition, PlaybackSpeed } from '../../types/project';

const SPEEDS: PlaybackSpeed[] = [0.5, 1, 1.25, 1.5, 2];

export function TimelineDock() {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const selectedLayoutId = useProjectStore((s) => s.selectedLayoutId);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);
  const timelineZoom = useProjectStore((s) => s.timelineZoom);
  const waveformPeaks = useProjectStore((s) => s.waveformPeaks);
  const detectedSilences = useProjectStore((s) => s.detectedSilences);

  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const setSelectedClipId = useProjectStore((s) => s.setSelectedClipId);
  const setSelectedZoomId = useProjectStore((s) => s.setSelectedZoomId);
  const setSelectedLayoutId = useProjectStore((s) => s.setSelectedLayoutId);
  const setSelectedAnnotationId = useProjectStore((s) => s.setSelectedAnnotationId);
  const updateLayoutSegment = useProjectStore((s) => s.updateLayoutSegment);
  const updateAnnotation = useProjectStore((s) => s.updateAnnotation);
  const setTimelineZoom = useProjectStore((s) => s.setTimelineZoom);
  const addChapter = useProjectStore((s) => s.addChapter);
  const setWaveformPeaks = useProjectStore((s) => s.setWaveformPeaks);
  const setDetectedSilences = useProjectStore((s) => s.setDetectedSilences);

  const splitClipAt = useProjectStore((s) => s.splitClipAt);
  const insertFreezeFrameAt = useProjectStore((s) => s.insertFreezeFrameAt);
  const deleteClip = useProjectStore((s) => s.deleteClip);
  const trimClip = useProjectStore((s) => s.trimClip);
  const setClipSpeed = useProjectStore((s) => s.setClipSpeed);
  const setClipTransition = useProjectStore((s) => s.setClipTransition);
  const deleteLayoutSegment = useProjectStore((s) => s.deleteLayoutSegment);
  const deleteAnnotation = useProjectStore((s) => s.deleteAnnotation);
  const removeSilenceRegions = useProjectStore((s) => s.removeSilenceRegions);
  const addZoomSegment = useProjectStore((s) => s.addZoomSegment);
  const updateZoomSegment = useProjectStore((s) => s.updateZoomSegment);
  const deleteZoomSegment = useProjectStore((s) => s.deleteZoomSegment);
  const setZoomSegments = useProjectStore((s) => s.setZoomSegments);
  const addToast = useProjectStore((s) => s.addToast);

  const audioSummaryRef = useRef<MonoAudioSummary | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const tracksScrollRef = useRef<HTMLDivElement>(null);

  const [isScanningMotion, setIsScanningMotion] = useState(false);
  const [motionPct, setMotionPct] = useState(0);
  const [isDetectingSilence, setIsDetectingSilence] = useState(false);
  const [activeSnapMs, setActiveSnapMs] = useState<number | null>(null);
  const [filmstrips, setFilmstrips] = useState<Record<string, FilmstripFrame[]>>({});
  const [hoverInfo, setHoverInfo] = useState<{
    xPx: number;
    timeMs: number;
    speed: number;
    chapterTitle?: string;
  } | null>(null);

  // Extract lightweight 120x68 filmstrip thumbnails per unique sourceBlobId
  const clipBlobKey = project
    ? Array.from(
        new Set(project.clips.map((c) => c.sourceBlobId ?? project.media.screenBlobId))
      ).join(',')
    : '';
  useEffect(() => {
    if (!project) return;
    const ac = new AbortController();
    const blobIds = clipBlobKey ? clipBlobKey.split(',') : [];

    for (const blobId of blobIds) {
      const existing = getCachedFilmstrip(blobId);
      if (existing) {
        setFilmstrips((prev) => (prev[blobId] === existing ? prev : { ...prev, [blobId]: existing }));
        continue;
      }
      void extractClipFilmstrip(blobId, project.media.durationMs, ac.signal).then((frames) => {
        if (!ac.signal.aborted && frames.length > 0) {
          setFilmstrips((prev) => ({ ...prev, [blobId]: frames }));
        }
      });
    }

    return () => {
      ac.abort();
    };
  }, [project?.id, clipBlobKey, project?.media.durationMs]);

  // Decode audio once per media blob and immediately release full 48kHz stereo buffer
  useEffect(() => {
    if (!project) return;
    let cancelled = false;

    void loadMediaBlob(project.media.screenBlobId).then(async (rec) => {
      if (cancelled || !rec) return;
      const decoded = await decodeAudioFromBlob(rec.blob);
      if (cancelled) return;
      audioSummaryRef.current = decoded ? downsampleToMono16k(decoded) : null;
      const peaks = extractTimelineWaveform(audioSummaryRef.current, project.clips, 480);
      setWaveformPeaks(peaks);
    });

    return () => {
      cancelled = true;
      audioSummaryRef.current = null;
    };
  }, [project?.id, project?.media.screenBlobId]);

  // Recompute waveform peaks whenever clips change
  useEffect(() => {
    if (!project) return;
    const peaks = extractTimelineWaveform(audioSummaryRef.current, project.clips, 480);
    setWaveformPeaks(peaks);
  }, [project?.clips]);

  // Mouse-centered Ctrl+Wheel / Trackpad pinch zoom + horizontal wheel scrolling
  useEffect(() => {
    const el = tracksScrollRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const oldPxPerMs = timelineZoom / 1000;
        const cursorTimeMs = (el.scrollLeft + mouseX) / Math.max(0.001, oldPxPerMs);
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        const nextZoom = Math.max(25, Math.min(240, Math.round(timelineZoom * factor)));
        if (nextZoom !== timelineZoom) {
          setTimelineZoom(nextZoom);
          requestAnimationFrame(() => {
            el.scrollLeft = Math.max(0, cursorTimeMs * (nextZoom / 1000) - mouseX);
          });
        }
      } else if (
        Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
        el.scrollWidth > el.clientWidth
      ) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [timelineZoom, setTimelineZoom]);

  // Paint waveform onto canvas
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || !project) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const totalMs = Math.max(1000, getEditedDurationMs(project.clips));
    const widthPx = Math.max(600, Math.round((totalMs / 1000) * timelineZoom));
    const heightPx = 44;

    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }

    ctx.clearRect(0, 0, widthPx, heightPx);

    if (waveformPeaks.length === 0) return;
    const barW = Math.max(1.5, widthPx / waveformPeaks.length);
    const midY = heightPx / 2;

    ctx.fillStyle = project.audioConfig.muted ? '#52525b' : '#6366f1';
    for (let i = 0; i < waveformPeaks.length; i++) {
      const amp = Math.max(0.06, Math.min(1, waveformPeaks[i] * 1.35));
      const barH = amp * (heightPx - 8);
      const x = (i / waveformPeaks.length) * widthPx;
      ctx.fillRect(x, midY - barH / 2, Math.max(1, barW - 0.8), barH);
    }
  }, [waveformPeaks, timelineZoom, project?.clips, project?.audioConfig.muted]);

  if (!project) return null;

  const totalDurationMs = Math.max(500, getEditedDurationMs(project.clips));
  const pxPerMs = timelineZoom / 1000;
  const trackWidthPx = Math.max(600, Math.round(totalDurationMs * pxPerMs));

  const selectedClip = project.clips.find((c) => c.id === selectedClipId) ?? project.clips[0];
  const chapters = project.chapters ?? [];

  const formatTimeShort = (ms: number) => {
    const clamped = Math.max(0, ms);
    const totalSec = Math.floor(clamped / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${min}:${sec.toString().padStart(2, '0')}.${tenths}`;
  };

  /** Snap a candidate timestamp to playhead, clip cuts, or chapters unless Alt is held. */
  const snapCandidateMs = (
    candidateMs: number,
    altPressed: boolean,
    includePlayhead = true
  ): { snappedMs: number; guideMs: number | null } => {
    if (altPressed) return { snappedMs: candidateMs, guideMs: null };
    const thresholdMs = Math.max(60, 10 / pxPerMs);
    const targets: number[] = [0, totalDurationMs];
    if (includePlayhead) targets.push(currentTimeMs);
    for (let i = 0; i < project.clips.length; i++) {
      const b = getClipTimelineBounds(project.clips, i);
      targets.push(b.startMs, b.endMs);
    }
    for (const ch of chapters) {
      targets.push(ch.timeMs);
    }

    let bestTarget: number | null = null;
    let bestDist = thresholdMs;
    for (const t of targets) {
      const dist = Math.abs(t - candidateMs);
      if (dist <= bestDist) {
        bestDist = dist;
        bestTarget = t;
      }
    }
    if (bestTarget === null) return { snappedMs: candidateMs, guideMs: null };
    return { snappedMs: bestTarget, guideMs: bestTarget };
  };

  const handleScrubPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = e.currentTarget;
    const updateFromEvent = (clientX: number, altKey: boolean) => {
      const rect = container.getBoundingClientRect();
      const x = Math.max(0, Math.min(trackWidthPx, clientX - rect.left));
      const rawMs = x / pxPerMs;
      const { snappedMs, guideMs } = snapCandidateMs(rawMs, altKey, false);
      setActiveSnapMs(guideMs);
      setCurrentTimeMs(snappedMs);
    };

    setIsPlaying(false);
    updateFromEvent(e.clientX, e.altKey);

    const onMove = (ev: PointerEvent) => updateFromEvent(ev.clientX, ev.altKey);
    const onUp = () => {
      setActiveSnapMs(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleDetectSilences = async () => {
    if (!audioSummaryRef.current) {
      addToast('No audio track detected in this video.', 'info');
      return;
    }
    setIsDetectingSilence(true);
    try {
      const silences = detectSilences(
        audioSummaryRef.current,
        project.clips,
        project.audioConfig.silenceThresholdDb,
        project.audioConfig.minSilenceMs
      );
      setDetectedSilences(silences);
      if (silences.length === 0) {
        addToast('No silences found above threshold.', 'info');
      } else {
        addToast(`Detected ${silences.length} silent gap${silences.length === 1 ? '' : 's'}.`, 'success');
      }
    } finally {
      setIsDetectingSilence(false);
    }
  };

  const handleSuggestZooms = async () => {
    setIsScanningMotion(true);
    setMotionPct(0);
    try {
      const rec = await loadMediaBlob(project.media.screenBlobId);
      if (!rec) return;
      const proposals = await suggestZoomsFromMotion(rec.blob, project.clips, setMotionPct);
      if (proposals.length === 0) {
        addToast('No distinct UI motion hotspots found. Try placing zoom keyframes manually.', 'info');
      } else {
        setZoomSegments([...project.zoomSegments, ...proposals]);
        setSelectedZoomId(proposals[0].id);
        addToast(`Added ${proposals.length} smart zoom suggestion${proposals.length === 1 ? '' : 's'}!`, 'success');
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Motion scan failed', 'error');
    } finally {
      setIsScanningMotion(false);
    }
  };

  // Shared magnetic drag handler for segment tracks (Zoom, Overlay, Layout)
  const startRangeDrag = (
    e: React.PointerEvent,
    segId: string,
    mode: 'move' | 'left' | 'right',
    origStart: number,
    origEnd: number,
    minDurMs: number,
    selectFn: (id: string) => void,
    updateFn: (id: string, patch: { startTimeMs?: number; endTimeMs?: number }) => void
  ) => {
    e.stopPropagation();
    selectFn(segId);

    const startX = e.clientX;
    const dur = origEnd - origStart;

    const onMove = (ev: PointerEvent) => {
      const deltaMs = (ev.clientX - startX) / pxPerMs;
      if (mode === 'move') {
        const rawStart = Math.max(0, Math.min(totalDurationMs - dur, origStart + deltaMs));
        const snapStart = snapCandidateMs(rawStart, ev.altKey);
        const snapEnd = snapCandidateMs(rawStart + dur, ev.altKey);
        let nextStart = rawStart;
        let guide: number | null = null;
        if (snapStart.guideMs !== null) {
          nextStart = Math.max(0, Math.min(totalDurationMs - dur, snapStart.snappedMs));
          guide = snapStart.guideMs;
        } else if (snapEnd.guideMs !== null) {
          nextStart = Math.max(0, Math.min(totalDurationMs - dur, snapEnd.snappedMs - dur));
          guide = snapEnd.guideMs;
        }
        setActiveSnapMs(guide);
        updateFn(segId, {
          startTimeMs: Math.round(nextStart),
          endTimeMs: Math.round(nextStart + dur),
        });
      } else if (mode === 'left') {
        const rawStart = Math.max(0, Math.min(origEnd - minDurMs, origStart + deltaMs));
        const snap = snapCandidateMs(rawStart, ev.altKey);
        const clamped = Math.max(0, Math.min(origEnd - minDurMs, snap.snappedMs));
        setActiveSnapMs(snap.guideMs);
        updateFn(segId, { startTimeMs: Math.round(clamped) });
      } else {
        const rawEnd = Math.min(totalDurationMs, Math.max(origStart + minDurMs, origEnd + deltaMs));
        const snap = snapCandidateMs(rawEnd, ev.altKey);
        const clamped = Math.min(totalDurationMs, Math.max(origStart + minDurMs, snap.snappedMs));
        setActiveSnapMs(snap.guideMs);
        updateFn(segId, { endTimeMs: Math.round(clamped) });
      }
    };

    const onUp = () => {
      setActiveSnapMs(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startZoomDrag = (e: React.PointerEvent, zoomId: string, mode: 'move' | 'left' | 'right') => {
    const zoom = project.zoomSegments.find((z) => z.id === zoomId);
    if (!zoom) return;
    startRangeDrag(e, zoomId, mode, zoom.startTimeMs, zoom.endTimeMs, 300, setSelectedZoomId, updateZoomSegment);
  };

  const startAnnotationDrag = (e: React.PointerEvent, annId: string, mode: 'move' | 'left' | 'right') => {
    const ann = (project.annotations ?? []).find((a) => a.id === annId);
    if (!ann) return;
    startRangeDrag(e, annId, mode, ann.startTimeMs, ann.endTimeMs, 250, setSelectedAnnotationId, updateAnnotation);
  };

  const startLayoutDrag = (e: React.PointerEvent, layoutId: string, mode: 'move' | 'left' | 'right') => {
    const seg = (project.layoutSegments ?? []).find((l) => l.id === layoutId);
    if (!seg) return;
    startRangeDrag(e, layoutId, mode, seg.startTimeMs, seg.endTimeMs, 250, setSelectedLayoutId, updateLayoutSegment);
  };

  // Trim handles for Clip Track
  const startClipTrim = (
    e: React.PointerEvent,
    clipId: string,
    edge: 'left' | 'right'
  ) => {
    e.stopPropagation();
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip) return;
    setSelectedClipId(clipId);

    const startX = e.clientX;
    const origStart = clip.sourceStartMs;
    const origEnd = clip.sourceEndMs;

    const onMove = (ev: PointerEvent) => {
      const deltaSourceMs = ((ev.clientX - startX) / pxPerMs) * clip.speed;
      if (edge === 'left') {
        trimClip(clipId, Math.round(origStart + deltaSourceMs), origEnd);
      } else {
        trimClip(clipId, origStart, Math.round(origEnd + deltaSourceMs));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Generate ruler ticks
  const stepSec = timelineZoom >= 120 ? 1 : timelineZoom >= 60 ? 2 : 5;
  const totalSec = Math.ceil(totalDurationMs / 1000);
  const ticks: number[] = [];
  for (let s = 0; s <= totalSec; s += stepSec) {
    ticks.push(s);
  }

  return (
    <section
      aria-label="Multi-track timeline"
      className="h-full border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col shrink-0 select-none"
    >
      {/* Timeline Toolbar */}
      <div className="h-10 border-b border-[var(--border-subtle)] px-3 sm:px-4 flex items-center justify-between gap-2 bg-[var(--bg-panel)]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => splitClipAt(currentTimeMs)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Split clip at playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <span>Split</span>
            <kbd className="hidden lg:inline text-[11px] text-[var(--text-muted)] font-mono">S</kbd>
          </button>

          <button
            type="button"
            onClick={() =>
              addZoomSegment({
                startTimeMs: currentTimeMs,
                endTimeMs: currentTimeMs + 2200,
                scale: 1.8,
                targetX: 0.5,
                targetY: 0.5,
                preset: 'snappy',
              })
            }
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Add zoom keyframe (Z)"
          >
            <ZoomIn className="w-3.5 h-3.5 text-[var(--text-accent)]" />
            <span>Zoom</span>
            <kbd className="hidden lg:inline text-[11px] text-[var(--text-muted)] font-mono">Z</kbd>
          </button>

          <button
            type="button"
            data-testid="insert-freeze-frame-btn"
            onClick={() => {
              insertFreezeFrameAt(currentTimeMs, 2000);
              addToast('Inserted 2s Freeze Frame at playhead', 'success');
            }}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Insert 2s Freeze Frame at playhead (F)"
          >
            <Snowflake className="w-3.5 h-3.5 text-[var(--status-warning-text)]" />
            <span>Freeze</span>
            <kbd className="hidden lg:inline text-[11px] text-[var(--text-muted)] font-mono">F</kbd>
          </button>

          <button
            type="button"
            onClick={() => addChapter(currentTimeMs)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Add chapter marker at playhead (M) — Hold Alt while dragging to bypass snap"
          >
            <Flag className="w-3.5 h-3.5 text-[var(--status-success-text)]" />
            <span>Chapter</span>
            <kbd className="hidden lg:inline text-[11px] text-[var(--text-muted)] font-mono">M</kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              if (selectedZoomId) {
                deleteZoomSegment(selectedZoomId);
              } else if (selectedLayoutId) {
                deleteLayoutSegment(selectedLayoutId);
              } else if (selectedAnnotationId) {
                deleteAnnotation(selectedAnnotationId);
              } else if (selectedClipId && project.clips.length > 1) {
                deleteClip(selectedClipId);
              }
            }}
            disabled={
              !selectedZoomId &&
              !selectedLayoutId &&
              !selectedAnnotationId &&
              project.clips.length <= 1
            }
            aria-label="Delete selected timeline item"
            className="inline-flex items-center justify-center w-7 h-7 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--status-error-text)] disabled:opacity-35 transition-colors cursor-pointer"
            title="Delete selected item (Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {/* Clip Speed & Transition Selector */}
          {selectedClip && (
            <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-[var(--divider-subtle)]">
              <Gauge className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <select
                aria-label="Clip playback speed"
                value={selectedClip.speed}
                onChange={(e) =>
                  setClipSpeed(selectedClip.id, parseFloat(e.target.value) as PlaybackSpeed)
                }
                className="h-7 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--action-primary)] cursor-pointer tabular-nums"
                title="Playback speed for selected clip"
              >
                {SPEEDS.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}x
                  </option>
                ))}
              </select>
              <select
                aria-label="Clip transition"
                value={selectedClip.transition ?? 'cut'}
                onChange={(e) =>
                  setClipTransition(selectedClip.id, e.target.value as ClipTransition)
                }
                className="h-7 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--action-primary)] cursor-pointer"
                title="Clip entrance transition"
              >
                <option value="cut">Cut</option>
                <option value="crossfade">Crossfade</option>
                <option value="zoom-blur">Zoom Blur</option>
              </select>
            </div>
          )}
        </div>

        {/* Smart Assistants & Timeline Zoom */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDetectSilences()}
            disabled={isDetectingSilence}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {isDetectingSilence ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--status-warning-text)]" />
            ) : (
              <AudioLines className="w-3.5 h-3.5 text-[var(--status-warning-text)]" />
            )}
            <span>Auto-Detect Silence</span>
          </button>

          {detectedSilences.length > 0 && (
            <button
              type="button"
              onClick={() => {
                removeSilenceRegions(detectedSilences);
                addToast('Silent segments removed.', 'success');
              }}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--status-error)]/18 hover:bg-[var(--status-error)]/28 border border-[var(--status-error)]/45 text-xs text-[var(--status-error-text)] font-medium transition-colors cursor-pointer"
            >
              Remove All Silences ({detectedSilences.length})
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleSuggestZooms()}
            disabled={isScanningMotion}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)]/15 hover:bg-[var(--action-primary)]/25 border border-[var(--action-primary)]/40 text-xs text-[var(--text-accent)] font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            {isScanningMotion ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            <span>{isScanningMotion ? `Scanning ${motionPct}%` : 'Suggest Zooms'}</span>
          </button>

          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--divider-subtle)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <input
              type="range"
              aria-label="Timeline horizontal zoom"
              min={25}
              max={240}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              className="w-20 studio-slider"
              title="Timeline Zoom"
            />
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Track Labels */}
        <div className="w-24 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col text-[11px] font-medium text-[var(--text-secondary)]">
          <div className="h-6 border-b border-[var(--border-subtle)] px-2.5 flex items-center text-[11px] text-[var(--text-muted)]">
            Time
          </div>
          <div className="h-14 border-b border-[var(--border-subtle)]/70 px-2.5 flex items-center">
            Video
          </div>
          <div className="h-12 border-b border-[var(--border-subtle)]/70 px-2.5 flex items-center justify-between">
            <span>Audio</span>
            {project.audioConfig.muted && <VolumeX className="w-3 h-3 text-[var(--text-muted)]" />}
          </div>
          <div className="h-10 border-b border-[var(--border-subtle)]/70 px-2.5 flex items-center text-[var(--text-accent)]">
            Zoom
          </div>
          <div className="h-9 border-b border-[var(--border-subtle)]/70 px-2.5 flex items-center text-[var(--status-success-text)]">
            Layout
          </div>
          <div className="flex-1 px-2.5 flex items-center text-[var(--status-warning-text)]">
            Overlays
          </div>
        </div>

        {/* Tracks Area */}
        <div ref={tracksScrollRef} className="flex-1 overflow-x-auto overflow-y-hidden relative">
          <div style={{ width: `${trackWidthPx}px` }} className="h-full relative flex flex-col">
            {/* Time Ruler with Chapter Flags & Hover Scrub Tooltip */}
            <div
              onPointerDown={handleScrubPointer}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const xPx = Math.max(0, Math.min(trackWidthPx, e.clientX - rect.left));
                const timeMs = xPx / pxPerMs;
                let speed = 1;
                for (let i = 0; i < project.clips.length; i++) {
                  const b = getClipTimelineBounds(project.clips, i);
                  if (timeMs >= b.startMs && timeMs <= b.endMs) {
                    speed = project.clips[i].speed;
                    break;
                  }
                }
                const activeChapter = [...chapters]
                  .sort((a, b) => a.timeMs - b.timeMs)
                  .filter((c) => c.timeMs <= timeMs + 200)
                  .pop();
                setHoverInfo({
                  xPx,
                  timeMs,
                  speed,
                  chapterTitle: activeChapter?.title,
                });
              }}
              onPointerLeave={() => setHoverInfo(null)}
              className="h-6 border-b border-[#27272A] bg-zinc-950/60 relative cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * timelineZoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-[var(--border-subtle)] pl-1 text-[10px] font-mono tabular-nums text-[var(--text-secondary)] flex items-center pointer-events-none"
                >
                  {sec}s
                </div>
              ))}

              {/* Chapter Flag Markers */}
              {chapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsPlaying(false);
                    setCurrentTimeMs(ch.timeMs);
                  }}
                  style={{ left: `${ch.timeMs * pxPerMs}px` }}
                  className="absolute top-0.5 -translate-x-1/2 z-10 inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/40 border border-emerald-400/50 text-[9px] font-medium text-emerald-200 transition-colors cursor-pointer"
                  title={`${ch.title} (${formatTimeShort(ch.timeMs)})`}
                >
                  <Flag className="w-2.5 h-2.5 text-emerald-300" />
                  <span className="max-w-[68px] truncate hidden sm:inline">{ch.title}</span>
                </button>
              ))}

              {/* Floating Hover Scrub Tooltip */}
              {hoverInfo && (
                <div
                  style={{
                    left: `${Math.max(48, Math.min(trackWidthPx - 48, hoverInfo.xPx))}px`,
                  }}
                  className="pointer-events-none absolute top-6 -translate-x-1/2 z-30 px-2 py-0.5 rounded-md bg-zinc-900/95 border border-zinc-700 text-[10px] font-mono text-zinc-100 shadow-lg whitespace-nowrap flex items-center gap-1.5"
                >
                  <span>{formatTimeShort(hoverInfo.timeMs)}</span>
                  {hoverInfo.speed !== 1 && (
                    <span className="text-indigo-300">{hoverInfo.speed}x</span>
                  )}
                  {hoverInfo.chapterTitle && (
                    <span className="text-emerald-300 max-w-[100px] truncate">
                      · {hoverInfo.chapterTitle}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Track 1: Video Clips */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-14 border-b border-zinc-800/60 relative flex items-center py-1.5"
            >
              {project.clips.map((clip, idx) => {
                const bounds = getClipTimelineBounds(project.clips, idx);
                const leftPx = bounds.startMs * pxPerMs;
                const widthPx = Math.max(18, (bounds.endMs - bounds.startMs) * pxPerMs);
                const isSelected = clip.id === selectedClipId;

                const blobId = clip.sourceBlobId ?? project.media.screenBlobId;
                const allFrames = filmstrips[blobId] ?? [];
                let clipThumbs: FilmstripFrame[] = [];
                if (allFrames.length > 0) {
                  if (clip.isFreeze) {
                    const nearest = allFrames.reduce((best, cur) =>
                      Math.abs(cur.timeMs - clip.sourceStartMs) <
                      Math.abs(best.timeMs - clip.sourceStartMs)
                        ? cur
                        : best
                    );
                    clipThumbs = [nearest];
                  } else {
                    const matched = allFrames.filter(
                      (f) => f.timeMs >= clip.sourceStartMs - 600 && f.timeMs <= clip.sourceEndMs + 600
                    );
                    clipThumbs = matched.length > 0 ? matched : allFrames.slice(0, 4);
                  }
                }

                return (
                  <div
                    key={clip.id}
                    data-testid={`timeline-clip-${idx}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedClipId(clip.id);
                      setSelectedZoomId(null);
                    }}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded-lg border overflow-hidden flex items-center justify-between px-2.5 transition-colors cursor-pointer ${
                      clip.isFreeze
                        ? isSelected
                          ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-400/50'
                          : 'bg-amber-500/10 border-amber-500/40 hover:border-amber-400'
                        : isSelected
                          ? 'bg-zinc-800 border-indigo-500 ring-1 ring-indigo-500/40'
                          : 'bg-zinc-900 border-zinc-700 hover:border-zinc-500'
                    }`}
                  >
                    {/* Video Filmstrip Thumbnails */}
                    {clipThumbs.length > 0 && (
                      <div className="absolute inset-0 flex pointer-events-none overflow-hidden">
                        {clipThumbs.map((frame, fIdx) => (
                          <img
                            key={`${blobId}_${frame.timeMs}_${fIdx}`}
                            src={frame.dataUrl}
                            alt=""
                            draggable={false}
                            data-testid="timeline-filmstrip-thumb"
                            className={`h-full flex-1 min-w-0 object-cover ${
                              clip.isFreeze ? 'opacity-45 sepia-[.2]' : 'opacity-65'
                            }`}
                          />
                        ))}
                        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/75 via-zinc-950/35 to-zinc-950/75" />
                      </div>
                    )}

                    {/* Left Trim Handle */}
                    <div
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'left')}
                      className="relative z-10 w-2 -ml-2.5 self-stretch bg-zinc-600/40 hover:bg-indigo-400 cursor-ew-resize shrink-0"
                    />
                    <span className="relative z-10 text-[11px] font-medium text-zinc-100 drop-shadow truncate pl-1 flex items-center gap-1">
                      {clip.isFreeze && <Snowflake className="w-3 h-3 text-amber-300 shrink-0" />}
                      {clip.isFreeze
                        ? `Freeze ${((clip.freezeDurationMs ?? 2000) / 1000).toFixed(1)}s`
                        : `Clip ${idx + 1}`}
                    </span>
                    {!clip.isFreeze && clip.speed !== 1 && (
                      <span className="relative z-10 text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/80 text-white shadow-sm">
                        {clip.speed}x
                      </span>
                    )}
                    {/* Right Trim Handle */}
                    <div
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'right')}
                      className="relative z-10 w-2 -mr-2.5 self-stretch bg-zinc-600/40 hover:bg-indigo-400 cursor-ew-resize shrink-0"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: Audio Waveform + Silence Regions */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-12 border-b border-zinc-800/60 relative bg-zinc-950/30 flex items-center"
            >
              <canvas
                ref={waveformCanvasRef}
                className="w-full h-11 pointer-events-none"
              />
              {detectedSilences.map((sil) => {
                const leftPx = sil.startTimeMs * pxPerMs;
                const widthPx = Math.max(4, (sil.endTimeMs - sil.startTimeMs) * pxPerMs);
                return (
                  <div
                    key={sil.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className="absolute top-1 bottom-1 rounded bg-rose-500/25 border border-rose-500/60 pointer-events-none"
                    title="Detected silence"
                  />
                );
              })}
            </div>

            {/* Track 3: Zoom Keyframes */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-10 border-b border-[var(--border-subtle)]/70 relative bg-[var(--bg-canvas)]/40 flex items-center"
            >
              {project.zoomSegments.map((zoom) => {
                const leftPx = zoom.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (zoom.endTimeMs - zoom.startTimeMs) * pxPerMs);
                const isSelected = zoom.id === selectedZoomId;

                return (
                  <div
                    key={zoom.id}
                    onPointerDown={(e) => startZoomDrag(e, zoom.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected
                        ? 'bg-[var(--action-primary)] text-white border-[var(--brand-porcelain)]'
                        : 'bg-[var(--action-primary)]/20 text-[var(--text-primary)] border-[var(--action-primary)]/50 hover:bg-[var(--action-primary)]/30'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startZoomDrag(e, zoom.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-l-full hover:bg-white/30"
                    />
                    <span className="text-[11px] font-mono font-medium truncate">
                      {widthPx >= 76
                        ? `${zoom.scale.toFixed(1)}x · ${zoom.preset}`
                        : `${zoom.scale.toFixed(1)}x`}
                    </span>
                    <div
                      onPointerDown={(e) => startZoomDrag(e, zoom.id, 'right')}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-full hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 4: Scene Layouts */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-9 border-b border-zinc-800/60 relative bg-zinc-950/15 flex items-center"
            >
              {(project.layoutSegments ?? []).map((lay) => {
                const leftPx = lay.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (lay.endTimeMs - lay.startTimeMs) * pxPerMs);
                const isSelected = lay.id === selectedLayoutId;

                return (
                  <div
                    key={lay.id}
                    onPointerDown={(e) => startLayoutDrag(e, lay.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-full border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected
                        ? 'bg-emerald-500 text-white border-white shadow-lg shadow-emerald-500/30'
                        : 'bg-emerald-500/20 text-emerald-200 border-emerald-500/45 hover:bg-emerald-500/30'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startLayoutDrag(e, lay.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-l-full hover:bg-white/30"
                    />
                    <span className="text-[10px] font-medium capitalize truncate">
                      {lay.layout === 'camera-focus'
                        ? widthPx >= 72
                          ? 'Cam Focus'
                          : 'Cam'
                        : lay.layout === 'screen-only'
                        ? widthPx >= 72
                          ? 'Screen Only'
                          : 'Screen'
                        : lay.layout}
                    </span>
                    <div
                      onPointerDown={(e) => startLayoutDrag(e, lay.id, 'right')}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-full hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 5: Overlays / Privacy / Loupe */}
            <div
              onPointerDown={handleScrubPointer}
              className="flex-1 relative bg-zinc-950/10 flex items-center"
            >
              {(project.annotations ?? []).map((ann) => {
                const leftPx = ann.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (ann.endTimeMs - ann.startTimeMs) * pxPerMs);
                const isSelected = ann.id === selectedAnnotationId;

                return (
                  <div
                    key={ann.id}
                    onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-full border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected
                        ? 'bg-amber-500 text-zinc-950 border-white shadow-lg shadow-amber-500/30 font-semibold'
                        : 'bg-amber-500/20 text-amber-200 border-amber-500/45 hover:bg-amber-500/30'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-l-full hover:bg-white/30"
                    />
                    <span className="text-[10px] font-medium capitalize truncate">
                      {ann.type === 'privacy-blur'
                        ? 'Blur'
                        : ann.type === 'privacy-mosaic'
                        ? 'Mosaic'
                        : ann.type === 'loupe'
                        ? 'Loupe'
                        : ann.type}
                    </span>
                    <div
                      onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'right')}
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-full hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* Magnetic Snap Guide */}
            {activeSnapMs !== null && (
              <div
                style={{ left: `${activeSnapMs * pxPerMs}px` }}
                className="absolute top-0 bottom-0 w-px bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.85)] pointer-events-none z-20"
              />
            )}

            {/* Playhead Needle */}
            <div
              style={{ left: `${currentTimeMs * pxPerMs}px` }}
              className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none z-20"
            >
              <div className="w-2.5 h-3 -ml-[5px] bg-rose-500 rounded-b-sm shadow" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
