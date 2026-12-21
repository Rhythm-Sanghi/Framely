import '../../styles/slider.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Scissors,
  ZoomIn,
  Trash2,
  Wand2,
  AudioLines,
  LocateFixed,
  Maximize2,
  Volume2,
  VolumeX,
  Gauge,
  Flag,
  Snowflake,
  Search,
  MoreHorizontal,
  Copy,
  Magnet,
  Lock,
  Unlock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { DropdownMenu, IconButton, ToolbarButton, type MenuItem } from '../ui';
import { loadMediaBlob } from '../../db/database';
import {
  computeEnvelopeGain,
  resolveAudioTrackState,
} from '../../engine/audio/audioProcessor';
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
import type { ClipTransition, PlaybackSpeed, TrackId } from '../../types/project';

const SPEEDS: PlaybackSpeed[] = [0.5, 1, 1.25, 1.5, 2];

function TimelinePlayhead({ pxPerMs }: { pxPerMs: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const updatePos = (ms: number) => {
      if (ref.current) {
        ref.current.style.left = `${ms * pxPerMs}px`;
      }
    };
    updatePos(useProjectStore.getState().currentTimeMs);
    return useProjectStore.subscribe((state, prev) => {
      if (state.currentTimeMs !== prev.currentTimeMs) {
        updatePos(state.currentTimeMs);
      }
    });
  }, [pxPerMs]);

  return (
    <div
      ref={ref}
      data-testid="timeline-playhead"
      style={{ left: '0px' }}
      className="absolute top-0 bottom-0 pointer-events-none z-20"
    >
      <div
        className="w-3 h-3.5 -ml-[5.25px] bg-[var(--playhead-color)] shadow-[0_1px_6px_rgba(89,111,201,0.55)]"
        style={{ clipPath: 'polygon(0 0, 100% 0, 100% 62%, 50% 100%, 0 62%)' }}
      />
      <div className="w-[1.5px] -ml-[0.25px] h-[calc(100%-14px)] bg-[var(--playhead-color)]" />
    </div>
  );
}

export function TimelineDock({ onOpenTool }: { onOpenTool: (tab: 'camera' | 'overlays') => void }) {
  const project = useProjectStore((s) => s.project);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const selectedClipIds = useProjectStore((s) => s.selectedClipIds);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const selectedLayoutId = useProjectStore((s) => s.selectedLayoutId);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);
  const timelineZoom = useProjectStore((s) => s.timelineZoom);
  const waveformPeaks = useProjectStore((s) => s.waveformPeaks);
  const detectedSilences = useProjectStore((s) => s.detectedSilences);

  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const selectClipInStore = useProjectStore((s) => s.selectClip);
  const setSelectedZoomId = useProjectStore((s) => s.setSelectedZoomId);
  const setActiveInspectorTab = useProjectStore((s) => s.setActiveInspectorTab);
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
  const deleteSelectedClips = useProjectStore((s) => s.deleteSelectedClips);
  const duplicateSelectedClips = useProjectStore((s) => s.duplicateSelectedClips);
  const moveSelectedClips = useProjectStore((s) => s.moveSelectedClips);
  const trimClip = useProjectStore((s) => s.trimClip);
  const setClipSpeed = useProjectStore((s) => s.setClipSpeed);
  const setClipTransition = useProjectStore((s) => s.setClipTransition);
  const updateTrackSetting = useProjectStore((s) => s.updateTrackSetting);
  const setSnappingEnabled = useProjectStore((s) => s.setSnappingEnabled);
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
  const toolbarRef = useRef<HTMLDivElement>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const activeInspectorTab = useProjectStore((s) => s.activeInspectorTab);

  const [isScanningMotion, setIsScanningMotion] = useState(false);
  const [motionPct, setMotionPct] = useState(0);
  const [isDetectingSilence, setIsDetectingSilence] = useState(false);
  const [activeSnapMs, setActiveSnapMs] = useState<number | null>(null);
  const [dropInsertPx, setDropInsertPx] = useState<number | null>(null);
  const [rippleMode, setRippleMode] = useState(true);
  const [filmstrips, setFilmstrips] = useState<Record<string, FilmstripFrame[]>>({});
  const [filmstripStatus, setFilmstripStatus] = useState<Record<string, FilmstripStatus>>({});
  const [tracksViewportW, setTracksViewportW] = useState(0);
  const [toolbarW, setToolbarW] = useState(1200);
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
    const tb = toolbarRef.current;
    if (!tb) return;
    const measure = () => setToolbarW(tb.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(tb);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!project || tracksViewportW < 160) return;
    if (autoFittedProjectRef.current === project.id) return;
    autoFittedProjectRef.current = project.id;
    const durSec = Math.max(1, getEditedDurationMs(project.clips) / 1000);
    const fitZoom = Math.max(20, Math.min(360, Math.round((tracksViewportW - 44) / durSec)));
    setTimelineZoom(fitZoom);
  }, [project?.id, tracksViewportW, project?.clips, setTimelineZoom]);

  useLayoutEffect(() => {
    const tracks = tracksScrollRef.current;
    const block = tracks?.querySelector<HTMLElement>('[data-range-selected="true"]');
    if (!block || !tracks) return;
    const item = block.getBoundingClientRect();
    const viewport = tracks.getBoundingClientRect();
    const inset = 8;
    if (item.left < viewport.left + inset || item.width >= viewport.width - 2 * inset) {
      tracks.scrollLeft += item.left - viewport.left - inset;
    } else if (item.right > viewport.right - inset) {
      tracks.scrollLeft += item.right - viewport.right + inset;
    }
  }, [selectedClipId, selectedZoomId, selectedLayoutId, selectedAnnotationId, activeInspectorTab, timelineZoom, tracksViewportW]);

  // Extract lightweight 120x68 filmstrip thumbnails per unique sourceBlobId with batched updates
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
      let lastCommittedCount = 0;
      void extractClipFilmstrip(blobId, project.media.durationMs, ac.signal, (frames, status) => {
        if (ac.signal.aborted) return;
        const shouldUpdateFrames =
          frames.length > 0 &&
          (status === 'ready' ||
            lastCommittedCount === 0 ||
            frames.length - lastCommittedCount >= 4);
        if (shouldUpdateFrames) {
          lastCommittedCount = frames.length;
          setFilmstrips((prev) => ({ ...prev, [blobId]: frames }));
        }
        if (status !== 'loading' || lastCommittedCount === frames.length) {
          setFilmstripStatus((prev) =>
            prev[blobId] === status ? prev : { ...prev, [blobId]: status }
          );
        }
      });
    }

    return () => {
      ac.abort();
    };
  }, [project?.id, clipBlobKey, project?.media.durationMs]);

  const clipTimingKey = project
    ? project.clips.map((c) => `${c.id}:${c.sourceStartMs}:${c.sourceEndMs}:${c.speed}`).join('|')
    : '';
  const clipTimingKeyRef = useRef(clipTimingKey);
  clipTimingKeyRef.current = clipTimingKey;

  // Decode audio once per media blob and immediately release full 48kHz stereo buffer; guard huge files from OOM
  useEffect(() => {
    if (!project) return;
    if (!project.media.hasAudio) {
      audioSummaryRef.current = null;
      setWaveformPeaks([]);
      return;
    }
    let cancelled = false;

    void loadMediaBlob(project.media.screenBlobId).then(async (rec) => {
      if (cancelled || !rec) return;
      const MAX_AUTO_WAVEFORM_BLOB_BYTES = 120 * 1024 * 1024;
      if (!rec.mimeType.startsWith('audio/') && rec.blob.size > MAX_AUTO_WAVEFORM_BLOB_BYTES) {
        audioSummaryRef.current = null;
        setWaveformPeaks([]);
        return;
      }
      const decoded = await decodeAudioFromBlob(rec.blob);
      if (cancelled) return;
      audioSummaryRef.current = decoded ? downsampleToMono16k(decoded) : null;
      const latestClips = useProjectStore.getState().project?.clips ?? project.clips;
      const peaks = extractTimelineWaveform(audioSummaryRef.current, latestClips, 480);
      setWaveformPeaks(peaks);
    });

    return () => {
      cancelled = true;
      audioSummaryRef.current = null;
    };
  }, [project?.id, project?.media.screenBlobId, project?.media.hasAudio]);

  // Recompute waveform peaks only when clip timing boundaries actually change and audio summary exists
  useEffect(() => {
    if (!project || !audioSummaryRef.current) return;
    const peaks = extractTimelineWaveform(audioSummaryRef.current, project.clips, 480);
    setWaveformPeaks(peaks);
  }, [clipTimingKey]);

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
        const nextZoom = Math.max(20, Math.min(360, Math.round(timelineZoom * factor)));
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

  useEffect(() => {
    const onFit = () => {
      const proj = useProjectStore.getState().project;
      const el = tracksScrollRef.current;
      if (!proj || !el) return;
      const total = Math.max(500, getEditedDurationMs(proj.clips));
      const vw = el.clientWidth || 800;
      const fitZoom = Math.max(20, Math.min(360, Math.round((vw - 44) / Math.max(1, total / 1000))));
      setTimelineZoom(fitZoom);
      el.scrollLeft = 0;
    };
    window.addEventListener('framely:fit-timeline', onFit);
    return () => window.removeEventListener('framely:fit-timeline', onFit);
  }, [setTimelineZoom]);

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
    const { speechAudible } = resolveAudioTrackState(project);
    const masterGain = Math.max(0, Math.min(2, project.audioConfig.volume));

    for (let i = 0; i < waveformPeaks.length; i++) {
      const raw = waveformPeaks[i];
      if (raw <= 0.0035) continue; // Preserve genuine silence
      const sampleMs = (i / waveformPeaks.length) * totalMs;
      const envGain = computeEnvelopeGain(sampleMs, totalMs, project.audioConfig, 1);
      const effectiveLevel = raw * masterGain * envGain;
      const isClipPeak = speechAudible && effectiveLevel >= 0.99;
      ctx.fillStyle = !speechAudible
        ? 'rgba(113, 113, 122, 0.40)'
        : isClipPeak
        ? 'rgba(239, 68, 68, 0.92)'
        : 'rgba(143, 162, 242, 0.85)';
      const normalized = Math.pow(
        Math.min(1.15, (raw / maxPeak) * (speechAudible ? Math.max(0.15, masterGain * envGain) : 0.75)),
        0.72
      );
      const barH = Math.max(2, Math.min(heightPx - 6, normalized * (heightPx - 10)));
      const x = (i / waveformPeaks.length) * widthPx;
      ctx.fillRect(x, midY - barH / 2, barW, barH);
    }
  }, [
    waveformPeaks,
    timelineZoom,
    project?.clips,
    project?.audioConfig.muted,
    project?.audioConfig.volume,
    project?.audioConfig.fadeInMs,
    project?.audioConfig.fadeOutMs,
    project?.trackSettings?.audio?.muted,
  ]);

  if (!project) return null;

  const totalDurationMs = Math.max(500, getEditedDurationMs(project.clips));
  const pxPerMs = timelineZoom / 1000;
  const contentWidthPx = Math.max(240, Math.round(totalDurationMs * pxPerMs));
  const trackWidthPx = Math.max(tracksViewportW, contentWidthPx + 44);

  const hasLayouts = (project.layoutSegments ?? []).length > 0;
  const hasOverlays = (project.annotations ?? []).length > 0;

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
    const playheadX = useProjectStore.getState().currentTimeMs * pxPerMs;
    const targetLeft = Math.max(0, playheadX - el.clientWidth * 0.45);
    el.scrollTo({ left: targetLeft, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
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

  /** Snap a candidate timestamp to playhead, clip cuts, chapters, zooms, layouts, or overlays unless snapping disabled or Alt held. */
  const snappingEnabled = project.snappingEnabled ?? true;
  const snapCandidateMs = (
    candidateMs: number,
    altPressed: boolean,
    includePlayhead = true
  ): { snappedMs: number; guideMs: number | null } => {
    if (!snappingEnabled || altPressed) return { snappedMs: candidateMs, guideMs: null };
    const thresholdMs = Math.max(55, 10 / pxPerMs);
    const targets: number[] = [0, totalDurationMs];
    if (includePlayhead) targets.push(useProjectStore.getState().currentTimeMs);
    for (let i = 0; i < project.clips.length; i++) {
      const b = getClipTimelineBounds(project.clips, i);
      targets.push(b.startMs, b.endMs);
    }
    for (const ch of chapters) targets.push(ch.timeMs);
    for (const z of project.zoomSegments) targets.push(z.startTimeMs, z.endTimeMs);
    for (const l of project.layoutSegments ?? []) targets.push(l.startTimeMs, l.endTimeMs);
    for (const a of project.annotations ?? []) targets.push(a.startTimeMs, a.endTimeMs);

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
    if (e.button !== 0) return;
    activeDragCleanupRef.current?.();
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
    const cleanup = () => {
      setActiveSnapMs(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null;
    };
    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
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
    if (project.trackSettings?.zoom?.locked) {
      addToast('Zoom track is locked. Unlock it to add zoom suggestions.', 'info');
      return;
    }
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

  // Shared magnetic drag handler for segment tracks (Zoom, Overlay, Layout) with 3px deadzone & single Undo transaction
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
    if (e.button !== 0) return;
    e.stopPropagation();
    activeDragCleanupRef.current?.();
    selectFn(segId);

    const startX = e.clientX;
    const dur = origEnd - origStart;
    let dragging = false;
    let temporalPaused = false;
    let latestPatch: { startTimeMs?: number; endTimeMs?: number } | null = null;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < 3) return;
        dragging = true;
        useProjectStore.temporal.getState().pause();
        temporalPaused = true;
      }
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
        latestPatch = {
          startTimeMs: Math.round(nextStart),
          endTimeMs: Math.round(nextStart + dur),
        };
        updateFn(segId, latestPatch);
      } else if (mode === 'left') {
        const rawStart = Math.max(0, Math.min(origEnd - minDurMs, origStart + deltaMs));
        const snap = snapCandidateMs(rawStart, ev.altKey);
        const clamped = Math.max(0, Math.min(origEnd - minDurMs, snap.snappedMs));
        setActiveSnapMs(snap.guideMs);
        latestPatch = { startTimeMs: Math.round(clamped) };
        updateFn(segId, latestPatch);
      } else {
        const rawEnd = Math.min(totalDurationMs, Math.max(origStart + minDurMs, origEnd + deltaMs));
        const snap = snapCandidateMs(rawEnd, ev.altKey);
        const clamped = Math.min(totalDurationMs, Math.max(origStart + minDurMs, snap.snappedMs));
        setActiveSnapMs(snap.guideMs);
        latestPatch = { endTimeMs: Math.round(clamped) };
        updateFn(segId, latestPatch);
      }
    };

    const cleanup = () => {
      setActiveSnapMs(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (temporalPaused) {
        if (latestPatch) {
          updateFn(segId, { startTimeMs: origStart, endTimeMs: origEnd });
        }
        useProjectStore.temporal.getState().resume();
        temporalPaused = false;
        if (latestPatch) {
          updateFn(segId, latestPatch);
        }
      }
      if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null;
    };
    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const startZoomDrag = (e: React.PointerEvent, zoomId: string, mode: 'move' | 'left' | 'right') => {
    if (project.trackSettings?.zoom?.locked) return;
    const zoom = project.zoomSegments.find((z) => z.id === zoomId);
    if (!zoom) return;
    startRangeDrag(e, zoomId, mode, zoom.startTimeMs, zoom.endTimeMs, 300, () => {
      selectZoom(zoom, mode === 'move');
    }, updateZoomSegment);
  };

  const selectZoom = (zoom: (typeof project.zoomSegments)[number], showFraming: boolean) => {
    setSelectedZoomId(zoom.id);
    setActiveInspectorTab('zoom');
    const playheadMs = useProjectStore.getState().currentTimeMs;
    if (showFraming && (playheadMs <= zoom.startTimeMs || playheadMs >= zoom.endTimeMs)) {
      setCurrentTimeMs(zoom.startTimeMs + Math.min(350, (zoom.endTimeMs - zoom.startTimeMs) / 2));
    }
  };

  const revealRange = (startMs: number, endMs: number) => {
    const playheadMs = useProjectStore.getState().currentTimeMs;
    if (playheadMs < startMs || playheadMs >= endMs) {
      setCurrentTimeMs(startMs + Math.min(200, (endMs - startMs) / 2));
    }
  };

  const zoomForTrim = (durationMs: number) =>
    Math.min(360, Math.ceil(90000 / Math.max(1, durationMs)));

  const activateRange = (event: React.KeyboardEvent, select: () => void) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    select();
  };

  const selectClip = (id: string, mode: 'replace' | 'toggle' | 'range' = 'replace') => {
    selectClipInStore(id, mode);
    setSelectedZoomId(null);
    setSelectedLayoutId(null);
    setSelectedAnnotationId(null);
  };

  const startClipReorderDrag = (e: React.PointerEvent, clipId: string) => {
    if (e.button !== 0 || project.clips.length <= 1 || project.trackSettings?.video?.locked) return;
    const startX = e.clientX;
    let dragging = false;
    let finalTargetIdx: number | null = null;

    const computeDropTarget = (clientX: number) => {
      const trackEl = tracksScrollRef.current;
      if (!trackEl) return null;
      const rect = trackEl.getBoundingClientRect();
      const pointerContentX = clientX - rect.left + trackEl.scrollLeft;
      let cursorMs = 0;
      const clipCenters: { midPx: number; startPx: number; endPx: number; idx: number }[] = [];
      for (let i = 0; i < project.clips.length; i++) {
        const dur = getClipTimelineBounds(project.clips, i);
        const startPx = dur.startMs * pxPerMs;
        const endPx = dur.endMs * pxPerMs;
        clipCenters.push({ midPx: (startPx + endPx) / 2, startPx, endPx, idx: i });
        cursorMs = dur.endMs;
      }
      void cursorMs;
      let insertSlot = project.clips.length;
      let guidePx = clipCenters[clipCenters.length - 1]?.endPx ?? 0;
      for (const c of clipCenters) {
        if (pointerContentX < c.midPx) {
          insertSlot = c.idx;
          guidePx = c.startPx;
          break;
        }
      }
      return { insertSlot, guidePx };
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < 8) return;
        dragging = true;
        if (!selectedClipIds.includes(clipId)) {
          selectClip(clipId, 'replace');
        }
      }
      const res = computeDropTarget(ev.clientX);
      if (res) {
        finalTargetIdx = res.insertSlot;
        setDropInsertPx(res.guidePx);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      setDropInsertPx(null);
      if (dragging && finalTargetIdx !== null) {
        // Adjust target index relative to remaining unmoved clips
        const movingSet = new Set(
          useProjectStore.getState().selectedClipIds.length > 0
            ? useProjectStore.getState().selectedClipIds
            : [clipId]
        );
        const skippedBefore = project.clips
          .slice(0, finalTargetIdx)
          .filter((c) => movingSet.has(c.id)).length;
        moveSelectedClips(finalTargetIdx - skippedBefore);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const startAnnotationDrag = (e: React.PointerEvent, annId: string, mode: 'move' | 'left' | 'right') => {
    if (project.trackSettings?.overlays?.locked) return;
    const ann = (project.annotations ?? []).find((a) => a.id === annId);
    if (!ann) return;
    startRangeDrag(e, annId, mode, ann.startTimeMs, ann.endTimeMs, 250, (id) => { setSelectedAnnotationId(id); if (mode === 'move') revealRange(ann.startTimeMs, ann.endTimeMs); }, updateAnnotation);
  };

  const startLayoutDrag = (e: React.PointerEvent, layoutId: string, mode: 'move' | 'left' | 'right') => {
    if (project.trackSettings?.layout?.locked) return;
    const seg = (project.layoutSegments ?? []).find((l) => l.id === layoutId);
    if (!seg) return;
    startRangeDrag(e, layoutId, mode, seg.startTimeMs, seg.endTimeMs, 250, (id) => { setSelectedLayoutId(id); if (mode === 'move') revealRange(seg.startTimeMs, seg.endTimeMs); }, updateLayoutSegment);
  };

  // Trim handles for Clip Track with 3px drag deadzone & single Undo transaction
  const startClipTrim = (
    e: React.PointerEvent,
    clipId: string,
    edge: 'left' | 'right'
  ) => {
    if (e.button !== 0 || project.trackSettings?.video?.locked) return;
    e.stopPropagation();
    activeDragCleanupRef.current?.();
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip) return;
    selectClip(clipId);

    const startX = e.clientX;
    const origStart = clip.sourceStartMs;
    const origEnd = clip.sourceEndMs;
    let dragging = false;
    let temporalPaused = false;
    let latestBounds: { startMs: number; endMs: number } | null = null;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < 3) return;
        dragging = true;
        useProjectStore.temporal.getState().pause();
        temporalPaused = true;
      }
      const deltaSourceMs = ((ev.clientX - startX) / pxPerMs) * clip.speed;
      if (edge === 'left') {
        latestBounds = { startMs: Math.round(origStart + deltaSourceMs), endMs: origEnd };
      } else {
        latestBounds = { startMs: origStart, endMs: Math.round(origEnd + deltaSourceMs) };
      }
      trimClip(clipId, latestBounds.startMs, latestBounds.endMs, { ripple: rippleMode });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (temporalPaused) {
        if (latestBounds) {
          trimClip(clipId, origStart, origEnd, { ripple: rippleMode });
        }
        useProjectStore.temporal.getState().resume();
        temporalPaused = false;
        if (latestBounds) {
          trimClip(clipId, latestBounds.startMs, latestBounds.endMs, { ripple: rippleMode });
        }
      }
      if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null;
    };
    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  // Generate ruler ticks
  const stepSec =
    timelineZoom >= 80 ? 1 : timelineZoom >= 40 ? 2 : 5;
  const totalSec = Math.ceil(totalDurationMs / 1000);
  const ticks: number[] = [];
  for (let s = 0; s <= totalSec; s += stepSec) {
    ticks.push(s);
  }

  const addZoomAtPlayhead = () => {
    const nowMs = useProjectStore.getState().currentTimeMs;
    addZoomSegment({
      startTimeMs: nowMs,
      endTimeMs: nowMs + 2200,
      scale: 1.8,
      targetX: 0.5,
      targetY: 0.5,
      preset: 'snappy',
    });
    setActiveInspectorTab('zoom');
  };

  const insertFreezeAtPlayhead = () => {
    insertFreezeFrameAt(useProjectStore.getState().currentTimeMs, 2000);
    addToast('Inserted 2s Freeze Frame at playhead', 'success');
  };

  const deleteSelectedItem = () => {
    if (selectedZoomId) deleteZoomSegment(selectedZoomId);
    else if (selectedLayoutId) deleteLayoutSegment(selectedLayoutId);
    else if (selectedAnnotationId) deleteAnnotation(selectedAnnotationId);
    else if ((selectedClipIds.length > 0 || selectedClipId) && project.clips.length > 1) {
      deleteSelectedClips({ ripple: rippleMode });
    }
  };
  const removableClipCount =
    selectedClipIds.length > 0 ? Math.min(selectedClipIds.length, project.clips.length - 1) : 1;
  const canDeleteSelection = Boolean(
    selectedZoomId ||
      selectedLayoutId ||
      selectedAnnotationId ||
      ((selectedClipIds.length > 0 || selectedClipId) &&
        project.clips.length > removableClipCount &&
        !project.trackSettings?.video?.locked)
  );

  const removeDetectedSilences = () => {
    removeSilenceRegions(detectedSilences);
    addToast('Silent segments removed.', 'success');
  };

  // Space-driven visibility thresholds measured directly from the timeline toolbar container
  // Account for the width of the selection badge and analysis results.
  // Every collapsed action remains available in More.
  const actionWidth = toolbarW - (selectedClipIds.length > 1 ? 72 : 0);
  const analysisWidth = actionWidth - (detectedSilences.length ? 192 : 0);
  const showFreezeBtn = actionWidth >= 620;
  const showChapterBtn = actionWidth >= 430;
  const showDeleteBtn = toolbarW >= 370;
  const showClipControlsInline = Boolean(selectedClip && !selectedZoomId && analysisWidth >= 1420);
  const showAddZoomBtn = actionWidth >= 520;
  const showAnalysisInline = analysisWidth >= 1080;
  const showLocateBtn = actionWidth >= 640;
  const showFitBtn = actionWidth >= 330;
  const showZoomSlider = actionWidth >= 820;

  const moreItems: MenuItem[] = [];
  if (!showFreezeBtn) {
    moreItems.push({ id: 'freeze', label: 'Freeze frame', shortcut: 'F', onSelect: insertFreezeAtPlayhead });
  }
  if (!showChapterBtn) {
    moreItems.push({ id: 'chapter', label: 'Add chapter marker', shortcut: 'M', onSelect: () => addChapter(useProjectStore.getState().currentTimeMs) });
  }
  if (!showAddZoomBtn) {
    moreItems.push({ id: 'add-zoom', label: 'Add zoom keyframe', shortcut: 'Z', onSelect: addZoomAtPlayhead });
  }
  if (!showFitBtn) {
    moreItems.push({ id: 'fit', label: 'Fit timeline to window', onSelect: handleFitProject });
  }
  if (!showAnalysisInline) {
    moreItems.push(
      { id: 'silence', label: isDetectingSilence ? 'Detecting silence…' : 'Detect silence', disabled: isDetectingSilence, onSelect: () => void handleDetectSilences() },
      { id: 'suggest', label: isScanningMotion ? `Scanning ${motionPct}%` : 'Suggest zooms', disabled: isScanningMotion, onSelect: () => void handleSuggestZooms() }
    );
  }
  if (detectedSilences.length > 0 && !showAnalysisInline) {
    moreItems.push({ id: 'remove-silence', label: `Remove all silences (${detectedSilences.length})`, onSelect: removeDetectedSilences });
  }
  if (!showLocateBtn) {
    moreItems.push({ id: 'playhead', label: 'Scroll to playhead', onSelect: handleScrollToPlayhead });
  }
  moreItems.push(
    { id: 'duplicate-clip', label: 'Duplicate selected clip(s)', shortcut: 'Ctrl+D', disabled: !selectedClip || Boolean(project.trackSettings?.video?.locked), onSelect: duplicateSelectedClips },
    { id: 'toggle-snap', label: snappingEnabled ? 'Disable magnetic snapping' : 'Enable magnetic snapping', onSelect: () => setSnappingEnabled(!snappingEnabled) },
    { id: 'toggle-ripple', label: rippleMode ? 'Ripple mode: ON' : 'Ripple mode: OFF', onSelect: () => setRippleMode((r) => !r) },
    { id: 'zoom-in', label: 'Zoom in on timeline', disabled: timelineZoom >= 360, onSelect: () => setTimelineZoom(timelineZoom * 1.25) },
    { id: 'zoom-out', label: 'Zoom out on timeline', disabled: timelineZoom <= 20, onSelect: () => setTimelineZoom(timelineZoom / 1.25) },
    { id: 'delete', label: 'Delete selected item', shortcut: 'Del', danger: true, disabled: !canDeleteSelection, onSelect: deleteSelectedItem }
  );

  if (selectedClip && !selectedZoomId && !selectedLayoutId && !selectedAnnotationId) {
    // Touch users cannot rely on the double-click hint in a hover title.
    if (selectedClipId && selectedClipIds.length <= 1 && timelineZoom < 360) {
      const bounds = getClipTimelineBounds(project.clips, project.clips.indexOf(selectedClip));
      const duration = bounds.endMs - bounds.startMs;
      if (duration * pxPerMs < 44) {
        moreItems.unshift({
          id: 'zoom-selected',
          label: 'Zoom in on selected clip',
          onSelect: () => setTimelineZoom(zoomForTrim(duration)),
        });
      }
    }
    for (const speed of SPEEDS) {
      moreItems.push({
        id: `speed-${speed}`,
        label: `Clip speed ${speed}×${speed === selectedClip.speed ? ' (current)' : ''}`,
        onSelect: () => setClipSpeed(selectedClip.id, speed),
      });
    }
    const transitions: { value: ClipTransition; label: string }[] = [
      { value: 'cut', label: 'Cut' },
      { value: 'crossfade', label: 'Frame Dissolve' },
      { value: 'fade-black', label: 'Fade to Black' },
      { value: 'fade-from-black', label: 'Fade from Black' },
      { value: 'zoom-blur', label: 'Zoom Blur' },
    ];
    for (const { value, label } of transitions) {
      moreItems.push({
        id: `transition-${value}`,
        label: `Clip transition: ${label}${value === (selectedClip.transition ?? 'cut') ? ' (current)' : ''}`,
        onSelect: () => setClipTransition(selectedClip.id, value),
      });
    }
  }

  return (
    <section
      aria-label="Multi-track timeline"
      className="h-full border-t border-[var(--divider-subtle)] bg-[var(--bg-canvas)] flex flex-col shrink-0 select-none"
    >
      {/* Unified Space-Aware Timeline Toolbar */}
      <div
        ref={toolbarRef}
        data-testid="timeline-toolbar"
        className="h-11 border-b border-[var(--divider-subtle)] px-2 sm:px-3 flex items-center justify-between gap-1.5 bg-[var(--bg-chrome)] shrink-0 min-w-0"
      >
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <div role="group" aria-label="Cut and mark" className="flex items-center gap-0.5 shrink-0">
            <ToolbarButton
              onClick={() => splitClipAt(useProjectStore.getState().currentTimeMs)}
              icon={<Scissors className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />}
              shortcut={toolbarW >= 740 ? 'S' : undefined}
              title="Split clip at playhead (S)"
              className="max-sm:!h-9 max-sm:!px-2"
            >
              <span className={toolbarW >= 360 ? 'inline' : 'sr-only'}>Split</span>
            </ToolbarButton>

            {showFreezeBtn && (
              <ToolbarButton
                data-testid="insert-freeze-frame-btn"
                onClick={insertFreezeAtPlayhead}
                icon={<Snowflake className="w-3.5 h-3.5 text-[var(--status-warning-text)]" strokeWidth={1.75} />}
                shortcut={toolbarW >= 820 ? 'F' : undefined}
                title="Insert 2s Freeze Frame at playhead (F)"
              >
                Freeze
              </ToolbarButton>
            )}

            {showChapterBtn && (
              <ToolbarButton
                onClick={() => addChapter(useProjectStore.getState().currentTimeMs)}
                icon={<Flag className="w-3.5 h-3.5 text-[var(--status-success-text)]" strokeWidth={1.75} />}
                shortcut={toolbarW >= 820 ? 'M' : undefined}
                title="Add chapter marker at playhead (M) — Hold Alt while dragging to bypass snap"
                className="max-sm:!h-9 max-sm:!px-2"
              >
                Chapter
              </ToolbarButton>
            )}
          </div>

          {showDeleteBtn && (
            <div role="group" aria-label="Selected timeline item" className="flex items-center gap-1 border-l border-[var(--divider-subtle)] pl-1.5 sm:pl-2 shrink-0">
              <IconButton
                variant="subtle"
                size="sm"
                data-testid="duplicate-clip-btn"
                onClick={duplicateSelectedClips}
                disabled={!selectedClip || Boolean(project.trackSettings?.video?.locked)}
                aria-label="Duplicate selected clips"
                title="Duplicate selected clip(s) (Ctrl/Cmd+D)"
                className="max-sm:!size-9"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
              </IconButton>
              <IconButton
                variant="subtle"
                size="sm"
                data-testid="delete-selected-btn"
                onClick={deleteSelectedItem}
                disabled={!canDeleteSelection}
                aria-label="Delete selected timeline item"
                className="text-[var(--status-error-text)] max-sm:!size-9"
                title={
                  canDeleteSelection
                    ? rippleMode
                      ? 'Ripple Delete selected item (Shift+Del or Backspace) — shifts downstream overlays & voiceovers'
                      : 'Delete selected clip (keeps sequential video timing; leaves companion tracks stationary)'
                    : 'Select a zoom, layout, overlay, or extra clip to delete'
                }
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </IconButton>

              {selectedClipIds.length > 1 && !selectedZoomId && !selectedLayoutId && !selectedAnnotationId && (
                <span
                  data-testid="multi-clip-badge"
                  className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-selected)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-accent)] whitespace-nowrap"
                >
                  {selectedClipIds.length} clips
                </span>
              )}

              {showClipControlsInline && selectedClip && (
                <div className="flex items-center gap-1.5">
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
                    className="h-7 max-w-[116px] rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] px-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)] cursor-pointer"
                    title="Clip entrance transition (Frame Dissolve blends the cut-point outgoing frame into the incoming clip)"
                  >
                    <option value="cut">Cut</option>
                    <option value="crossfade">Frame Dissolve</option>
                    <option value="fade-black">Fade to Black</option>
                    <option value="fade-from-black">Fade from Black</option>
                    <option value="zoom-blur">Zoom Blur</option>
                  </select>
                  <button
                    type="button"
                    data-testid="timeline-ripple-toggle"
                    aria-pressed={rippleMode}
                    onClick={() => setRippleMode((r) => !r)}
                    title={rippleMode ? 'Ripple mode ON — deletes & trims shift downstream overlays in sync' : 'Ripple mode OFF — leave downstream overlays in place'}
                    className={`h-7 px-2 rounded-[var(--radius-xs)] border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      rippleMode
                        ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)]/60 text-[var(--text-accent)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    Ripple
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Zoom creation, Analysis & Timeline Viewport Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {showAddZoomBtn && (
            <div role="group" aria-label="Zooms" className="flex items-center gap-0.5 border-l border-[var(--divider-subtle)] pl-1.5 sm:pl-2">
              <ToolbarButton
                onClick={addZoomAtPlayhead}
                icon={<ZoomIn className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
                shortcut={toolbarW >= 820 ? 'Z' : undefined}
                title="Add zoom keyframe (Z)"
                className="max-sm:!h-9 max-sm:!px-2"
              >
                <span className={actionWidth >= 740 ? 'inline' : 'sr-only'}>Add zoom</span>
              </ToolbarButton>
            </div>
          )}

          {showAnalysisInline && (
            <div role="group" aria-label="Analysis tools" className="flex items-center gap-0.5 border-l border-[var(--divider-subtle)] pl-2">
              <ToolbarButton
                loading={isDetectingSilence}
                onClick={() => void handleDetectSilences()}
                icon={<AudioLines className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />}
              >
                {toolbarW >= 1560 ? 'Auto-Detect Silence' : 'Silence'}
              </ToolbarButton>

              {detectedSilences.length > 0 && (
                <ToolbarButton
                  tone="danger"
                  onClick={removeDetectedSilences}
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
            </div>
          )}

          <div className="flex items-center gap-1 sm:gap-1.5 pl-1.5 border-l border-[var(--divider-subtle)]">
            <ToolbarButton
              data-testid="timeline-snap-toggle"
              active={snappingEnabled}
              onClick={() => setSnappingEnabled(!snappingEnabled)}
              aria-label="Toggle magnetic snapping"
              title={snappingEnabled ? 'Magnetic snapping ON (hold Alt while dragging to override)' : 'Magnetic snapping OFF'}
              icon={<Magnet className="w-3.5 h-3.5" strokeWidth={1.75} />}
            />
            {showLocateBtn && (
              <ToolbarButton
                data-testid="timeline-scroll-playhead-btn"
                onClick={handleScrollToPlayhead}
                aria-label="Scroll timeline to playhead"
                title="Scroll timeline to playhead"
                icon={<LocateFixed className="w-3.5 h-3.5" strokeWidth={1.75} />}
              />
            )}
            {showFitBtn && (
              <ToolbarButton
                data-testid="timeline-fit-btn"
                onClick={handleFitProject}
                aria-label="Fit timeline"
                title="Fit entire project to timeline width"
                icon={<Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />}
                className="max-sm:!h-9 max-sm:!px-2"
              >
                <span className={actionWidth >= 430 ? 'inline' : 'sr-only'}>Fit</span>
              </ToolbarButton>
            )}
            {showZoomSlider && (
              <>
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] ml-0.5" strokeWidth={1.75} />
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
              </>
            )}
            <DropdownMenu
              items={moreItems}
              label="Timeline actions"
              placement="auto"
              trigger={({ open, toggle }) => (
                <ToolbarButton
                  data-testid="timeline-more-btn"
                  active={open}
                  onClick={toggle}
                  aria-label="More timeline actions"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className="max-sm:!h-9 max-sm:!px-2"
                  icon={<MoreHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />}
                >
                  <span className={actionWidth >= 640 ? 'inline' : 'sr-only'}>More</span>
                </ToolbarButton>
              )}
            />
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div className="flex-1 flex min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain">
        {/* Track Labels */}
        <div
          data-testid="timeline-track-labels"
          className="w-[116px] sm:w-[148px] shrink-0 border-r border-[var(--divider-subtle)] bg-[var(--bg-chrome)] flex flex-col self-start min-h-full pb-3 text-[11px] sm:text-xs font-medium text-[var(--text-secondary)] select-none"
        >
          <div className="h-6 shrink-0 border-b border-[var(--divider-subtle)] px-2 sm:px-3 flex items-center text-[11px] text-[var(--text-muted)]">
            Time
          </div>
          <div className="h-5 shrink-0 border-b border-[var(--divider-subtle)] px-2 sm:px-3 flex items-center text-[11px] text-[var(--text-muted)]">
            Markers
          </div>
          {(['video'] as TrackId[]).map((tid) => {
            const ts = project.trackSettings?.[tid];
            return (
              <div
                key={tid}
                className="h-11 shrink-0 border-b border-[var(--divider-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-1"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-secondary)] shrink-0" />
                  <span className="truncate">Video</span>
                </span>
                <span className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    data-testid="track-lock-video"
                    aria-label={ts?.locked ? 'Unlock Video track' : 'Lock Video track'}
                    aria-pressed={Boolean(ts?.locked)}
                    title={ts?.locked ? 'Unlock Video track' : 'Lock Video track'}
                    onClick={() => updateTrackSetting('video', { locked: !ts?.locked })}
                    className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${ts?.locked ? 'text-[var(--status-warning-text)] bg-[var(--status-warning)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                  >
                    {ts?.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    data-testid="track-hide-video"
                    aria-label={ts?.hidden ? 'Show Video track' : 'Hide Video track'}
                    aria-pressed={Boolean(ts?.hidden)}
                    title={ts?.hidden ? 'Show screen layer in preview & export' : 'Hide screen layer in preview & export'}
                    onClick={() => updateTrackSetting('video', { hidden: !ts?.hidden })}
                    className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${ts?.hidden ? 'text-[var(--status-danger-text)] bg-[var(--status-danger)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                  >
                    {ts?.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </span>
              </div>
            );
          })}
          <div className="h-8 shrink-0 border-b border-[var(--divider-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-0.5">
            <span className="inline-flex items-center gap-1 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-accent)] shrink-0" />
              <span className="truncate">Audio</span>
            </span>
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="track-lock-audio"
                aria-label={project.trackSettings?.audio?.locked ? 'Unlock Audio track' : 'Lock Audio track'}
                aria-pressed={Boolean(project.trackSettings?.audio?.locked)}
                title={project.trackSettings?.audio?.locked ? 'Unlock Audio track' : 'Lock Audio track'}
                onClick={() => updateTrackSetting('audio', { locked: !project.trackSettings?.audio?.locked })}
                className={`relative p-0.5 sm:p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.audio?.locked ? 'text-[var(--status-warning-text)] bg-[var(--status-warning)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.audio?.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              </button>
              <button
                type="button"
                data-testid="track-mute-audio"
                aria-label={project.trackSettings?.audio?.muted ? 'Unmute Audio track' : 'Mute Audio track'}
                aria-pressed={Boolean(project.trackSettings?.audio?.muted)}
                title="Mute Audio track (clip audio & voiceovers in preview & export)"
                onClick={() => updateTrackSetting('audio', { muted: !project.trackSettings?.audio?.muted })}
                className={`relative p-0.5 sm:p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.audio?.muted || project.audioConfig.muted ? 'text-[var(--status-danger-text)] bg-[var(--status-danger)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.audio?.muted || project.audioConfig.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                data-testid="track-solo-audio"
                aria-label={project.trackSettings?.audio?.solo ? 'Unsolo Audio track' : 'Solo Audio track'}
                aria-pressed={Boolean(project.trackSettings?.audio?.solo)}
                title="Solo speech/audio track (silences background music & click SFX)"
                onClick={() => updateTrackSetting('audio', { solo: !project.trackSettings?.audio?.solo })}
                className={`relative w-4 h-4 rounded-[3px] text-[9px] font-bold cursor-pointer transition-colors flex items-center justify-center before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.audio?.solo ? 'bg-[var(--status-warning)] text-[#09090B]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'}`}
              >
                S
              </button>
            </span>
          </div>
          <div className="h-7 shrink-0 border-b border-[var(--divider-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--action-primary)] shrink-0" />
              <span className="truncate">Zoom</span>
            </span>
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="track-lock-zoom"
                aria-label={project.trackSettings?.zoom?.locked ? 'Unlock Zoom track' : 'Lock Zoom track'}
                aria-pressed={Boolean(project.trackSettings?.zoom?.locked)}
                onClick={() => updateTrackSetting('zoom', { locked: !project.trackSettings?.zoom?.locked })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.zoom?.locked ? 'text-[var(--status-warning-text)] bg-[var(--status-warning)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.zoom?.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              </button>
              <button
                type="button"
                data-testid="track-hide-zoom"
                aria-label={project.trackSettings?.zoom?.hidden ? 'Show Zoom track' : 'Bypass Zoom track'}
                aria-pressed={Boolean(project.trackSettings?.zoom?.hidden)}
                onClick={() => updateTrackSetting('zoom', { hidden: !project.trackSettings?.zoom?.hidden })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer transition-colors before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.zoom?.hidden ? 'text-[var(--status-danger-text)] bg-[var(--status-danger)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.zoom?.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            </span>
          </div>
          <div
            className="h-7 shrink-0 border-b border-[var(--divider-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-1 text-left transition-all"
          >
            <button
              type="button"
              aria-label={hasLayouts ? 'Scene Layout track' : 'Configure Scene Layout track'}
              onClick={() => !hasLayouts && onOpenTool('camera')}
              className={`inline-flex items-center gap-1.5 min-w-0 flex-1 ${!hasLayouts ? 'cursor-pointer text-[var(--text-muted)]' : ''}`}
              title={hasLayouts ? 'Scene Layout keyframes' : 'Click to configure Scene Layout'}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)] shrink-0" />
              <span className="truncate">Layout</span>
            </button>
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="track-lock-layout"
                aria-label={project.trackSettings?.layout?.locked ? 'Unlock Layout track' : 'Lock Layout track'}
                aria-pressed={Boolean(project.trackSettings?.layout?.locked)}
                onClick={() => updateTrackSetting('layout', { locked: !project.trackSettings?.layout?.locked })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.layout?.locked ? 'text-[var(--status-warning-text)] bg-[var(--status-warning)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.layout?.locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
              </button>
              <button
                type="button"
                data-testid="track-hide-layout"
                aria-label={project.trackSettings?.layout?.hidden ? 'Show Layout track' : 'Bypass Layout track'}
                aria-pressed={Boolean(project.trackSettings?.layout?.hidden)}
                onClick={() => updateTrackSetting('layout', { hidden: !project.trackSettings?.layout?.hidden })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.layout?.hidden ? 'text-[var(--status-danger-text)] bg-[var(--status-danger)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.layout?.hidden ? <EyeOff className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
              </button>
            </span>
          </div>
          <div
            data-testid="timeline-overlays-label"
            className="h-7 shrink-0 border-b border-[var(--divider-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-1 text-left transition-all"
          >
            <button
              type="button"
              aria-label={hasOverlays ? 'Overlays track' : 'Configure Overlays track'}
              onClick={() => !hasOverlays && onOpenTool('overlays')}
              className={`inline-flex items-center gap-1.5 min-w-0 flex-1 ${!hasOverlays ? 'cursor-pointer text-[var(--text-muted)]' : ''}`}
              title={hasOverlays ? 'Overlays, Callouts & Privacy Masks' : 'Click to configure Overlays'}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] shrink-0" />
              <span className="truncate">Overlays</span>
            </button>
            <span className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                data-testid="track-lock-overlays"
                aria-label={project.trackSettings?.overlays?.locked ? 'Unlock Overlays track' : 'Lock Overlays track'}
                aria-pressed={Boolean(project.trackSettings?.overlays?.locked)}
                onClick={() => updateTrackSetting('overlays', { locked: !project.trackSettings?.overlays?.locked })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.overlays?.locked ? 'text-[var(--status-warning-text)] bg-[var(--status-warning)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.overlays?.locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
              </button>
              <button
                type="button"
                data-testid="track-hide-overlays"
                aria-label={project.trackSettings?.overlays?.hidden ? 'Show Overlays track' : 'Hide Overlays track'}
                aria-pressed={Boolean(project.trackSettings?.overlays?.hidden)}
                onClick={() => updateTrackSetting('overlays', { hidden: !project.trackSettings?.overlays?.hidden })}
                className={`relative p-1 rounded-[var(--radius-xs)] cursor-pointer before:content-[''] before:absolute before:-inset-1.5 ${project.trackSettings?.overlays?.hidden ? 'text-[var(--status-danger-text)] bg-[var(--status-danger)]/15' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {project.trackSettings?.overlays?.hidden ? <EyeOff className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
              </button>
            </span>
          </div>
        </div>

        {/* Tracks Area */}
        <div ref={tracksScrollRef} className="flex-1 self-start min-h-full overflow-x-auto overflow-y-hidden overscroll-x-contain relative bg-[var(--bg-stage)]">
          <div style={{ width: `${trackWidthPx}px` }} className="min-h-full pb-3 relative flex flex-col">
            {/* Time Ruler (touch-friendly 28px mobile / 24px desktop) */}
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
              className="h-7 sm:h-6 shrink-0 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)] relative cursor-ew-resize touch-none"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  style={{ left: `${sec * timelineZoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-[var(--border-subtle)] pl-1.5 text-[11px] font-mono tabular-nums text-[var(--text-secondary)] flex items-center pointer-events-none"
                >
                  {sec < 60 ? sec + 's' : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}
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
              className="h-5 shrink-0 border-b border-[var(--divider-subtle)] bg-[var(--bg-panel)]/50 relative flex items-center"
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
              className={`h-11 shrink-0 border-b border-[var(--divider-subtle)] relative flex items-center py-1.5 transition-opacity ${
                project.trackSettings?.video?.hidden ? 'opacity-45' : ''
              }`}
            >
              {dropInsertPx !== null && (
                <div
                  style={{ left: `${dropInsertPx}px` }}
                  className="absolute top-0.5 bottom-0.5 w-0.5 bg-[var(--brand-periwinkle)] z-30 pointer-events-none shadow-[0_0_8px_rgba(89,111,201,0.8)]"
                />
              )}
              {project.clips.map((clip, idx) => {
                const bounds = getClipTimelineBounds(project.clips, idx);
                const leftPx = bounds.startMs * pxPerMs;
                const durationMs = bounds.endMs - bounds.startMs;
                // Padding and handle hit boxes must stay within the time interval.
                const widthPx = Math.max(1, durationMs * pxPerMs);
                const compact = widthPx < 80 || (clip.speed !== 1 && widthPx < 112);
                const narrow = widthPx < 44;
                const inMultiSel =
                  selectedClipIds.length > 0
                    ? selectedClipIds.includes(clip.id)
                    : clip.id === selectedClipId;
                const isSelected = inMultiSel && !selectedZoomId && !selectedLayoutId && !selectedAnnotationId;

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

                const clipLabel = clip.isFreeze
                  ? `Freeze ${((clip.freezeDurationMs ?? 2000) / 1000).toFixed(1)}s`
                  : `Clip ${idx + 1}`;
                const frameStatus = clipThumbs.length === 0 && widthPx >= 110
                  ? (status === 'unavailable' ? 'Frames unavailable' : 'Loading frames...')
                  : '';
                const speedLabel = !clip.isFreeze && clip.speed !== 1 ? `${clip.speed}×` : '';
                return (
                  <div
                    key={clip.id}
                    data-testid={`timeline-clip-${idx}`}
                    data-density={narrow ? 'narrow' : compact ? 'compact' : undefined}
                    title={`${clipLabel} · ${(durationMs / 1000).toFixed(2)} s${narrow ? ' · Double-click to zoom in' : ''}`}
                    onDoubleClick={narrow ? () => setTimelineZoom(zoomForTrim(durationMs)) : undefined}
                    role="button"
                    tabIndex={0}
                    aria-label={[clipLabel, speedLabel, frameStatus, clip.isFreeze && `Freeze clip ${idx + 1}`].filter(Boolean).join(' ')}
                    aria-pressed={isSelected}
                    data-range-selected={isSelected}
                    onKeyDown={(event) => activateRange(event, () => selectClip(clip.id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'replace'))}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      const mode = event.shiftKey
                        ? 'range'
                        : event.ctrlKey || event.metaKey
                        ? 'toggle'
                        : 'replace';
                      selectClip(clip.id, mode);
                      if (mode === 'replace') {
                        startClipReorderDrag(event, clip.id);
                      }
                    }}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px`, paddingInline: compact ? 0 : undefined }}
                    className={`group absolute top-1.5 bottom-1.5 rounded-[var(--radius-sm)] border overflow-hidden flex items-center justify-between px-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] ${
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
                        <div className="absolute inset-0 filmstrip-shade" />
                      </div>
                    ) : null}

                    {/* Left Trim Handle */}
                    <div
                      data-trim-handle=""
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'left')}
                      className="relative z-10 w-3 sm:w-2 -ml-2.5 self-stretch bg-white/10 group-hover:bg-[var(--text-accent)]/65 hover:!bg-[var(--text-accent)] cursor-ew-resize touch-none shrink-0 transition-colors before:content-[''] before:absolute before:inset-y-0 before:-inset-x-1.5"
                    />
                    {compact && widthPx >= 12 + String(idx + 1).length * 7 && (
                      <span aria-hidden="true" data-number={idx + 1}
                        className="pointer-events-none absolute inset-0 grid place-items-center bg-black/50 text-white text-xs font-medium tabular-nums before:content-[attr(data-number)]" />
                    )}
                    <span className={compact ? 'sr-only' : 'relative z-10 text-xs font-medium text-[var(--text-primary)] truncate rounded-[var(--radius-xs)] bg-[var(--bg-canvas)]/85 px-1.5 py-0.5 flex items-center gap-1'}>
                      {clip.isFreeze && <Snowflake className="w-3 h-3 text-[var(--status-warning-text)] shrink-0" />}
                      {clipLabel}
                    </span>
                    {speedLabel && (
                      <span className={compact ? 'sr-only' : 'relative z-10 text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)] text-white shadow-sm'}>
                        {' '}{speedLabel}
                      </span>
                    )}
                    {frameStatus && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-muted)] pointer-events-none">
                        {' '}{frameStatus}
                      </span>
                    )}
                    {/* Right Trim Handle */}
                    <div
                      data-trim-handle=""
                      onPointerDown={(e) => startClipTrim(e, clip.id, 'right')}
                      className="relative z-10 w-3 sm:w-2 -mr-2.5 self-stretch bg-white/10 group-hover:bg-[var(--text-accent)]/65 hover:!bg-[var(--text-accent)] cursor-ew-resize touch-none shrink-0 transition-colors before:content-[''] before:absolute before:inset-y-0 before:-inset-x-1.5"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: Audio Waveform + Silence Regions */}
            <div
              onPointerDown={handleScrubPointer}
              className="h-8 shrink-0 border-b border-[var(--divider-subtle)] relative bg-[var(--track-audio-bg)] flex items-center"
            >
              <canvas
                ref={waveformCanvasRef}
                style={{ width: `${contentWidthPx}px` }}
                className="h-7 pointer-events-none shrink-0"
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
              className={`h-7 shrink-0 border-b border-[var(--divider-subtle)] relative flex items-center transition-opacity ${
                project.trackSettings?.zoom?.hidden ? 'opacity-45' : ''
              }`}
            >
              {project.zoomSegments.map((zoom) => {
                const leftPx = zoom.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (zoom.endTimeMs - zoom.startTimeMs) * pxPerMs);
                const isSelected = zoom.id === selectedZoomId;
                const zoomLabel = widthPx >= 76 && zoom.preset
                  ? `${zoom.scale.toFixed(1)}× · ${zoom.preset}`
                  : `${zoom.scale.toFixed(1)}×`;

                return (
                  <div
                    key={zoom.id}
                    data-range-selected={isSelected}
                    role="button"
                    tabIndex={0}
                    aria-label={`Zoom at ${(zoom.startTimeMs / 1000).toFixed(1)} seconds, ${zoom.scale.toFixed(1)} times, ${zoomLabel}`}
                    aria-pressed={isSelected}
                    onPointerDown={(e) => startZoomDrag(e, zoom.id, 'move')}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      e.stopPropagation();
                      selectZoom(zoom, true);
                    }}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1.5 bottom-1.5 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                      isSelected
                        ? 'bg-[var(--track-zoom-selected)] text-white border-[var(--brand-porcelain)]'
                        : 'bg-[var(--track-zoom-bg)] text-[var(--text-primary)] border-[var(--track-zoom-border)] hover:bg-[var(--action-primary)]/30'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startZoomDrag(e, zoom.id, 'left')}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-[var(--radius-sm)] hover:bg-white/30"
                    />
                    <span className={`text-xs font-mono tabular-nums font-medium truncate ${isSelected && widthPx > tracksViewportW ? 'sticky left-3 mr-auto' : ''}`}>
                      {zoomLabel}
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
              className="h-7 shrink-0 border-b border-[var(--divider-subtle)] relative flex items-center transition-all"
            >
              {!hasLayouts && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onOpenTool('camera')}
                  className="mx-1 rounded-[var(--radius-xs)] px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  + Add layout
                </button>
              )}
              {(project.layoutSegments ?? []).map((lay) => {
                const leftPx = lay.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (lay.endTimeMs - lay.startTimeMs) * pxPerMs);
                const isSelected = lay.id === selectedLayoutId;

                return (
                  <div
                    key={lay.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Layout ${lay.layout}`}
                    aria-pressed={isSelected}
                    data-range-selected={isSelected}
                    onKeyDown={(event) => activateRange(event, () => {
                      setSelectedLayoutId(lay.id);
                      revealRange(lay.startTimeMs, lay.endTimeMs);
                    })}
                    onPointerDown={(e) => startLayoutDrag(e, lay.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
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
              data-testid="timeline-overlays-track"
              className={`h-7 shrink-0 border-b border-[var(--divider-subtle)] relative flex items-center transition-all ${
                project.trackSettings?.overlays?.hidden ? 'opacity-45' : ''
              }`}
            >
              {!hasOverlays && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onOpenTool('overlays')}
                  className="mx-1 rounded-[var(--radius-xs)] px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  + Add overlay
                </button>
              )}
              {(project.annotations ?? []).map((ann) => {
                const leftPx = ann.startTimeMs * pxPerMs;
                const widthPx = Math.max(24, (ann.endTimeMs - ann.startTimeMs) * pxPerMs);
                const isSelected = ann.id === selectedAnnotationId;

                return (
                  <div
                    key={ann.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Overlay ${ann.type}`}
                    aria-pressed={isSelected}
                    data-range-selected={isSelected}
                    onKeyDown={(event) => activateRange(event, () => {
                      setSelectedAnnotationId(ann.id);
                      revealRange(ann.startTimeMs, ann.endTimeMs);
                    })}
                    onPointerDown={(e) => startAnnotationDrag(e, ann.id, 'move')}
                    style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                    className={`absolute top-1 bottom-1 rounded-[var(--radius-sm)] border flex items-center justify-center px-3 cursor-grab active:cursor-grabbing transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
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
                data-testid="timeline-snap-guide"
                style={{ left: `${activeSnapMs * pxPerMs}px` }}
                className="absolute top-0 bottom-0 w-px bg-[var(--snap-guide-color)] pointer-events-none z-20"
              />
            )}

            {/* Signature Framely Playhead (Cap in Time Ruler, subtle needle through tracks) */}
            <TimelinePlayhead pxPerMs={pxPerMs} />
          </div>
        </div>
      </div>
    </section>
  );
}
