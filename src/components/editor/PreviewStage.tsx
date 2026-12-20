import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Crosshair,
  Maximize2,
  Minimize2,
  Scan,
} from 'lucide-react';
import { IconButton, ToolbarButton } from '../ui';
import { loadMediaBlob } from '../../db/database';
import {
  buildVoiceProcessingGraph,
  computeClipTransitionAudioGain,
  computeEnvelopeGain,
  resolveAudioTrackState,
} from '../../engine/audio/audioProcessor';
import { playLiveClickSound } from '../../engine/audio/clickSoundSynthesizer';
import {
  computeScreenFrameRect,
  renderFrame,
} from '../../engine/compositor/renderFrame';
import { captureLookThumbnailSource } from '../../engine/compositor/lookThumbnailRenderer';
import { applyLookRecipe, findLookRecipe } from '../../engine/presets/lookRecipes';
import {
  getCanvasDimensions,
  getClipDurationMs,
  getClipTimelineBounds,
  getEditBoundariesMs,
  mapTimelineToSource,
} from '../../engine/compositor/timelineMath';
import { getEditedDurationMs, useProjectStore } from '../../store/useProjectStore';
import { CanvasOverlayController } from './CanvasOverlayController';
import { StageViewport } from './StageViewport';

function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

function TransportCurrentTime({ fps }: { fps: number }) {
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const frameIdx = Math.floor(((Math.max(0, currentTimeMs) % 1000) / 1000) * fps);
  return (
    <>
      <span data-testid="transport-current-time">{formatTimecode(currentTimeMs)}</span>
      <span
        data-testid="transport-frame-badge"
        className="hidden xl:inline ml-1 text-[10px] text-[var(--text-muted)]"
        title={`Output frame index (${fps} fps output stepping)`}
      >
        f{frameIdx.toString().padStart(2, '0')}
      </span>
    </>
  );
}

export function PreviewStage({
  onScreenVideoReady,
  portraitFocused,
  onTogglePortraitFocus,
  mobilePaneMode,
  onCycleMobilePane,
  compactTransport,
}: {
  onScreenVideoReady?: (video: HTMLVideoElement | null) => void;
  portraitFocused: boolean;
  onTogglePortraitFocus?: () => void;
  mobilePaneMode?: 'split' | 'preview' | 'timeline';
  onCycleMobilePane?: () => void;
  compactTransport?: boolean;
}) {
  const project = useProjectStore((s) => s.project);
  const isPlaying = useProjectStore((s) => s.isPlaying);
  const shuttleSpeed = useProjectStore((s) => s.shuttleSpeed);
  const bypassAudioProcessing = useProjectStore((s) => s.bypassAudioProcessing);
  const selectedZoomId = useProjectStore((s) => s.activeInspectorTab === 'zoom' ? s.selectedZoomId : null);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);
  const previewQuality = useProjectStore((s) => s.previewQuality);
  const showSafeAreaGuides = useProjectStore((s) => s.showSafeAreaGuides);
  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const setPreviewQuality = useProjectStore((s) => s.setPreviewQuality);
  const setShowSafeAreaGuides = useProjectStore((s) => s.setShowSafeAreaGuides);
  const togglePlay = useProjectStore((s) => s.togglePlay);
  const updateZoomSegment = useProjectStore((s) => s.updateZoomSegment);
  const updateAnnotation = useProjectStore((s) => s.updateAnnotation);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const screenVideoRef = useRef<HTMLMediaElement | null>(null);
  const extraVideosRef = useRef<Map<string, { video: HTMLVideoElement; url: string }>>(new Map());
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const segmentedWebcamRef = useRef<CanvasImageSource | null>(null);
  const isSegmentingRef = useRef(false);
  const lastSegKeyRef = useRef('');
  const schedulePausedDrawRef = useRef<(() => void) | null>(null);
  const customBgRef = useRef<HTMLImageElement | null>(null);
  const brandLogoRef = useRef<HTMLImageElement | null>(null);
  const outgoingFrameRef = useRef<HTMLCanvasElement | null>(null);
  const lastScreenElRef = useRef<HTMLVideoElement | null>(null);
  const voiceGraphRef = useRef<{
    ctx: AudioContext;
    updateConfig: (cfg: NonNullable<typeof project>['audioConfig']) => void;
    setEnvelopeScale: (scale: number) => void;
    pulseCutFade: () => void;
    disconnect: () => void;
  } | null>(null);
  const seekStateRef = useRef(
    new WeakMap<HTMLMediaElement, { inFlight: boolean; pendingSec: number | null }>()
  );

  const requestCoalescedSeek = useCallback((video: HTMLMediaElement, targetSec: number) => {
    const map = seekStateRef.current;
    let st = map.get(video);
    if (!st) {
      st = { inFlight: false, pendingSec: null };
      map.set(video, st);
    }
    const maxSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.max(0, video.duration - 0.01)
        : Math.max(0, targetSec);
    const clamped = Math.max(0, Math.min(targetSec, maxSec));
    if (Math.abs(video.currentTime - clamped) <= 0.015 && !st.inFlight) return;

    st.pendingSec = clamped;
    if (st.inFlight) return;

    const drainNext = () => {
      if (!st || st.pendingSec === null) {
        if (st) st.inFlight = false;
        return;
      }
      const nextSec = st.pendingSec;
      st.pendingSec = null;
      if (Math.abs(video.currentTime - nextSec) <= 0.01) {
        st.inFlight = false;
        return;
      }
      st.inFlight = true;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('seeked', finish);
        drainNext();
      };
      const timer = setTimeout(finish, 180);
      video.addEventListener('seeked', finish);
      video.currentTime = nextSec;
    };

    drainNext();
  }, []);

  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [seekPending, setSeekPending] = useState(false);
  const seekPendingRef = useRef(false);
  const [canvasViewMode, setCanvasViewMode] = useState<'fit' | 'actual'>('fit');

  // Load screen & webcam blobs from IndexedDB into hidden <video> elements
  useEffect(() => {
    if (!project) return;
    let screenUrl: string | null = null;
    let webcamUrl: string | null = null;
    let cancelled = false;

    setMediaReady(false);
    setMediaError(null);
    // Clear any stale frame from a previously open project immediately
    const canvasEl = canvasRef.current;
    const clearCtx = canvasEl?.getContext('2d');
    if (canvasEl && clearCtx) {
      clearCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }

    const loadMedia = async () => {
      const screenRec = await loadMediaBlob(project.media.screenBlobId);
      if (cancelled) return;
      if (!screenRec) {
        setMediaError('Project source media could not be found in local IndexedDB storage.');
        return;
      }

      screenUrl = URL.createObjectURL(screenRec.blob);
      const isAudioOnly =
        project.media.captureSource === 'audio' || screenRec.mimeType.startsWith('audio/');
      const sv: HTMLMediaElement = isAudioOnly
        ? document.createElement('audio')
        : Object.assign(document.createElement('video'), { playsInline: true });
      const mimeLower = (screenRec.mimeType || '').toLowerCase();
      const baseMime = mimeLower.split(';')[0].trim();
      const codecSupported =
        !baseMime ||
        sv.canPlayType(mimeLower) !== '' ||
        sv.canPlayType(baseMime) !== '';
      const decodedOk = !codecSupported
        ? false
        : await new Promise<boolean>((resolve) => {
            let settled = false;
            const settle = (ok: boolean) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              sv.onloadeddata = null;
              sv.oncanplay = null;
              sv.onerror = null;
              resolve(ok);
            };
            const timer = window.setTimeout(
              () => settle(sv.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA),
              mimeLower.includes('webm') ? 4500 : 12000
            );
            sv.onloadeddata = () => settle(true);
            sv.oncanplay = () => settle(true);
            sv.onerror = () => settle(false);
            sv.src = screenUrl!;
            sv.preload = 'auto';
            sv.preservesPitch = true;
          });
      if (cancelled) return;
      if (!decodedOk) {
        setMediaError(
          isAudioOnly
            ? 'This browser cannot decode the recorded audio codec.'
            : mimeLower.includes('webm')
            ? 'This browser cannot decode WebM video (.webm). Import an MP4/MOV recording or open this project in desktop Chrome, Edge, Firefox, or Brave.'
            : 'This browser cannot decode this video format or local object-URL stream. Open in desktop Chrome, Edge, Firefox, Brave, or Safari.'
        );
        return;
      }
      screenVideoRef.current = sv;
      onScreenVideoReady?.(sv instanceof HTMLVideoElement ? sv : null);

      if (project.media.webcamBlobId) {
        const camRec = await loadMediaBlob(project.media.webcamBlobId);
        if (!cancelled && camRec) {
          webcamUrl = URL.createObjectURL(camRec.blob);
          const wv = document.createElement('video');
          wv.src = webcamUrl;
          wv.preload = 'auto';
          wv.muted = true;
          wv.playsInline = true;
          await new Promise<void>((resolve) => {
            wv.onloadeddata = () => resolve();
            wv.onerror = () => resolve();
          });
          if (!cancelled) webcamVideoRef.current = wv;
        }
      } else {
        webcamVideoRef.current = null;
      }

      if (cancelled) return;

      // Pre-warm the initial frame at the current playhead before revealing the canvas to avoid a black flash
      const latestProj = useProjectStore.getState().project;
      const startMs = useProjectStore.getState().currentTimeMs;
      const initMapping = latestProj ? mapTimelineToSource(latestProj.clips, startMs) : null;
      if (initMapping && initMapping.sourceTimeMs > 40) {
        const initSec = initMapping.sourceTimeMs / 1000;
        const seekInit = (vid: HTMLMediaElement | null) =>
          new Promise<void>((resolve) => {
            if (!vid) { resolve(); return; }
            const clamped = Math.max(0, Math.min(initSec, Number.isFinite(vid.duration) && vid.duration > 0.02 ? vid.duration - 0.02 : initSec));
            if (Math.abs(vid.currentTime - clamped) <= 0.02) { resolve(); return; }
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              clearTimeout(t);
              vid.removeEventListener('seeked', finish);
              resolve();
            };
            const t = setTimeout(finish, 250);
            vid.addEventListener('seeked', finish);
            vid.currentTime = clamped;
          });
        await Promise.all([seekInit(sv), seekInit(webcamVideoRef.current)]);
      }

      if (!cancelled && latestProj) {
        const stageCanvas = canvasRef.current;
        const stageCtx = stageCanvas?.getContext('2d');
        if (stageCanvas && stageCtx && sv.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          renderFrame(
            stageCtx,
            latestProj,
            startMs,
            {
              screenVideo: sv instanceof HTMLVideoElement ? sv : null,
              webcamVideo: webcamVideoRef.current,
              segmentedWebcam: segmentedWebcamRef.current,
              customBgImage: customBgRef.current,
              brandLogoImage: brandLogoRef.current,
            },
            stageCanvas.width,
            stageCanvas.height
          );
        }
        setMediaReady(true);
      }
    };

    void loadMedia();

    return () => {
      cancelled = true;
      onScreenVideoReady?.(null);
      if (screenVideoRef.current) {
        screenVideoRef.current.pause();
        screenVideoRef.current.removeAttribute('src');
        screenVideoRef.current.load();
        screenVideoRef.current = null;
      }
      if (webcamVideoRef.current) {
        webcamVideoRef.current.pause();
        webcamVideoRef.current.removeAttribute('src');
        webcamVideoRef.current.load();
        webcamVideoRef.current = null;
      }
      extraVideosRef.current.forEach(({ video: v, url }) => {
        v.pause();
        v.removeAttribute('src');
        v.load();
        URL.revokeObjectURL(url);
      });
      extraVideosRef.current.clear();
      if (voiceGraphRef.current) {
        voiceGraphRef.current.disconnect();
        void voiceGraphRef.current.ctx.close().catch(() => {});
        voiceGraphRef.current = null;
      }
      if (screenUrl) URL.revokeObjectURL(screenUrl);
      if (webcamUrl) URL.revokeObjectURL(webcamUrl);
    };
  }, [project?.id, project?.media.screenBlobId, project?.media.webcamBlobId]);

  // Load custom background image from IndexedDB if selected
  useEffect(() => {
    const customId = project?.canvasStyle.customImageId;
    if (!customId) {
      customBgRef.current = null;
      return;
    }
    let bgUrl: string | null = null;
    let cancelled = false;

    void loadMediaBlob(customId).then((rec) => {
      if (cancelled || !rec) return;
      bgUrl = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        if (!cancelled) {
          customBgRef.current = img;
          schedulePausedDrawRef.current?.();
        }
      };
      img.src = bgUrl;
    });

    return () => {
      cancelled = true;
      if (bgUrl) URL.revokeObjectURL(bgUrl);
    };
  }, [project?.canvasStyle.customImageId]);

  // Load brand logo watermark image if set
  useEffect(() => {
    const logoId = project?.brandWatermark?.logoBlobId;
    if (!logoId) {
      brandLogoRef.current = null;
      return;
    }
    let logoUrl: string | null = null;
    let cancelled = false;
    void loadMediaBlob(logoId).then((rec) => {
      if (cancelled || !rec) return;
      logoUrl = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        if (!cancelled) {
          brandLogoRef.current = img;
          schedulePausedDrawRef.current?.();
        }
      };
      img.src = logoUrl;
    });
    return () => {
      cancelled = true;
      if (logoUrl) URL.revokeObjectURL(logoUrl);
    };
  }, [project?.brandWatermark?.logoBlobId]);

  // Load any extra appended video clips
  useEffect(() => {
    if (!project) return;
    const neededIds = Array.from(
      new Set(
        project.clips
          .map((c) => c.sourceBlobId)
          .filter((id): id is string => Boolean(id && id !== project.media.screenBlobId))
      )
    );
    const neededSet = new Set(neededIds);
    // Prune videos whose clips were deleted so decoder RAM & object URLs release immediately
    for (const [existingId, entry] of extraVideosRef.current.entries()) {
      if (!neededSet.has(existingId)) {
        entry.video.pause();
        entry.video.removeAttribute('src');
        entry.video.load();
        URL.revokeObjectURL(entry.url);
        extraVideosRef.current.delete(existingId);
      }
    }

    let cancelled = false;

    void Promise.all(
      neededIds.map(async (id) => {
        if (extraVideosRef.current.has(id)) return;
        const rec = await loadMediaBlob(id);
        if (cancelled || !rec) return;
        const url = URL.createObjectURL(rec.blob);
        const v = document.createElement('video');
        v.src = url;
        v.preload = 'auto';
        v.playsInline = true;
        v.preservesPitch = true;
        await new Promise<void>((r) => {
          v.onloadeddata = () => r();
          v.onerror = () => r();
        });
        if (cancelled) {
          v.pause();
          v.removeAttribute('src');
          v.load();
          URL.revokeObjectURL(url);
          return;
        }
        extraVideosRef.current.set(id, { video: v, url });
        schedulePausedDrawRef.current?.();
      })
    );

    return () => {
      cancelled = true;
    };
  }, [project?.clips, project?.media.screenBlobId]);

  // Sync audio volume, mute & Studio Voice Enhance Web Audio DSP graph
  useEffect(() => {
    const sv = screenVideoRef.current;
    if (!sv || !project) return;

    if (!voiceGraphRef.current && isPlaying) {
      try {
        const audioCtx = new AudioContext();
        const source = audioCtx.createMediaElementSource(sv);
        const graph = buildVoiceProcessingGraph(
          audioCtx,
          source,
          audioCtx.destination,
          project.audioConfig
        );
        voiceGraphRef.current = {
          ctx: audioCtx,
          updateConfig: graph.updateConfig,
          setEnvelopeScale: graph.setEnvelopeScale,
          pulseCutFade: graph.pulseCutFade,
          disconnect: graph.disconnect,
        };
      } catch {
        // Fallback to native element volume if MediaElementSource cannot attach
      }
    }

    const { speechAudible } = resolveAudioTrackState(project);
    const reverseMuted = shuttleSpeed < 0;
    const isMutedNow = !speechAudible || reverseMuted;
    const effectiveAudioConfig = bypassAudioProcessing
      ? {
          ...project.audioConfig,
          voiceEnhance: false,
          voiceEnhanceIntensity: 'off' as const,
          humFilterHz: 0 as const,
          noiseReduction: false,
          autoLevel: false,
          muted: isMutedNow,
        }
      : { ...project.audioConfig, muted: isMutedNow };

    if (voiceGraphRef.current) {
      if (isPlaying && voiceGraphRef.current.ctx.state === 'suspended') {
        void voiceGraphRef.current.ctx.resume().catch(() => {});
      }
      voiceGraphRef.current.updateConfig(effectiveAudioConfig);
      sv.muted = isMutedNow;
      sv.volume = 1;
    } else {
      sv.muted = isMutedNow;
      sv.volume = Math.max(0, Math.min(1, project.audioConfig.volume));
    }
  }, [project?.audioConfig, project?.trackSettings?.audio, bypassAudioProcessing, shuttleSpeed, mediaReady, isPlaying]);

  // Keep canvas intrinsic pixel dimensions synchronized immediately on mount, aspect-ratio, and preview-quality changes
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !project) return;
    const baseDims = getCanvasDimensions(
      project.canvasStyle.aspectRatio,
      project.media.width,
      project.media.height,
      '720p',
      project.canvasStyle.customAspectRatio
    );
    const qualityScale = previewQuality === '480p' ? 480 / 720 : 1;
    const dpr =
      previewQuality === 'auto'
        ? Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
        : 1;
    const renderW = Math.max(2, Math.floor((baseDims.width * qualityScale * dpr) / 2) * 2);
    const renderH = Math.max(2, Math.floor((baseDims.height * qualityScale * dpr) / 2) * 2);
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }
  }, [
    project?.id,
    project?.canvasStyle.aspectRatio,
    project?.canvasStyle.customAspectRatio?.width,
    project?.canvasStyle.customAspectRatio?.height,
    project?.media.width,
    project?.media.height,
    previewQuality,
  ]);

  // Playback loop + continuous Canvas rendering
  useEffect(() => {
    const initialProject = useProjectStore.getState().project;
    if (!initialProject || !mediaReady) return;
    const canvas = canvasRef.current;
    const sv = screenVideoRef.current;
    if (!canvas || !sv) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const baseDims = getCanvasDimensions(
      initialProject.canvasStyle.aspectRatio,
      initialProject.media.width,
      initialProject.media.height,
      '720p',
      initialProject.canvasStyle.customAspectRatio
    );
    const qualityScale = previewQuality === '480p' ? 480 / 720 : 1;
    const dpr =
      previewQuality === 'auto'
        ? Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
        : 1;
    const renderW = Math.max(2, Math.floor((baseDims.width * qualityScale * dpr) / 2) * 2);
    const renderH = Math.max(2, Math.floor((baseDims.height * qualityScale * dpr) / 2) * 2);
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }

    let rafId = 0;
    let lastWallMs = performance.now();
    let activeTimeMs = useProjectStore.getState().currentTimeMs;
    let prevSourceMs = mapTimelineToSource(initialProject.clips, activeTimeMs)?.sourceTimeMs ?? 0;
    let prevClipId = mapTimelineToSource(initialProject.clips, activeTimeMs)?.clip.id ?? null;
    let lastClickKey = '';
    let wasFreeze = false;

    if (isPlaying) {
      const mapping = mapTimelineToSource(initialProject.clips, activeTimeMs);
      if (mapping) {
        sv.preservesPitch = true;
        sv.playbackRate = mapping.speed;
        if (Math.abs(sv.currentTime - mapping.sourceTimeMs / 1000) > 0.06) {
          sv.currentTime = mapping.sourceTimeMs / 1000;
        }
        if (mapping.clip.isFreeze) {
          wasFreeze = true;
          sv.pause();
          webcamVideoRef.current?.pause();
        } else {
          void sv.play().catch(() => {});
          const wv = webcamVideoRef.current;
          if (wv) {
            wv.playbackRate = mapping.speed;
            if (Math.abs(wv.currentTime - mapping.sourceTimeMs / 1000) > 0.08) {
              wv.currentTime = mapping.sourceTimeMs / 1000;
            }
            void wv.play().catch(() => {});
          }
        }
      }
    } else {
      sv.pause();
      webcamVideoRef.current?.pause();
    }

    const drawLoop = (now: number) => {
      const latestProject = useProjectStore.getState().project;
      if (!latestProject) return;

      const dtMs = now - lastWallMs;
      lastWallMs = now;
      const totalDuration = getEditedDurationMs(latestProject.clips);

      if (isPlaying) {
        const shuttle = useProjectStore.getState().shuttleSpeed || 1;
        activeTimeMs += dtMs * shuttle;
        if (activeTimeMs >= totalDuration) {
          activeTimeMs = 0;
          lastClickKey = '';
          setCurrentTimeMs(0);
          setIsPlaying(false);
          return;
        }
        if (activeTimeMs <= 0 && shuttle < 0) {
          activeTimeMs = 0;
          lastClickKey = '';
          setCurrentTimeMs(0);
          setIsPlaying(false);
          return;
        }

        const mapping = mapTimelineToSource(latestProject.clips, activeTimeMs);
        if (mapping) {
          const { musicAndSfxAudible } = resolveAudioTrackState(latestProject);
          const deltaSrcMs = mapping.sourceTimeMs - prevSourceMs;
          if (
            shuttle > 0 &&
            musicAndSfxAudible &&
            !mapping.clip.isFreeze &&
            deltaSrcMs > 0 &&
            deltaSrcMs <= 250 &&
            latestProject.cursorConfig?.clickSoundEnabled &&
            latestProject.telemetry?.cursorEvents.length
          ) {
            for (const ev of latestProject.telemetry.cursorEvents) {
              if (
                (ev.type === 'click' || ev.type === 'mousedown') &&
                ev.t > prevSourceMs &&
                ev.t <= mapping.sourceTimeMs
              ) {
                const key = `${mapping.clip.id}:${ev.t}`;
                if (key !== lastClickKey) {
                  lastClickKey = key;
                  playLiveClickSound(
                    latestProject.cursorConfig?.clickSoundStyle ?? 'macos-trackpad',
                    latestProject.cursorConfig?.clickSoundVolume ?? 0.45
                  );
                }
                break;
              }
            }
          }
          prevSourceMs = mapping.sourceTimeMs;
          if (mapping.clip.id !== prevClipId) {
            const prevEl = lastScreenElRef.current;
            if (prevEl && mapping.clip.transition === 'crossfade') {
              const sw = prevEl.videoWidth || latestProject.media.width || 1280;
              const sh = prevEl.videoHeight || latestProject.media.height || 720;
              if (!outgoingFrameRef.current) {
                outgoingFrameRef.current = document.createElement('canvas');
              }
              outgoingFrameRef.current.width = sw;
              outgoingFrameRef.current.height = sh;
              outgoingFrameRef.current.getContext('2d')?.drawImage(prevEl, 0, 0, sw, sh);
            } else if (mapping.clip.transition !== 'crossfade') {
              outgoingFrameRef.current = null;
            }
            prevClipId = mapping.clip.id;
            voiceGraphRef.current?.pulseCutFade();
          }

          const clipBounds = getClipTimelineBounds(latestProject.clips, mapping.clipIndex);
          const transGain = computeClipTransitionAudioGain(
            latestProject.clips,
            mapping.clipIndex,
            activeTimeMs - clipBounds.startMs,
            getClipDurationMs(mapping.clip)
          );
          const envGain =
            computeEnvelopeGain(
              activeTimeMs,
              totalDuration,
              latestProject.audioConfig,
              mapping.clip.volume ?? 1
            ) * transGain;
          if (voiceGraphRef.current) {
            voiceGraphRef.current.setEnvelopeScale(envGain);
          } else {
            sv.volume = Math.max(0, Math.min(1, latestProject.audioConfig.volume * envGain));
          }

          const expectedSec = mapping.sourceTimeMs / 1000;
          if (mapping.clip.isFreeze || shuttle < 0) {
            if (!wasFreeze) {
              wasFreeze = true;
              sv.pause();
              webcamVideoRef.current?.pause();
            }
            if (shuttle < 0) {
              requestCoalescedSeek(sv, expectedSec);
              const wv = webcamVideoRef.current;
              if (wv) requestCoalescedSeek(wv, expectedSec);
            } else {
              if (Math.abs(sv.currentTime - expectedSec) > 0.04) {
                sv.currentTime = expectedSec;
              }
              const wv = webcamVideoRef.current;
              if (wv && Math.abs(wv.currentTime - expectedSec) > 0.06) {
                wv.currentTime = expectedSec;
              }
            }
          } else {
            if (wasFreeze) {
              wasFreeze = false;
              void sv.play().catch(() => {});
              void webcamVideoRef.current?.play().catch(() => {});
            }
            const effRate = Math.max(0.25, Math.min(4, mapping.speed * shuttle));
            sv.preservesPitch = true;
            if (sv.playbackRate !== effRate) sv.playbackRate = effRate;
            if (Math.abs(sv.currentTime - expectedSec) > 0.12) {
              sv.currentTime = expectedSec;
            }
            const wv = webcamVideoRef.current;
            if (wv) {
              if (wv.playbackRate !== effRate) wv.playbackRate = effRate;
              if (Math.abs(wv.currentTime - expectedSec) > 0.14) {
                wv.currentTime = expectedSec;
              }
            }
          }
        }
        setCurrentTimeMs(activeTimeMs);
      } else {
        activeTimeMs = useProjectStore.getState().currentTimeMs;
      }

      // Async non-blocking AI webcam segmentation refresh (avoid re-running same paused frame)
      const wv = webcamVideoRef.current;
      if (
        wv &&
        latestProject.webcamConfig.enabled &&
        latestProject.webcamConfig.bgMode !== 'original' &&
        !isSegmentingRef.current
      ) {
        const segKey = `${wv.currentTime.toFixed(3)}:${latestProject.webcamConfig.bgMode}:${latestProject.webcamConfig.bgBlurStrength}:${latestProject.webcamConfig.bgBackdropColor}`;
        if (lastSegKeyRef.current !== segKey) {
          lastSegKeyRef.current = segKey;
          isSegmentingRef.current = true;
          void import('../../engine/vision/cameraSegmenter')
            .then(({ processWebcamFrame }) => processWebcamFrame(wv, latestProject.webcamConfig))
            .then((res) => {
              segmentedWebcamRef.current = res;
              schedulePausedDrawRef.current?.();
            })
            .catch(() => {})
            .finally(() => {
              isSegmentingRef.current = false;
            });
        }
      } else if (!wv || latestProject.webcamConfig.bgMode === 'original') {
        segmentedWebcamRef.current = null;
        lastSegKeyRef.current = '';
      }

      const activeMapping = mapTimelineToSource(latestProject.clips, activeTimeMs);
      const activeScreenMedia =
        (activeMapping?.clip.sourceBlobId
          ? extraVideosRef.current.get(activeMapping.clip.sourceBlobId)?.video
          : null) ?? sv;
      const activeScreenVideoEl =
        activeScreenMedia instanceof HTMLVideoElement ? activeScreenMedia : null;

      let pending = false;
      if (!isPlaying && activeMapping) {
        const sourceSec = activeMapping.sourceTimeMs / 1000;
        const seek = (video: HTMLMediaElement | null) => {
          if (!video || video.error) return false;
          requestCoalescedSeek(video, sourceSec);
          return video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
        };
        const waitingForScreen = seek(activeScreenMedia);
        const waitingForWebcam = latestProject.webcamConfig.enabled && seek(wv);
        pending = waitingForScreen || waitingForWebcam;
      }
      if (pending !== seekPendingRef.current) {
        seekPendingRef.current = pending;
        setSeekPending(pending);
      }
      if (pending) {
        // Retain the last complete frame until the media for the new playhead is decoded.
        rafId = requestAnimationFrame(drawLoop);
        return;
      }

      const state = useProjectStore.getState();
      if (!isPlaying && state.activeInspectorTab === 'background' && activeScreenVideoEl) {
        captureLookThumbnailSource(latestProject.media.screenBlobId, activeScreenVideoEl, activeTimeMs);
      }
      const previewLookId = state.previewLookId;
      const previewRecipe = previewLookId ? findLookRecipe(previewLookId) : undefined;
      const renderTarget = previewRecipe ? applyLookRecipe(latestProject, previewRecipe) : latestProject;
      const guidesOn = useProjectStore.getState().showSafeAreaGuides;
      lastScreenElRef.current = activeScreenVideoEl;
      const activeBounds = activeMapping
        ? getClipTimelineBounds(renderTarget.clips, activeMapping.clipIndex)
        : null;
      const transDur = Math.max(120, Math.min(2000, activeMapping?.clip.transitionDurationMs ?? 350));
      const inCrossfadeWindow =
        Boolean(activeMapping && activeBounds && activeMapping.clip.transition === 'crossfade') &&
        activeTimeMs - (activeBounds?.startMs ?? 0) < transDur;

      let outgoingEl: CanvasImageSource | null = null;
      if (inCrossfadeWindow && activeMapping) {
        if (outgoingFrameRef.current) {
          outgoingEl = outgoingFrameRef.current;
        } else if (!isPlaying && activeMapping.clipIndex > 0) {
          const prevClip = renderTarget.clips[activeMapping.clipIndex - 1];
          const prevBlobId = prevClip?.sourceBlobId ?? latestProject.media.screenBlobId;
          const prevMedia =
            prevBlobId !== latestProject.media.screenBlobId
              ? extraVideosRef.current.get(prevBlobId)?.video ?? null
              : null;
          if (prevMedia && prevMedia.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            outgoingEl = prevMedia;
          }
        }
      }

      renderFrame(
        ctx,
        renderTarget,
        activeTimeMs,
        {
          screenVideo: activeScreenVideoEl,
          outgoingScreenVideo: outgoingEl,
          webcamVideo: webcamVideoRef.current,
          segmentedWebcam: segmentedWebcamRef.current,
          customBgImage: customBgRef.current,
          brandLogoImage: brandLogoRef.current,
        },
        canvas.width,
        canvas.height,
        guidesOn && !isPlaying ? { showSafeAreaGuides: true } : undefined
      );

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const needsAnimatedLoop =
        Boolean(renderTarget.canvasStyle.animatedBackground) && !reduceMotion;

      if (isPlaying || needsAnimatedLoop) {
        rafId = requestAnimationFrame(drawLoop);
      } else {
        rafId = 0;
      }
    };

    const scheduleDraw = () => {
      if (rafId === 0) {
        rafId = requestAnimationFrame(drawLoop);
      }
    };
    schedulePausedDrawRef.current = isPlaying ? null : scheduleDraw;
    scheduleDraw();

    let unsub: (() => void) | undefined;
    if (!isPlaying) {
      unsub = useProjectStore.subscribe((state, prev) => {
        if (
          state.currentTimeMs !== prev.currentTimeMs ||
          state.project !== prev.project ||
          state.previewLookId !== prev.previewLookId ||
          state.showSafeAreaGuides !== prev.showSafeAreaGuides ||
          state.activeInspectorTab !== prev.activeInspectorTab
        ) {
          scheduleDraw();
        }
      });
    }

    return () => {
      unsub?.();
      if (schedulePausedDrawRef.current === scheduleDraw) {
        schedulePausedDrawRef.current = null;
      }
      if (rafId !== 0) cancelAnimationFrame(rafId);
      sv.pause();
      webcamVideoRef.current?.pause();
    };
  }, [
    mediaReady,
    isPlaying,
    project?.id,
    project?.canvasStyle.aspectRatio,
    previewQuality,
    requestCoalescedSeek,
    setCurrentTimeMs,
    setIsPlaying,
  ]);

  // Convert pointer event on preview canvas into normalized (0..1) video target coordinates
  const pointerToVideoCoords = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas || !project) return null;
      const rect = canvas.getBoundingClientRect();
      const canvasX = ((clientX - rect.left) / rect.width) * canvas.width;
      const canvasY = ((clientY - rect.top) / rect.height) * canvas.height;

      const frameRect = computeScreenFrameRect(
        canvas.width,
        canvas.height,
        project.media.width,
        project.media.height,
        project
      );

      const normX = (canvasX - frameRect.x) / frameRect.width;
      const normY = (canvasY - frameRect.videoY) / frameRect.videoHeight;

      return {
        x: Math.max(0, Math.min(1, normX)),
        y: Math.max(0, Math.min(1, normY)),
      };
    },
    [project]
  );

  const selectedZoom = project?.zoomSegments.find((z) => z.id === selectedZoomId) ?? null;
  const selectedAnnotation =
    (project?.annotations ?? []).find((a) => a.id === selectedAnnotationId) ?? null;

  const dragOriginRef = useRef<
    | { type: 'zoom'; id: string; pointerId: number; targetX: number; targetY: number; lastX: number; lastY: number }
    | { type: 'ann'; id: string; pointerId: number; x: number; y: number; lastX: number; lastY: number }
    | null
  >(null);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!project || isPlaying || seekPending || dragOriginRef.current || !e.isPrimary || e.button !== 0) return;
    const coords = pointerToVideoCoords(e.clientX, e.clientY);
    if (!coords) return;

    if (selectedZoom) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragOriginRef.current = {
        type: 'zoom',
        id: selectedZoom.id,
        pointerId: e.pointerId,
        targetX: selectedZoom.targetX,
        targetY: selectedZoom.targetY,
        lastX: coords.x,
        lastY: coords.y,
      };
      useProjectStore.temporal.getState().pause();
      updateZoomSegment(selectedZoom.id, { targetX: coords.x, targetY: coords.y });
    } else if (selectedAnnotation) {
      const nextX = Math.max(
        0,
        Math.min(1 - selectedAnnotation.width, coords.x - selectedAnnotation.width / 2)
      );
      const nextY = Math.max(
        0,
        Math.min(1 - selectedAnnotation.height, coords.y - selectedAnnotation.height / 2)
      );
      dragOriginRef.current = {
        type: 'ann',
        id: selectedAnnotation.id,
        pointerId: e.pointerId,
        x: selectedAnnotation.x,
        y: selectedAnnotation.y,
        lastX: nextX,
        lastY: nextY,
      };
      useProjectStore.temporal.getState().pause();
      updateAnnotation(selectedAnnotation.id, { x: nextX, y: nextY });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const coords = pointerToVideoCoords(e.clientX, e.clientY);
    if (!coords) return;
    if (origin.type === 'zoom' && selectedZoom?.id === origin.id) {
      origin.lastX = coords.x;
      origin.lastY = coords.y;
      updateZoomSegment(selectedZoom.id, { targetX: coords.x, targetY: coords.y });
    } else if (origin.type === 'ann' && selectedAnnotation?.id === origin.id) {
      const nextX = Math.max(
        0,
        Math.min(1 - selectedAnnotation.width, coords.x - selectedAnnotation.width / 2)
      );
      const nextY = Math.max(
        0,
        Math.min(1 - selectedAnnotation.height, coords.y - selectedAnnotation.height / 2)
      );
      origin.lastX = nextX;
      origin.lastY = nextY;
      updateAnnotation(selectedAnnotation.id, { x: nextX, y: nextY });
    }
  };

  const handleCanvasPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    dragOriginRef.current = null;
    const history = useProjectStore.temporal.getState();
    if (origin.type === 'zoom') {
      try {
        updateZoomSegment(origin.id, { targetX: origin.targetX, targetY: origin.targetY });
      } finally {
        history.resume();
      }
      updateZoomSegment(origin.id, { targetX: origin.lastX, targetY: origin.lastY });
    } else {
      try {
        updateAnnotation(origin.id, { x: origin.x, y: origin.y });
      } finally {
        history.resume();
      }
      updateAnnotation(origin.id, { x: origin.lastX, y: origin.lastY });
    }
  };

  useEffect(() => {
    return () => {
      if (dragOriginRef.current) {
        dragOriginRef.current = null;
        useProjectStore.temporal.getState().resume();
      }
    };
  }, []);

  if (!project) return null;
  const totalDurationMs = getEditedDurationMs(project.clips);
  const projectFps = project.fps ?? 60;
  const jumpBoundary = (dir: -1 | 1) => {
    const boundaries = getEditBoundariesMs(project);
    const cur = useProjectStore.getState().currentTimeMs;
    if (dir < 0) {
      const prev = [...boundaries].reverse().find((b) => b < cur - 40);
      setCurrentTimeMs(prev ?? 0);
    } else {
      const next = boundaries.find((b) => b > cur + 40);
      setCurrentTimeMs(next ?? totalDurationMs);
    }
  };

  // Compute crosshair CSS position over the rendered canvas element
  let crosshairStyle: { left: string; top: string } | null = null;
  if (selectedZoom && canvasRef.current) {
    const dims = getCanvasDimensions(
      project.canvasStyle.aspectRatio,
      project.media.width,
      project.media.height,
      '720p',
      project.canvasStyle.customAspectRatio
    );
    const frameRect = computeScreenFrameRect(
      dims.width,
      dims.height,
      project.media.width,
      project.media.height,
      project
    );
    const px = frameRect.x + selectedZoom.targetX * frameRect.width;
    const py = frameRect.videoY + selectedZoom.targetY * frameRect.videoHeight;
    crosshairStyle = {
      left: `${(px / dims.width) * 100}%`,
      top: `${(py / dims.height) * 100}%`,
    };
  }

  return (
    <div className="preview-surface flex-1 flex flex-col min-h-0 bg-[var(--bg-canvas)] relative overflow-hidden">
      {/* Canvas Stage */}
      <StageViewport canvasRef={canvasRef} viewMode={portraitFocused ? 'fit' : canvasViewMode}>
        {() => (
          <>
            <canvas
              ref={canvasRef}
              data-media-ready={mediaReady ? 'true' : 'false'}
              aria-busy={seekPending}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onLostPointerCapture={handleCanvasPointerUp}
              onPointerLeave={selectedZoom ? undefined : handleCanvasPointerUp}
              className={`block w-full h-full rounded-[var(--radius-md)] ${
                selectedZoom && !isPlaying ? 'cursor-crosshair touch-none' : ''
              }`}
            />

            <CanvasOverlayController stageElement={canvasRef.current} isPlaying={isPlaying || seekPending} />

            {mediaReady && seekPending && (
              <div
                role="status"
                className="pointer-events-none absolute z-20 left-1/2 bottom-3 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--bg-canvas)]/90 px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                Seeking frame…
              </div>
            )}

            {/* Signature Framely Zoom Target Reticle */}
            {selectedZoom && crosshairStyle && !isPlaying && !seekPending && (
              <div
                data-testid="zoom-target-reticle"
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10"
                style={crosshairStyle}
              >
                <div className="relative w-9 h-9 rounded-full border border-[var(--brand-periwinkle)] ring-2 ring-[var(--brand-periwinkle)]/30 bg-[var(--action-primary)]/15 flex items-center justify-center shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
                  <Crosshair className="w-4 h-4 text-[var(--brand-porcelain)]" strokeWidth={1.75} />
                </div>
                <span className="hidden md:block [@media(max-height:740px)]:hidden absolute left-1/2 top-full mt-1 -translate-x-1/2 text-[11px] font-mono tabular-nums text-center px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)]/92 border border-[var(--border-subtle)] text-[var(--text-primary)] whitespace-nowrap shadow">
                  {selectedZoom.scale.toFixed(1)}× · {Math.round(selectedZoom.targetX * 100)}%,{Math.round(selectedZoom.targetY * 100)}%
                </span>
              </div>
            )}

            {mediaError ? (
              <div
                role="alert"
                data-testid="preview-error-overlay"
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--bg-canvas)]/90 rounded-[var(--radius-md)] p-6 text-center text-xs text-[var(--status-error-text)]"
              >
                <span>{mediaError}</span>
              </div>
            ) : (
              !mediaReady && (
                <div
                  data-testid="preview-loading-overlay"
                  className="absolute inset-0 flex items-center justify-center bg-[var(--bg-canvas)]/80 rounded-[var(--radius-md)] text-xs text-[var(--text-secondary)]"
                >
                  Loading local media...
                </div>
              )
            )}
          </>
        )}
      </StageViewport>

      {/* Integrated Studio Transport Bar */}
      <div className="min-h-11 shrink-0 w-full border-t border-[var(--divider-subtle)] bg-[var(--bg-chrome)] px-2 sm:px-3 flex items-center justify-between gap-1 sm:gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 shrink">
          <div className="font-mono whitespace-nowrap text-xs text-[var(--text-primary)] tabular-nums">
            <TransportCurrentTime fps={projectFps} />
            <span className={`${compactTransport ? 'hidden' : 'hidden min-[360px]:inline'} text-[var(--text-muted)] mx-1`}>/</span>
            <span data-testid="transport-total-time" className={`${compactTransport ? 'hidden' : 'hidden min-[360px]:inline'} text-[var(--text-secondary)]`}>
              {formatTimecode(totalDurationMs)}
            </span>
          </div>
          {isPlaying && shuttleSpeed !== 1 && (
            <span
              data-testid="shuttle-rate-badge"
              className="px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-selected)] border border-[var(--border-subtle)] text-[10px] font-mono tabular-nums text-[var(--text-accent)]"
            >
              {shuttleSpeed > 0 ? `${shuttleSpeed}×` : `${shuttleSpeed}× Rev`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <IconButton
            variant="ghost"
            size="sm"
            className={compactTransport ? 'hidden' : 'max-[420px]:hidden md:max-lg:hidden'}
            onClick={() => setCurrentTimeMs(0)}
            aria-label="Jump to start"
            title="Jump to start (Home)"
          >
            <SkipBack className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>

          <IconButton
            variant="ghost"
            size="sm"
            className={compactTransport ? 'hidden' : 'hidden sm:inline-flex'}
            onClick={() => jumpBoundary(-1)}
            aria-label="Previous edit boundary"
            title="Previous edit point ([)"
          >
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title="Play / Pause (Space or K)"
            className="w-10 h-10 sm:w-8 sm:h-8 shrink-0 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] active:bg-[var(--action-primary-pressed)] text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            {isPlaying ? <Pause className="w-4 h-4 sm:w-3.5 sm:h-3.5" strokeWidth={1.75} /> : <Play className="w-4 h-4 sm:w-3.5 sm:h-3.5 ml-0.5" strokeWidth={1.75} />}
          </button>

          <IconButton
            variant="ghost"
            size="sm"
            className={compactTransport ? 'hidden' : 'hidden sm:inline-flex'}
            onClick={() => jumpBoundary(1)}
            aria-label="Next edit boundary"
            title="Next edit point (])"
          >
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>

          <IconButton
            variant="ghost"
            size="sm"
            className={compactTransport ? 'hidden' : 'max-[420px]:hidden md:max-lg:hidden'}
            onClick={() => setCurrentTimeMs(totalDurationMs)}
            aria-label="Jump to end"
            title="Jump to end (End)"
          >
            <SkipForward className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="safe-area-guides-toggle"
            aria-pressed={showSafeAreaGuides}
            onClick={() => setShowSafeAreaGuides(!showSafeAreaGuides)}
            title="Toggle preview safe-area guides (never exported)"
            aria-label="Guides"
            className={`${compactTransport ? 'hidden' : 'inline-flex'} items-center justify-center gap-1 h-9 w-9 md:w-7 md:h-7 xl:w-auto xl:px-2 rounded-[var(--radius-xs)] border text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
              showSafeAreaGuides
                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Scan className="w-3.5 h-3.5 xl:w-3 xl:h-3" strokeWidth={1.75} />
            <span className="hidden xl:inline">Guides</span>
          </button>

          {!portraitFocused && <button
            type="button"
            data-testid="preview-quality-toggle"
            onClick={() =>
              setPreviewQuality(
                previewQuality === 'auto' ? '720p' : previewQuality === '720p' ? '480p' : 'auto'
              )
            }
            title="Live preview canvas resolution (does not affect exported video quality)"
            aria-label={`Live preview quality: ${previewQuality}. Click to cycle`}
            className="hidden md:inline-flex items-center gap-1 h-7 px-1.5 lg:px-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] text-xs font-mono tabular-nums text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
          >
            <span>
              {previewQuality === 'auto' ? 'Auto' : previewQuality === '720p' ? '720p' : '480p'}
            </span>
          </button>}

          {!portraitFocused && <button
            type="button"
            onClick={() => setCanvasViewMode((m) => (m === 'fit' ? 'actual' : 'fit'))}
            aria-pressed={canvasViewMode === 'actual'}
            aria-label={canvasViewMode === 'fit' ? 'Fit' : '100%'}
            title={canvasViewMode === 'fit' ? 'Switch to 100% actual canvas pixels' : 'Fit canvas to workspace'}
            className={`${compactTransport ? 'hidden' : 'inline-flex'} items-center justify-center gap-1 h-9 w-9 md:w-7 md:h-7 xl:w-auto xl:px-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] transition-colors`}
          >
            {canvasViewMode === 'fit' ? (
              <Maximize2 className="w-3.5 h-3.5 xl:w-3 xl:h-3" strokeWidth={1.75} />
            ) : (
              <Minimize2 className="w-3.5 h-3.5 xl:w-3 xl:h-3" strokeWidth={1.75} />
            )}
            <span className="hidden xl:inline">{canvasViewMode === 'fit' ? 'Fit' : '100%'}</span>
          </button>}

          {!portraitFocused && onCycleMobilePane && (
            <button
              type="button"
              data-testid="mobile-pane-toggle"
              onClick={onCycleMobilePane}
              aria-label={`Layout view: ${mobilePaneMode ?? 'split'}. Tap to switch between Split, Preview, and Timeline`}
              title="Switch layout: Split, Preview, or Timeline"
              className="md:hidden inline-flex items-center justify-center h-9 px-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {mobilePaneMode === 'preview' ? 'Split' : 'Expand'}
            </button>
          )}

          {onTogglePortraitFocus && (
            <ToolbarButton
              data-testid="portrait-focus-toggle"
              aria-label={portraitFocused ? 'Exit portrait focus' : 'Focus portrait canvas'}
              title={portraitFocused ? 'Return to the timeline at the original playhead (Escape)' : 'Enlarge portrait canvas'}
              className="!h-9 !px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              active={portraitFocused}
              onClick={onTogglePortraitFocus}
              icon={portraitFocused
                ? <Minimize2 className="size-3.5" strokeWidth={1.75} />
                : <Maximize2 className="size-3.5" strokeWidth={1.75} />}
            >
              {portraitFocused ? 'Done' : 'Focus'}
            </ToolbarButton>
          )}


        </div>
      </div>
    </div>
  );
}
