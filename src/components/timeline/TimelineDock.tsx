import { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  ZoomIn,
  Trash2,
  Wand2,
  AudioLines,
  LocateFixed,
  Maximize2,
  VolumeX,
  Gauge,
  Flag,
  Snowflake,
  Search,
} from 'lucide-react';
import { IconButton, ToolbarButton } from '../ui';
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
  type FilmstripStatus,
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
  const [filmstripStatus, setFilmstripStatus] = useState<Record<string, FilmstripStatus>>({});
  const [tracksViewportW, setTracksViewportW] = useState(0);
  const [expandedEmptyTracks, setExpandedEmptyTracks] = useState<{
    layout: boolean;
    overlays: boolean;
  }>({ layout: false, overlays: false });
  const autoFittedProjectRef = useRef<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    xPx: number;
    timeMs: number;
    speed: number;
    chapterTitle?: string;
  } | null>(null);

  useEffect(() => {
    const el = tracksScrollRef.current;
    if (!el) return;
    const measure = () => setTracksViewportW(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!project || tracksViewportW < 160) return;
    if (autoFittedProjectRef.current === project.id) return;
    autoFittedProjectRef.current = project.id;
    const durSec = Math.max(1, getEditedDurationMs(project.clips) / 1000);
    const fitZoom = Math.max(20, Math.min(360, Math.round((tracksViewportW - 44) / durSec)));
    setTimelineZoom(fitZoom);
  }, [project?.id, tracksViewportW, project?.clips, setTimelineZoom]);

  // Extract lightweight 120x68 filmstrip thumbnails per unique sourceBlobId with progressive updates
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
      if (existing && existing.length > 0) {
        setFilmstrips((prev) => (prev[blobId] === existing ? prev : { ...prev, [blobId]: existing }));
        setFilmstripStatus((prev) => ({ ...prev, [blobId]: 'ready' }));
        continue;
      }
      setFilmstripStatus((prev) => ({ ...prev, [blobId]: 'loading' }));
      void extractClipFilmstrip(blobId, project.media.durationMs, ac.signal, (frames, status) => {
        if (ac.signal.aborted) return;
        if (frames.length > 0) {
          setFilmstrips((prev) => ({ ...prev, [blobId]: frames }));
        }
        setFilmstripStatus((prev) => ({ ...prev, [blobId]: status }));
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

  // Paint peak-normalized waveform onto canvas (preserving genuinely silent regions)
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || !project) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const totalMs = Math.max(500, getEditedDurationMs(project.clips));
    const widthPx = Math.max(240, Math.round((totalMs / 1000) * timelineZoom));
    const heightPx = 44;

    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }

    ctx.clearRect(0, 0, widthPx, heightPx);
    const midY = heightPx / 2;

    if (waveformPeaks.length === 0) {
      ctx.fillStyle = 'rgba(168, 168, 179, 0.14)';
      ctx.fillRect(0, midY - 0.5, widthPx, 1);
      return;
    }

    let maxPeak = 0;
    for (let i = 0; i < waveformPeaks.length; i++) {
      if (waveformPeaks[i] > maxPeak) maxPeak = waveformPeaks[i];
    }

    // Center zero-crossing reference hairline
    ctx.fillStyle = 'rgba(168, 168, 179, 0.14)';
    ctx.fillRect(0, midY - 0.5, widthPx, 1);

    if (maxPeak <= 0.002) {
      return;
    }

    const slotW = widthPx / waveformPeaks.length;
    const barW = Math.max(1.5, Math.min(3, slotW * 0.72));
    ctx.fillStyle = project.audioConfig.muted
      ? 'rgba(113, 113, 122, 0.45)'
      : 'rgba(143, 162, 242, 0.85)';

    for (let i = 0; i < waveformPeaks.length; i++) {
      const raw = waveformPeaks[i];
      if (raw <= 0.0035) continue; // Preserve genuine silence
      const normalized = Math.pow(Math.min(1, raw / maxPeak), 0.72);
      const barH = Math.max(2, normalized * (heightPx - 10));
      const x = (i / waveformPeaks.length) * widthPx;
      ctx.fillRect(x, midY - barH / 2, barW, barH);
    }
  }, [waveformPeaks, timelineZoom, project?.clips, project?.audioConfig.muted]);

  if (!project) return null;

  const totalDurationMs = Math.max(500, getEditedDurationMs(project.clips));
  const pxPerMs = timelineZoom / 1000;
  const contentWidthPx = Math.max(240, Math.round(totalDurationMs * pxPerMs));
  const trackWidthPx = Math.max(tracksViewportW, contentWidthPx + 44);

  const hasLayouts = (project.layoutSegments ?? []).length > 0;
  const hasOverlays = (project.annotations ?? []).length > 0;
  const layoutExpanded = hasLayouts || expandedEmptyTracks.layout;
  const overlaysExpanded = hasOverlays || expandedEmptyTracks.overlays;

  const handleFitProject = () => {
    const el = tracksScrollRef.current;
    const vw = el?.clientWidth || tracksViewportW || 800;
    const durSec = Math.max(1, totalDurationMs / 1000);
    const fitZoom = Math.max(20, Math.min(360, Math.round((vw - 44) / durSec)));
    setTimelineZoom(fitZoom);
    if (el) el.scrollLeft = 0;
  };

  const handleScrollToPlayhead = () => {
    const el = tracksScrollRef.current;
    if (!el) return;
    const playheadX = currentTimeMs * pxPerMs;
    const targetLeft = Math.max(0, playheadX - el.clientWidth * 0.45);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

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
      const x = Math.max(0, Math.min(contentWidthPx, clientX - rect.left));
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
  const stepSec =
    timelineZoom >= 150 ? 1 : timelineZoom >= 75 ? 2 : timelineZoom >= 35 ? 5 : 10;
  const totalSec = Math.ceil(totalDurationMs / 1000);
  const ticks: number[] = [];
  for (let s = 0; s <= totalSec; s += stepSec) {
    ticks.push(s);
  }

  return (
    <section
      aria-label="Multi-track timeline"
      className="h-full border-t border-[var(--divider-subtle)] bg-[var(--bg-canvas)] flex flex-col shrink-0 select-none"
    >
      {/* Timeline Toolbar (38px) */}
      <div className="h-[38px] border-b border-[var(--divider-subtle)] px-3 flex items-center justify-between gap-2 bg-[var(--bg-chrome)] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <ToolbarButton
            onClick={() => splitClipAt(currentTimeMs)}
            icon={<Scissors className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />}
            shortcut="S"
            title="Split clip at playhead (S)"
          >
            Split
          </ToolbarButton>

          <ToolbarButton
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
            icon={<ZoomIn className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
            shortcut="Z"
            title="Add zoom keyframe (Z)"
          >
            Zoom
          </ToolbarButton>

          <ToolbarButton
            data-testid="insert-freeze-frame-btn"
            onClick={() => {
              insertFreezeFrameAt(currentTimeMs, 2000);
              addToast('Inserted 2s Freeze Frame at playhead', 'success');
            }}
            icon={<Snowflake className="w-3.5 h-3.5 text-[var(--status-warning-text)]" strokeWidth={1.75} />}
            shortcut="F"
            title="Insert 2s Freeze Frame at playhead (F)"
          >
            Freeze
          </ToolbarButton>

          <ToolbarButton
            onClick={() => addChapter(currentTimeMs)}
            icon={<Flag className="w-3.5 h-3.5 text-[var(--status-success-text)]" strokeWidth={1.75} />}
            shortcut="M"
            title="Add chapter marker at playhead (M) — Hold Alt while dragging to bypass snap"
          >
            Chapter
          </ToolbarButton>

          <IconButton
            variant="subtle"
            size="sm"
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
            className="text-[var(--status-error-text)]"
            title="Delete selected item (Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>

          {/* Clip Speed & Transition Selector */}
          {selectedClip && (
            <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-[var(--divider-subtle)]">
              <Gauge className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.75} />
              <select
                aria-label="Clip playback speed"
                value={selectedClip.speed}
                onChange={(e) =>
                  setClipSpeed(selectedClip.id, parseFloat(e.target.value) as PlaybackSpeed)
                }
                className="h-7 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] px-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)] cursor-pointer font-mono tabular-nums"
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
                className="h-7 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] px-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)] cursor-pointer"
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
        <div className="flex items-center gap-1.5 shrink-0">
          <ToolbarButton
            loading={isDetectingSilence}
            onClick={() => void handleDetectSilences()}
            icon={<AudioLines className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />}
          >
            <span className="hidden xl:inline">Auto-Detect Silence</span>
            <span className="xl:hidden">Silence</span>
          </ToolbarButton>

          {detectedSilences.length > 0 && (
            <ToolbarButton
              tone="danger"
              onClick={() => {
                removeSilenceRegions(detectedSilences);
                addToast('Silent segments removed.', 'success');
              }}
            >
              Remove All Silences ({detectedSilences.length})
            </ToolbarButton>
          )}

          <ToolbarButton
            tone="accent"
            loading={isScanningMotion}
            onClick={() => void handleSuggestZooms()}
            icon={<Wand2 className="w-3.5 h-3.5" strokeWidth={1.75} />}
          >
            {isScanningMotion ? `Scanning ${motionPct}%` : 'Suggest Zooms'}
          </ToolbarButton>

          <div className="hidden md:flex items-center gap-1.5 pl-2 border-l border-[var(--divider-subtle)]">
            <ToolbarButton
              data-testid="timeline-scroll-playhead-btn"
              onClick={handleScrollToPlayhead}
              title="Scroll timeline to playhead"
              icon={<LocateFixed className="w-3.5 h-3.5" strokeWidth={1.75} />}
            />
            <ToolbarButton
              data-testid="timeline-fit-btn"
              onClick={handleFitProject}
              title="Fit entire project to timeline width"
              icon={<Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />}
            >
              Fit
            </ToolbarButton>
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] ml-1" strokeWidth={1.75} />
            <input
              type="range"
              aria-label="Timeline horizontal zoom"
              min={20}
              max={360}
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
        <div className="w-[104px] shrink-0 border-r border-[var(--divider-subtle)] bg-[var(--bg-chrome)] flex flex-col text-xs font-medium text-[var(--text-secondary)] select-none">
          <div className="h-6 border-b border-[var(--divider-subtle)] px-3 flex items-center text-[11px] text-[var(--text-muted)]">
            Time
          </div>
          <div className="h-[22px] border-b border-[var(--divider-subtle)] px-3 flex items-center text-[11px] text-[var(--text-muted)]">
            Markers
          </div>
          <div className="h-14 border-b border-[var(--divider-subtle)] px-3 flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-secondary)] shrink-0" />
            <span>Video</span>
          </div>
          <div className="h-12 border-b border-[var(--divider-subtle)] px-3 flex items-center justify-between gap-1">
            <span className="inline-flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-accent)] shrink-0" />
              <span>Audio</span>
            </span>
            {project.audioConfig.muted && <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
          </div>
          <div className="h-9 border-b border-[var(--divider-subtle)] px-3 flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--action-primary)] shrink-0" />
            <span>Zoom</span>
          </div>
          <button
            type="button"
            onClick={() =>
              !hasLayouts && setExpandedEmptyTracks((prev) => ({ ...prev, layout: !prev.layout }))
            }
            className={`${
              layoutExpanded ? 'h-9' : 'h-[22px]'
            } border-b border-[var(--divider-subtle)] px-3 flex items-center justify-between gap-1 text-left transition-all ${
              !hasLayouts ? 'cursor-pointer hover:bg-[var(--bg-elevated)]/60 text-[var(--text-muted)]' : ''
            }`}
            title={hasLayouts ? 'Scene Layout keyframes' : 'Click to expand/collapse empty Layout track'}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)] shrink-0" />
              <span className={layoutExpanded ? '' : 'text-[11px]'}>Layout</span>
            </span>
            {!hasLayouts && (
              <span className="text-[10px] text-[var(--text-muted)]">{layoutExpanded ? '−' : '+'}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() =>
              !hasOverlays && setExpandedEmptyTracks((prev) => ({ ...prev, overlays: !prev.overlays }))
            }
            className={`${
              overlaysExpanded ? 'min-h-[34px] flex-1' : 'h-[22px]'
            } px-3 flex items-center justify-between gap-1 text-left transition-all ${
              !hasOverlays ? 'cursor-pointer hover:bg-[var(--bg-elevated)]/60 text-[var(--text-muted)]' : ''
            }`}
            title={hasOverlays ? 'Overlays, Callouts & Privacy Masks' : 'Click to expand/collapse empty Overlays track'}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] shrink-0" />
              <span className={overlaysExpanded ? '' : 'text-[11px]'}>Overlays</span>
            </span>
            {!hasOverlays && (
              <span className="text-[10px] text-[var(--text-muted)]">{overlaysExpanded ? '−' : '+'}</span>
            )}
          </button>
        </div>

        {/* Tracks Area */}
        <div ref={tracksScrollRef} className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[var(--bg-stage)]/60">
          <div style={{ width: `${trackWidthPx}px` }} className="h-full relative flex flex-col">
            {/* Time Ruler (24px) */}
            <div
              data-testid="timeline-ruler"
              onPointerDown={handleScrubPointer}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const xPx = Math.max(0, Math.min(contentWidthPx, e.clientX - rect.left));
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
              className="h-6 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)] relative cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * timelineZoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-[var(--border-subtle)] pl-1.5 text-[11px] font-mono tabular-nums text-[var(--text-muted)] flex items-center pointer-events-none"
                >
                  {sec}s
                </div>
              ))}

              {/* Floating Hover Scrub Tooltip */}
              {hoverInfo && (
                <div
                  style={{
                    left: `${Math.max(48, Math.min(trackWidthPx - 48, hoverInfo.xPx))}px`,
                  }}
                  className="pointer-events-none absolute top-6 -translate-x-1/2 z-30 px-2 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] border border-[var(--border-default)] text-[11px] font-mono tabular-nums text-[var(--text-primary)] shadow-[var(--shadow-menu)] whitespace-nowrap flex items-center gap-1.5"
                >
                  <span>{formatTimeShort(hoverInfo.timeMs)}</span>
                  {hoverInfo.speed !== 1 && (
                    <span className="text-[var(--text-accent)]">{hoverInfo.speed}×</span>
                  )}
                  {hoverInfo.chapterTitle && (
                    <span className="text-[var(--status-success-text)] max-w-[100px] truncate">
                      · {hoverInfo.chapterTitle}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Dedicated Chapter Marker Lane (22px — prevents playhead collision) */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-[22px] border-b border-[var(--divider-subtle)] bg-[var(--bg-panel)]/50 relative flex items-center"
            >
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
                  className="absolute top-0.5 bottom-0.5 z-10 inline-flex items-center gap-1 px-1.5 rounded-[var(--radius-xs)] bg-[var(--track-chapter-bg)] hover:bg-[var(--status-success)]/28 border border-[var(--track-chapter-border)] text-[11px] font-medium text-[var(--status-success-text)] transition-colors cursor-pointer"
                  title={`${ch.title} (${formatTimeShort(ch.timeMs)})`}
                >
                  <Flag className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
                  <span className="max-w-[84px] truncate">{ch.title}</span>
                </button>
              ))}
            </div>

            {/* Track 1: Video Clips */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-14 border-b border-[var(--divider-subtle)] relative flex items-center py-1.5"
            >
              {project.clips.map((clip, idx) => {
                const bounds = getClipTimelineBounds(project.clips, idx);
                const leftPx = bounds.startMs * pxPerMs;
                const widthPx = Math.max(18, (bounds.endMs - bounds.startMs) * pxPerMs);
                const isSelected = clip.id === selectedClipId;

                const blobId = clip.sourceBlobId ?? project.media.screenBlobId;
                const status = filmstripStatus[blobId] ?? 'loading';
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
                    const slotCount = Math.max(2, Math.min(18, Math.round(widthPx / 76)));
                    const span = Math.max(100, clip.sourceEndMs - clip.sourceStartMs);
                    for (let sIdx = 0; sIdx < slotCount; sIdx++) {
                      const targetMs =
                        clip.sourceStartMs +
                        ((sIdx + 0.5) / slotCount) * span;
                      const nearest = allFrames.reduce((best, cur) =>
                        Math.abs(cur.timeMs - targetMs) < Math.abs(best.timeMs - targetMs)
                          ? cur
                          : best
                      );
                      clipThumbs.push(nearest);
                    }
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
                    className={`group absolute top-1.5 bottom-1.5 rounded-[var(--radius-sm)] border overflow-hidden flex items-center justify-between px-2.5 transition-colors cursor-pointer ${
                      clip.isFreeze
                        ? isSelected
                          ? 'bg-[var(--track-freeze-bg)] border-[var(--status-warning)] ring-1 ring-[var(--status-warning)]/45'
                          : 'bg-[var(--track-freeze-bg)] border-[var(--track-freeze-border)] hover:border-[var(--status-warning)]'
                        : isSelected
                          ? 'bg-[var(--track-video-bg)] border-[var(--track-video-selected)] ring-1 ring-[var(--brand-periwinkle)]/40'
                          : 'bg-[var(--track-video-bg)] border-[var(--track-video-border)] hover:border-[var(--border-control)]'
                    }`}
                  >
                    {/* Video Filmstrip Thumbnails */}
                    {clipThumbs.length > 0 ? (
                      <div className="absolute inset-0 flex pointer-events-none overflow-hidden">
                        {clipThumbs.map((frame, fIdx) => (
                          <img
                            key={`${blobId}_${frame.timeMs}_${fIdx}`}
                            src={frame.dataUrl}
                            alt=""
                            draggable={false}
                            data-testid="timeline-filmstrip-thumb"
                            className={`h-full flex-1 min-w-0 object-cover border-r border-black/25 last:border-r-0 ${
                              clip.isFreeze ? 'opacity-45 sepia-[.2]' : 'opacity-75'
                            }`}
                          />
                        ))}
                        <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)]/70 via-transparent to-[var(--bg-canvas)]/30" />
                      </div>
                    ) : (
                      widthPx >= 110 && (
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-muted)] pointer-events-none">
                          {status === 'unavailable' ? 'Frames unavailable' : 'Loading frames...'}
                        </span>
                      )
                    )}

                    {/* Left Trim Handle */}
                    <div
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'left')}
                      className="relative z-10 w-1.5 -ml-2.5 self-stretch bg-white/10 group-hover:bg-[var(--text-accent)]/65 hover:!bg-[var(--text-accent)] cursor-ew-resize shrink-0 transition-colors"
                    />
                    <span className="relative z-10 text-xs font-medium text-[var(--text-primary)] drop-shadow truncate pl-1 flex items-center gap-1">
                      {clip.isFreeze && <Snowflake className="w-3 h-3 text-[var(--status-warning-text)] shrink-0" />}
                      {clip.isFreeze
                        ? `Freeze ${((clip.freezeDurationMs ?? 2000) / 1000).toFixed(1)}s`
                        : `Clip ${idx + 1}`}
                    </span>
                    {!clip.isFreeze && clip.speed !== 1 && (
                      <span className="relative z-10 text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)] text-white shadow-sm">
                        {clip.speed}×
                      </span>
                    )}
                    {/* Right Trim Handle */}
                    <div
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'right')}
                      className="relative z-10 w-1.5 -mr-2.5 self-stretch bg-white/10 group-hover:bg-[var(--text-accent)]/65 hover:!bg-[var(--text-accent)] cursor-ew-resize shrink-0 transition-colors"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: Audio Waveform + Silence Regions */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-12 border-b border-[var(--divider-subtle)] relative bg-[var(--track-audio-bg)] flex items-center"
            >
              <canvas
                ref={waveformCanvasRef}
                style={{ width: `${contentWidthPx}px` }}
                className="h-11 pointer-events-none shrink-0"
              />
              {detectedSilences.map((sil) => {
                const leftPx = sil.startTimeMs * pxPerMs;
                const widthPx = Math.max(4, (sil.endTimeMs - sil.startTimeMs) * pxPerMs);
                return (
                  <div
                    key={sil.id}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className="absolute top-1 bottom-1 rounded-[var(--radius-xs)] bg-[var(--track-silence-bg)] border border-[var(--track-silence-border)] pointer-events-none"
                    title="Detected silence"
                  />
                );
              })}
            </div>

            {/* Track 3: Zoom Keyframes */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-9 border-b border-[var(--divider-subtle)] relative flex items-center"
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
                        ? 'bg-[var(--track-zoom-selected)] text-white border-[var(--brand-porcelain)]'
                        : 'bg-[var(--track-zoom-bg)] text-[var(--text-primary)] border-[var(--track-zoom-border)] hover:bg-[var(--action-primary)]/30'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startZoomDrag(e, zoom.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-[var(--radius-sm)] hover:bg-white/30"
                    />
                    <span className="text-xs font-mono tabular-nums font-medium truncate">
                      {widthPx >= 76
                        ? `${zoom.scale.toFixed(1)}× · ${zoom.preset}`
                        : `${zoom.scale.toFixed(1)}×`}
                    </span>
                    <div
                      onPointerDown={(e) => startZoomDrag(e, zoom.id, 'right')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-r-[var(--radius-sm)] hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 4: Scene Layouts (Collapsible when empty) */}
            <div
              onPointerDown={handleScrubPointer}
              className={`${
                layoutExpanded ? 'h-9' : 'h-[22px]'
              } border-b border-[var(--divider-subtle)] relative flex items-center transition-all`}
            >
              {!hasLayouts && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedEmptyTracks((prev) => ({ ...prev, layout: !prev.layout }));
                  }}
                  className="px-2.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer select-none"
                >
                  {layoutExpanded ? 'No layout keyframes — add in Camera tool' : 'Empty · click +'}
                </button>
              )}
              {(project.layoutSegments ?? []).map((lay) => {
                const leftPx = lay.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (lay.endTimeMs - lay.startTimeMs) * pxPerMs);
                const isSelected = lay.id === selectedLayoutId;

                return (
                  <div
                    key={lay.id}
                    onPointerDown={(e) => startLayoutDrag(e, lay.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected
                        ? 'bg-[var(--track-layout-selected)] text-white border-[var(--brand-porcelain)] font-semibold'
                        : 'bg-[var(--track-layout-bg)] text-[var(--status-success-text)] border-[var(--track-layout-border)] hover:bg-[var(--status-success)]/25'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startLayoutDrag(e, lay.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-[var(--radius-sm)] hover:bg-white/30"
                    />
                    <span className="text-[11px] font-medium capitalize truncate">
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
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-r-[var(--radius-sm)] hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 5: Overlays / Privacy / Loupe (Collapsible when empty) */}
            <div
              onPointerDown={handleScrubPointer}
              className={`${
                overlaysExpanded ? 'flex-1 min-h-[34px]' : 'h-[22px]'
              } relative flex items-center transition-all`}
            >
              {!hasOverlays && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedEmptyTracks((prev) => ({ ...prev, overlays: !prev.overlays }));
                  }}
                  className="px-2.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer select-none"
                >
                  {overlaysExpanded ? 'No overlay regions — add in Overlays tool' : 'Empty · click +'}
                </button>
              )}
              {(project.annotations ?? []).map((ann) => {
                const leftPx = ann.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (ann.endTimeMs - ann.startTimeMs) * pxPerMs);
                const isSelected = ann.id === selectedAnnotationId;

                return (
                  <div
                    key={ann.id}
                    onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors ${
                      isSelected
                        ? 'bg-[var(--track-overlay-selected)] text-white border-[var(--brand-porcelain)] font-semibold'
                        : 'bg-[var(--track-overlay-bg)] text-[var(--status-warning-text)] border-[var(--track-overlay-border)] hover:bg-[var(--status-warning)]/25'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-[var(--radius-sm)] hover:bg-white/30"
                    />
                    <span className="text-[11px] font-medium capitalize truncate">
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
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-r-[var(--radius-sm)] hover:bg-white/30"
                    />
                  </div>
                );
              })}
            </div>

            {/* End of Project Boundary */}
            <div
              aria-hidden="true"
              style={{ left: `${contentWidthPx}px` }}
              className="absolute top-0 bottom-0 w-px border-r border-dashed border-[var(--border-subtle)] pointer-events-none z-10"
            >
              <span className="absolute top-[27px] left-1.5 text-[10px] font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                END
              </span>
            </div>

            {/* Magnetic Snap Guide */}
            {activeSnapMs !== null && (
              <div
                style={{ left: `${activeSnapMs * pxPerMs}px` }}
                className="absolute top-0 bottom-0 w-px bg-[var(--snap-guide-color)] pointer-events-none z-20"
              />
            )}

            {/* Signature Framely Playhead (Cap in Time Ruler, subtle needle through tracks) */}
            <div
              data-testid="timeline-playhead"
              style={{ left: `${currentTimeMs * pxPerMs}px` }}
              className="absolute top-0 bottom-0 pointer-events-none z-20"
            >
              <div
                className="w-3 h-3.5 -ml-[5.25px] bg-[var(--playhead-color)] shadow-[0_1px_6px_rgba(89,111,201,0.55)]"
                style={{ clipPath: 'polygon(0 0, 100% 0, 100% 62%, 50% 100%, 0 62%)' }}
              />
              <div className="w-[1.5px] -ml-[0.25px] h-[calc(100%-14px)] bg-[var(--playhead-color)]/90" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
