import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Square,
  ArrowLeft,
  Volume2,
  Loader2,
  Puzzle,
  ScrollText,
  MonitorSmartphone,
  Upload,
  RefreshCw,
  Download,
  AudioLines,
  Bookmark,
} from 'lucide-react';
import {
  getBrowserCapabilities,
  type CaptureMode,
} from '../../engine/capture/capabilities';
import {
  listInputDevices,
  StudioAudioRecorderSession,
  StudioRecorderSession,
  type MediaDeviceOption,
  type NegotiatedCaptureInfo,
  type RecordingQualityPreset,
} from '../../engine/capture/captureEngine';
import { importVideoFile } from '../../engine/capture/mediaImport';
import {
  desktopBridgeClient,
  type DesktopBridgeSnapshot,
} from '../../engine/capture/desktopBridgeClient';
import { acquireScreenWakeLock } from '../../engine/export/exportClock';
import { applySharedPresetToProject } from '../../engine/presets/presetUrlCodec';
import { listProjects, saveMediaBlob, saveProject } from '../../db/database';
import { useStagedPresetStore } from '../../store/useStagedPresetStore';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import type { Project } from '../../types/project';
import type { CursorEvent, KeyEvent, TelemetryTrack } from '../../types/telemetry';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { BrandLockup } from '../brand';
import { Button } from '../ui';

const TeleprompterWindow = lazy(() =>
  import('./TeleprompterWindow').then((m) => ({ default: m.TeleprompterWindow }))
);

const COUNTDOWN_STORAGE_KEY = 'framely_countdown_seconds';
type CountdownSeconds = 0 | 3 | 5;

function readSavedCountdown(): CountdownSeconds {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = Number(localStorage.getItem(COUNTDOWN_STORAGE_KEY));
      if (raw === 0 || raw === 3 || raw === 5) return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return 3;
}

function formatClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function describeDeviceError(kind: 'Camera' | 'Microphone', err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `${kind} permission denied — allow access in browser site settings and tap Retry.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${kind.toLowerCase()} detected — connect a device or disable it.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${kind} is in use by another app — close other apps and retry.`;
  }
  return err instanceof Error && err.message
    ? `${kind} unavailable: ${err.message}`
    : `${kind} unavailable.`;
}

export function RecordingStudio() {
  const view = useProjectStore((s) => s.view);
  const setView = useProjectStore((s) => s.setView);
  const setProject = useProjectStore((s) => s.setProject);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const [capabilities] = useState(() => getBrowserCapabilities());
  const [captureMode, setCaptureMode] = useState<CaptureMode>(() => {
    const caps = getBrowserCapabilities();
    return caps.recommendedMode ?? 'camera';
  });
  const [qualityPreset, setQualityPreset] = useState<RecordingQualityPreset>('1080p30');
  const [countdownSetting, setCountdownSetting] = useState<CountdownSeconds>(readSavedCountdown);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const [extensionConnected, setExtensionConnected] = useState(false);
  const [bridgeSnap, setBridgeSnap] = useState<DesktopBridgeSnapshot>(() =>
    desktopBridgeClient.getSnapshot()
  );
  const telemetryRef = useRef<TelemetryTrack>({
    source: 'extension',
    cursorEvents: [],
    keyEvents: [],
  });

  useEffect(() => {
    return desktopBridgeClient.subscribe(setBridgeSnap);
  }, []);

  const [cameras, setCameras] = useState<MediaDeviceOption[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceOption[]>([]);
  const [captureWebcam, setCaptureWebcam] = useState(false);
  const [cameraPreviewEnabled, setCameraPreviewEnabled] = useState(false);
  const [webcamDeviceId, setWebcamDeviceId] = useState('');
  const [captureMic, setCaptureMic] = useState(false);
  const [micTestEnabled, setMicTestEnabled] = useState(false);
  const [micDeviceId, setMicDeviceId] = useState('');
  const [captureSystemAudio, setCaptureSystemAudio] = useState(true);
  const [echoCancellation, setEchoCancellation] = useState(true);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [previewRetryNonce, setPreviewRetryNonce] = useState(0);
  const [micRetryNonce, setMicRetryNonce] = useState(0);

  const [negotiatedPreview, setNegotiatedPreview] = useState<NegotiatedCaptureInfo>({});
  const [activeNegotiated, setActiveNegotiated] = useState<NegotiatedCaptureInfo>({});
  const [micLevel, setMicLevel] = useState(0);
  const [micPeakHold, setMicPeakHold] = useState(0);
  const [micClipping, setMicClipping] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [micErrorMsg, setMicErrorMsg] = useState<string | null>(null);
  const [camErrorMsg, setCamErrorMsg] = useState<string | null>(null);

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isImportingFallback, setIsImportingFallback] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [showTeleprompter, setShowTeleprompter] = useState(false);
  const [cameraPreviewReady, setCameraPreviewReady] = useState(false);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [micLoopbackState, setMicLoopbackState] = useState<'idle' | 'recording' | 'playing'>('idle');
  const [activeAudioModeRecording, setActiveAudioModeRecording] = useState(false);
  const [recordedAudioNote, setRecordedAudioNote] = useState<{
    blob: Blob;
    url: string;
    mimeType: string;
    durationMs: number;
  } | null>(null);
  const [recentProjects, setRecentProjects] = useState<Project[]>([]);
  const [targetAttachProjectId, setTargetAttachProjectId] = useState('');

  const previewCamRef = useRef<HTMLVideoElement>(null);
  const previewScreenRef = useRef<HTMLVideoElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<StudioRecorderSession | null>(null);
  const audioSessionRef = useRef<StudioAudioRecorderSession | null>(null);
  const captureAbortRef = useRef(false);
  const isMountedRef = useRef(true);
  const releaseCamPreviewRef = useRef<(() => void) | null>(null);
  const releaseMicTestRef = useRef<(() => void) | null>(null);
  const camGenRef = useRef(0);
  const micGenRef = useRef(0);
  const micLoopbackCleanupRef = useRef<(() => void) | null>(null);
  const recordedAudioUrlRef = useRef<string | null>(null);
  recordedAudioUrlRef.current = recordedAudioNote?.url ?? null;
  const activeAudioModeRecordingRef = useRef(false);
  activeAudioModeRecordingRef.current = activeAudioModeRecording;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      captureAbortRef.current = true;
      const activeSession = sessionRef.current;
      if (activeSession) {
        sessionRef.current = null;
        void activeSession.preserveForRecovery();
      }
      desktopBridgeClient.cancelCapture();
      if (audioSessionRef.current) {
        const audioSession = audioSessionRef.current;
        audioSessionRef.current = null;
        if (activeAudioModeRecordingRef.current) {
          void audioSession.preserveForRecovery();
        } else {
          audioSession.discard();
        }
      }
      releaseCamPreviewRef.current?.();
      releaseMicTestRef.current?.();
      micLoopbackCleanupRef.current?.();
      if (recordedAudioUrlRef.current) {
        URL.revokeObjectURL(recordedAudioUrlRef.current);
      }
    };
  }, []);

  // Refresh recent projects for optional "Attach voiceover to project" flow in Audio Note mode
  useEffect(() => {
    if (view !== 'recording-setup' || captureMode !== 'audio') return;
    void listProjects()
      .then((list) => {
        if (!isMountedRef.current) return;
        setRecentProjects(list);
        if (list.length > 0 && !targetAttachProjectId) {
          setTargetAttachProjectId(list[0].id);
        }
      })
      .catch(() => {});
  }, [view, captureMode, targetAttachProjectId]);

  // Bridge with Companion Chrome Extension (Manifest V3) only when screen mode is relevant
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!event.data || event.data.source !== 'ssw-extension') return;
      if (event.data.type === 'SSW_PONG_EXTENSION') {
        setExtensionConnected(true);
      } else if (event.data.type === 'SSW_TELEMETRY_LIVE_BATCH') {
        const cursorBatch = (event.data.cursorEvents ?? []) as CursorEvent[];
        const keyBatch = (event.data.keyEvents ?? []) as KeyEvent[];
        telemetryRef.current.cursorEvents.push(...cursorBatch);
        telemetryRef.current.keyEvents.push(...keyBatch);
      } else if (event.data.type === 'SSW_TELEMETRY_FINAL' && event.data.telemetry) {
        const finalTel = event.data.telemetry as TelemetryTrack;
        if (finalTel.cursorEvents?.length) {
          telemetryRef.current = finalTel;
        }
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ source: 'ssw-studio', type: 'SSW_PING_EXTENSION' }, '*');
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Keep screen awake, detect backgrounding interruption, and protect against accidental tab close
  useEffect(() => {
    if (view !== 'recording') return;
    let disposed = false;
    let releaseFn: (() => Promise<void>) | null = null;
    void acquireScreenWakeLock().then((wl) => {
      if (disposed) {
        void wl.release();
      } else {
        releaseFn = wl.release;
      }
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setDeviceWarning(
          'Browser tab was backgrounded during recording. Mobile browsers may pause or interrupt media streams when backgrounded or locked.'
        );
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (releaseFn) void releaseFn();
    };
  }, [view]);

  const needCameraPreview =
    view === 'recording-setup' &&
    cameraPreviewEnabled &&
    capabilities.canRecordCamera &&
    (captureMode === 'camera' || (captureMode === 'screen' && captureWebcam));
  const needMicPreview =
    view === 'recording-setup' &&
    micTestEnabled &&
    capabilities.canRecordMicrophone &&
    (captureMode === 'audio' || captureMic);

  // Passive device enumeration without requesting camera/microphone permission
  useEffect(() => {
    if (view !== 'recording-setup') return;
    let active = true;

    const refreshDevices = async () => {
      try {
        const updated = await listInputDevices();
        if (!active) return;
        setCameras(updated.cameras.filter((c) => Boolean(c.deviceId)));
        setMicrophones(updated.microphones.filter((m) => Boolean(m.deviceId)));
        if (webcamDeviceId && !updated.cameras.some((c) => c.deviceId === webcamDeviceId)) {
          setWebcamDeviceId('');
          setDeviceWarning('Selected camera disconnected; switched to default device.');
        }
        if (micDeviceId && !updated.microphones.some((m) => m.deviceId === micDeviceId)) {
          setMicDeviceId('');
          setDeviceWarning('Selected microphone disconnected; switched to default device.');
        }
      } catch {
        // Ignore device enumeration errors
      }
    };

    void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [view, webcamDeviceId, micDeviceId]);

  // Explicit opt-in Camera Preview lifecycle (zero getUserMedia until explicitly enabled)
  useEffect(() => {
    if (!needCameraPreview) {
      camGenRef.current += 1;
      if (previewCamRef.current) previewCamRef.current.srcObject = null;
      setCameraPreviewReady(false);
      setNegotiatedPreview({});
      return;
    }

    const gen = ++camGenRef.current;
    let previewCamStream: MediaStream | null = null;
    let cancelled = false;

    const cleanupCam = () => {
      cancelled = true;
      camGenRef.current += 1;
      if (previewCamRef.current) previewCamRef.current.srcObject = null;
      previewCamStream?.getTracks().forEach((t) => t.stop());
      previewCamStream = null;
      setCameraPreviewReady(false);
    };
    releaseCamPreviewRef.current = cleanupCam;

    const startCamPreview = async () => {
      setCamErrorMsg(null);
      setNegotiatedPreview({});
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: webcamDeviceId
            ? { deviceId: { exact: webcamDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled || camGenRef.current !== gen || !isMountedRef.current) {
          camStream.getTracks().forEach((t) => t.stop());
          return;
        }
        previewCamStream = camStream;
        const track = camStream.getVideoTracks()[0];
        if (track && typeof track.getSettings === 'function') {
          const s = track.getSettings();
          setNegotiatedPreview({
            width: s.width,
            height: s.height,
            frameRate: s.frameRate ? Math.round(s.frameRate) : undefined,
            facingMode: (s as MediaTrackSettings & { facingMode?: string }).facingMode,
          });
        }
        track?.addEventListener('ended', () => {
          if (!cancelled && camGenRef.current === gen) {
            setCamErrorMsg('Camera disconnected.');
            setCameraPreviewReady(false);
            setCameraPreviewEnabled(false);
          }
        });
        if (previewCamRef.current) {
          previewCamRef.current.srcObject = camStream;
        }
        const refreshed = await listInputDevices().catch(() => null);
        if (refreshed && !cancelled && camGenRef.current === gen) {
          setCameras(refreshed.cameras.filter((c) => Boolean(c.deviceId)));
        }
      } catch (err) {
        if (!cancelled && camGenRef.current === gen) {
          setCamErrorMsg(describeDeviceError('Camera', err));
          setCameraPreviewReady(false);
          setCameraPreviewEnabled(false);
        }
      }
    };

    void startCamPreview();

    return () => {
      if (releaseCamPreviewRef.current === cleanupCam) {
        releaseCamPreviewRef.current = null;
      }
      cleanupCam();
    };
  }, [needCameraPreview, webcamDeviceId, facingMode, qualityPreset, previewRetryNonce]);

  // Explicit opt-in Microphone Test lifecycle (zero getUserMedia until Test Microphone is clicked)
  useEffect(() => {
    if (!needMicPreview) {
      micGenRef.current += 1;
      micLoopbackCleanupRef.current?.();
      setMicReady(false);
      setMicLevel(0);
      setMicPeakHold(0);
      setMicClipping(false);
      return;
    }

    const gen = ++micGenRef.current;
    let previewMicStream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let cancelled = false;

    const cleanupMic = () => {
      cancelled = true;
      micGenRef.current += 1;
      micLoopbackCleanupRef.current?.();
      cancelAnimationFrame(rafId);
      previewMicStream?.getTracks().forEach((t) => t.stop());
      previewMicStream = null;
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      setMicReady(false);
      setMicLevel(0);
      setMicPeakHold(0);
      setMicClipping(false);
    };
    releaseMicTestRef.current = cleanupMic;

    const startMicTest = async () => {
      setMicErrorMsg(null);
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: micDeviceId ? { exact: micDeviceId } : undefined,
            echoCancellation,
            noiseSuppression,
          },
          video: false,
        });
        if (cancelled || micGenRef.current !== gen || !isMountedRef.current) {
          micStream.getTracks().forEach((t) => t.stop());
          return;
        }
        previewMicStream = micStream;
        setMicReady(true);
        micStream.getAudioTracks()[0]?.addEventListener('ended', () => {
          if (!cancelled && micGenRef.current === gen) {
            setMicErrorMsg('Microphone disconnected.');
            setMicReady(false);
            setMicTestEnabled(false);
          }
        });
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(micStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        let peakHold = 0;
        let lastPeakAt = performance.now();
        let lastClipAt = 0;
        let lastUiEmit = 0;

        const tickMeter = () => {
          if (cancelled || micGenRef.current !== gen) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          let maxAbs = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
            const a = Math.abs(v);
            if (a > maxAbs) maxAbs = a;
          }
          const now = performance.now();
          const rms = Math.sqrt(sum / data.length);
          const level = Math.min(1, rms * 4.5);
          if (level >= peakHold || now - lastPeakAt > 900) {
            peakHold = level;
            lastPeakAt = now;
          } else {
            peakHold = Math.max(level, peakHold * 0.96);
          }
          if (maxAbs >= 0.891) {
            lastClipAt = now;
          }
          if (now - lastUiEmit >= 70) {
            lastUiEmit = now;
            setMicLevel(level);
            setMicPeakHold(peakHold);
            setMicClipping(now - lastClipAt < 1200 && lastClipAt > 0);
          }
          rafId = requestAnimationFrame(tickMeter);
        };
        tickMeter();

        const refreshed = await listInputDevices().catch(() => null);
        if (refreshed && !cancelled && micGenRef.current === gen) {
          setMicrophones(refreshed.microphones.filter((m) => Boolean(m.deviceId)));
        }
      } catch (err) {
        if (!cancelled && micGenRef.current === gen) {
          setMicReady(false);
          setMicTestEnabled(false);
          setMicErrorMsg(describeDeviceError('Microphone', err));
        }
      }
    };

    void startMicTest();

    return () => {
      if (releaseMicTestRef.current === cleanupMic) {
        releaseMicTestRef.current = null;
      }
      cleanupMic();
    };
  }, [needMicPreview, micDeviceId, echoCancellation, noiseSuppression, micRetryNonce]);

  // Press M during active screen/camera recording to drop a timestamped bookmark
  useEffect(() => {
    if (view !== 'recording' || activeAudioModeRecording) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'm' && e.key !== 'M') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const session = sessionRef.current;
      if (!session) return;
      e.preventDefault();
      const marker = session.addBookmark();
      setBookmarkCount(session.getBookmarkCount());
      addToast(`Bookmarked ${(marker.timeMs / 1000).toFixed(1)}s`, 'info');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, activeAudioModeRecording, addToast]);

  // Update elapsed timer during active recording (only re-render when the displayed second changes)
  useEffect(() => {
    if (view !== 'recording') return;
    const interval = setInterval(() => {
      const rawMs =
        activeAudioModeRecording && audioSessionRef.current
          ? audioSessionRef.current.getElapsedMs()
          : sessionRef.current
          ? sessionRef.current.getElapsedMs()
          : null;
      if (rawMs === null) return;
      const quantizedMs = Math.floor(rawMs / 1000) * 1000;
      setElapsedMs((prev) => (prev === quantizedMs ? prev : quantizedMs));
    }, 200);
    return () => clearInterval(interval);
  }, [view, activeAudioModeRecording]);

  // Attach live streams to HUD preview video elements when recording starts
  useEffect(() => {
    if (view !== 'recording' || activeAudioModeRecording || !sessionRef.current) return;
    if (previewScreenRef.current) {
      previewScreenRef.current.srcObject = sessionRef.current.getScreenStream();
    }
    if (previewCamRef.current && sessionRef.current.getWebcamStream()) {
      previewCamRef.current.srcObject = sessionRef.current.getWebcamStream();
    }
  }, [view, activeAudioModeRecording]);

  const handleSelectCountdown = (sec: CountdownSeconds) => {
    setCountdownSetting(sec);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(COUNTDOWN_STORAGE_KEY, String(sec));
      }
    } catch {
      // Ignore storage error
    }
  };

  const handleCancelCountdown = async () => {
    captureAbortRef.current = true;
    setCountdown(null);
    setIsPreparing(false);
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      await session.discardAndCleanup();
    }
    if (audioSessionRef.current) {
      audioSessionRef.current.discard();
      audioSessionRef.current = null;
    }
    desktopBridgeClient.cancelCapture();
    setPreviewRetryNonce((n) => n + 1);
    addToast('Recording cancelled cleanly; camera & mic released.', 'info');
  };

  const runCountdown = async (checkCancelled: () => boolean): Promise<boolean> => {
    if (countdownSetting <= 0) return true;
    for (let c = countdownSetting; c >= 1; c--) {
      if (checkCancelled()) {
        setCountdown(null);
        return false;
      }
      setCountdown(c);
      await new Promise((r) => setTimeout(r, 950));
    }
    if (checkCancelled()) {
      setCountdown(null);
      return false;
    }
    setCountdown(null);
    return true;
  };

  const handleBeginCapture = async () => {
    if (isPreparing || countdown !== null || isFinalizing) return;

    releaseCamPreviewRef.current?.();
    releaseCamPreviewRef.current = null;
    releaseMicTestRef.current?.();
    releaseMicTestRef.current = null;
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);

    captureAbortRef.current = false;
    setIsPreparing(true);
    setDeviceWarning(null);

    if (captureMode === 'audio') {
      const audioSession = new StudioAudioRecorderSession();
      audioSessionRef.current = audioSession;
      try {
        await audioSession.prepare(
          {
            micDeviceId: micDeviceId || undefined,
            echoCancellation,
            noiseSuppression,
          },
          () => {
            addToast('Microphone input was disconnected; saving captured audio.', 'error');
            void handleStopRecording();
          },
          (err) => {
            addToast(err.message, 'error');
            setDeviceWarning(err.message);
          }
        );
      } catch (err) {
        audioSession.discard();
        audioSessionRef.current = null;
        setIsPreparing(false);
        const isCancel =
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'AbortError');
        setMicErrorMsg(
          isCancel
            ? 'Microphone permission denied — allow mic access to record voiceover.'
            : err instanceof Error
            ? err.message
            : 'Unable to access microphone.'
        );
        return;
      }

      setIsPreparing(false);
      const proceed = await runCountdown(
        () => captureAbortRef.current || !isMountedRef.current || audioSessionRef.current !== audioSession
      );
      if (!proceed) {
        audioSession.discard();
        if (audioSessionRef.current === audioSession) audioSessionRef.current = null;
        return;
      }

      try {
        audioSession.start();
      } catch (err) {
        audioSession.discard();
        audioSessionRef.current = null;
        setDeviceWarning(err instanceof Error ? err.message : 'Unable to start audio recording.');
        return;
      }

      if (recordedAudioNote?.url) URL.revokeObjectURL(recordedAudioNote.url);
      setRecordedAudioNote(null);
      setActiveAudioModeRecording(true);
      setIsPaused(false);
      setElapsedMs(0);
      setView('recording');
      return;
    }

    const session = new StudioRecorderSession();
    sessionRef.current = session;
    let recordingStarted = false;

    try {
      const { webcamError, micError } = await session.prepareStreams(
        {
          mode: captureMode,
          captureWebcam: captureMode === 'camera' ? true : captureWebcam,
          webcamDeviceId: webcamDeviceId || undefined,
          facingMode,
          qualityPreset,
          captureMic,
          micDeviceId: micDeviceId || undefined,
          captureSystemAudio: captureMode === 'screen' ? captureSystemAudio : false,
          echoCancellation,
          noiseSuppression,
        },
        {
          onExternalStop: () => {
            if (!recordingStarted) {
              void handleCancelCountdown();
              addToast(
                captureMode === 'camera'
                  ? 'Camera stream ended before recording started.'
                  : 'Screen share ended before recording started.',
                'info'
              );
              return;
            }
            void handleStopRecording();
          },
          onTrackLost: (kind) => {
            addToast(
              kind === 'webcam'
                ? 'Webcam disconnected — continuing recording.'
                : 'Microphone disconnected — continuing recording.',
              'error'
            );
          },
          onChunkError: (err) => {
            addToast(
              `Local recording storage issue (${err.message}). Stop now to save captured data before quota fills.`,
              'error'
            );
          },
        }
      );

      if (webcamError && captureMode === 'screen') {
        addToast(`Camera unavailable (${webcamError}) — continuing screen capture.`, 'info');
      }
      if (micError) {
        addToast(`Microphone unavailable (${micError}) — continuing without mic.`, 'info');
      }
    } catch (err) {
      await session.discardAndCleanup();
      sessionRef.current = null;
      setIsPreparing(false);
      const isCancel =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'AbortError');
      const fallbackMsg =
        captureMode === 'camera'
          ? 'Camera permission denied or unavailable.'
          : 'Screen capture permission was denied or cancelled.';
      addToast(
        isCancel ? fallbackMsg : err instanceof Error ? err.message : fallbackMsg,
        isCancel ? 'info' : 'error'
      );
      if (captureMode === 'camera') {
        setCamErrorMsg(
          err instanceof Error ? err.message : 'Camera permission denied or unavailable.'
        );
      }
      setPreviewRetryNonce((n) => n + 1);
      return;
    }

    setIsPreparing(false);
    setActiveNegotiated(session.getNegotiatedCaptureInfo());

    const proceed = await runCountdown(
      () => captureAbortRef.current || !isMountedRef.current || sessionRef.current !== session
    );
    if (!proceed) {
      await session.discardAndCleanup();
      if (sessionRef.current === session) sessionRef.current = null;
      return;
    }

    try {
      const { webcamError } = session.startRecording();
      if (webcamError && captureMode === 'screen') {
        addToast(`Camera recording unavailable (${webcamError}) — continuing screen capture.`, 'info');
      }
    } catch (error) {
      setIsPreparing(true);
      try {
        await session.discardAndCleanup();
      } catch {
        addToast('Could not clear temporary recording data.', 'error');
      } finally {
        if (sessionRef.current === session) sessionRef.current = null;
        setIsPreparing(false);
        const detail = error instanceof Error ? ` ${error.message}` : '';
        setDeviceWarning(`Recording could not start.${detail}`);
        setPreviewRetryNonce((n) => n + 1);
      }
      return;
    }

    recordingStarted = true;
    setActiveAudioModeRecording(false);
    if (captureMode === 'screen') {
      telemetryRef.current = { source: 'extension', cursorEvents: [], keyEvents: [] };
      window.postMessage({ source: 'ssw-studio', type: 'SSW_START_TELEMETRY' }, '*');
      desktopBridgeClient.startCapture();
    }
    setIsPaused(false);
    setElapsedMs(0);
    setBookmarkCount(0);
    setView('recording');
  };

  const handleStopRecording = async () => {
    if (isFinalizing) return;

    if (activeAudioModeRecording && audioSessionRef.current) {
      const audioSession = audioSessionRef.current;
      setIsFinalizing(true);
      try {
        const res = await audioSession.stop();
        audioSessionRef.current = null;
        const url = URL.createObjectURL(res.blob);
        setRecordedAudioNote({ ...res, url });
        setActiveAudioModeRecording(false);
        setView('recording-setup');
        addToast('Voiceover audio recorded locally.', 'success');
      } catch (err) {
        if (audioSession.getSessionId()) {
          await audioSession.preserveForRecovery().catch(() => {});
        } else {
          audioSession.discard();
        }
        audioSessionRef.current = null;
        setActiveAudioModeRecording(false);
        setView('recording-setup');
        addToast(err instanceof Error ? err.message : 'Audio capture failed. Recorded audio preserved for recovery.', 'error');
      } finally {
        setIsFinalizing(false);
      }
      return;
    }

    const session = sessionRef.current;
    if (!session) return;
    setIsFinalizing(true);

    let finalTelemetry: TelemetryTrack | undefined;
    if (session.getMode() === 'screen') {
      window.postMessage({ source: 'ssw-studio', type: 'SSW_STOP_TELEMETRY' }, '*');
      const [bridgeTelemetry] = await Promise.all([
        desktopBridgeClient.stopCapture(),
        new Promise((r) => setTimeout(r, 150)),
      ]);
      finalTelemetry =
        bridgeTelemetry && (bridgeTelemetry.cursorEvents.length > 0 || bridgeTelemetry.keyEvents.length > 0)
          ? bridgeTelemetry
          : telemetryRef.current;
    }

    try {
      let project = await Promise.race([
        session.stopAndBuildProject(undefined, finalTelemetry),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Finalizing recording timed out; chunks preserved for recovery.')), 20_000)
        ),
      ]);
      const staged = useStagedPresetStore.getState().stagedSharedPreset;
      if (staged) {
        project = applySharedPresetToProject(project, staged);
        await saveProject(project);
        useStagedPresetStore.getState().setStagedSharedPreset(null);
      }
      sessionRef.current = null;
      setProject(project);
      setView('editor');
      addToast('Recording saved locally to your studio.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to finalize recording.', 'error');
      await session.preserveForRecovery().catch(() => {});
      desktopBridgeClient.cancelCapture();
      sessionRef.current = null;
      setView('landing');
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleRestartRecording = async () => {
    if (activeAudioModeRecording && audioSessionRef.current) {
      audioSessionRef.current.discard();
      audioSessionRef.current = null;
      setActiveAudioModeRecording(false);
      setView('recording-setup');
      addToast('Voiceover discarded. Ready to record again.', 'info');
      return;
    }
    const session = sessionRef.current;
    if (session) {
      desktopBridgeClient.cancelCapture();
      await session.discardAndCleanup();
      sessionRef.current = null;
    }
    setView('recording-setup');
    addToast('Recording discarded. Ready to start fresh.', 'info');
  };

  const handleTogglePause = () => {
    if (activeAudioModeRecording && audioSessionRef.current) {
      if (isPaused) {
        audioSessionRef.current.resume();
        setIsPaused(false);
      } else {
        audioSessionRef.current.pause();
        setIsPaused(true);
      }
      return;
    }
    const session = sessionRef.current;
    if (!session || !session.canPauseResume()) return;
    if (isPaused) {
      session.resume();
      setIsPaused(false);
    } else {
      session.pause();
      setIsPaused(true);
    }
  };

  const handleAttachVoiceoverToProject = async () => {
    if (!recordedAudioNote || !targetAttachProjectId) return;
    const target = recentProjects.find((p) => p.id === targetAttachProjectId);
    if (!target) return;
    const blobId = `media_vo_standalone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(blobId, recordedAudioNote.blob, recordedAudioNote.mimeType);
    const updated: Project = {
      ...target,
      updatedAt: Date.now(),
      voiceoverClips: [
        ...(target.voiceoverClips ?? []),
        {
          id: `vo_${Date.now()}`,
          blobId,
          startTimeMs: 0,
          durationMs: recordedAudioNote.durationMs,
          volume: 1.0,
        },
      ],
    };
    await saveProject(updated);
    URL.revokeObjectURL(recordedAudioNote.url);
    setRecordedAudioNote(null);
    setProject(updated);
    setView('editor');
    addToast(`Added voiceover to "${updated.title}".`, 'success');
  };

  const handleImportFallbackFile = async (file: File) => {
    setIsImportingFallback(true);
    try {
      const imported = await importVideoFile(file);
      setProject(imported);
      setView('editor');
      addToast(`Imported "${imported.title}" into Studio.`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Video import failed.', 'error');
    } finally {
      setIsImportingFallback(false);
    }
  };

  if (countdown !== null) {
    return (
      <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)]/95 flex flex-col items-center justify-center gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div
          role="status"
          aria-live="polite"
          data-testid="recording-countdown-value"
          className="w-28 h-28 rounded-full bg-[var(--bg-selected)] border border-[var(--border-focus)] flex items-center justify-center text-5xl font-semibold tabular-nums text-[var(--text-primary)]"
        >
          {countdown}
        </div>
        <p className="text-sm text-[var(--text-secondary)] text-center">
          Streams ready — recording starts momentarily...
        </p>
        <button
          type="button"
          data-testid="cancel-countdown-btn"
          onClick={() => void handleCancelCountdown()}
          className="min-h-11 px-5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (view === 'recording') {
    const canPause = activeAudioModeRecording || Boolean(sessionRef.current?.canPauseResume());
    const mirrorActiveCam = captureMode === 'camera' && facingMode === 'user';

    return (
      <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-3 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] gap-4">
        <div className="w-full max-w-3xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] min-w-0 truncate">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isPaused
                    ? 'bg-[var(--status-warning)]'
                    : 'bg-[var(--status-recording)] motion-safe:animate-pulse'
                }`}
              />
              {isPaused
                ? 'Recording paused'
                : activeAudioModeRecording
                ? 'Recording microphone voiceover'
                : captureMode === 'camera'
                ? 'Recording camera'
                : captureWebcam
                ? 'Recording screen + camera track'
                : 'Recording screen'}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {!activeAudioModeRecording && activeNegotiated.width && activeNegotiated.height && (
                <span className="hidden sm:inline font-mono text-[11px] text-[var(--text-muted)]">
                  {activeNegotiated.width}×{activeNegotiated.height}
                  {activeNegotiated.frameRate ? ` · ${activeNegotiated.frameRate}fps` : ''}
                </span>
              )}
              <span data-testid="recording-elapsed-clock" className="font-mono tabular-nums text-[var(--text-primary)]">
                {formatClock(elapsedMs)}
              </span>
            </div>
          </div>

          {activeAudioModeRecording ? (
            <div className="py-12 px-6 flex flex-col items-center justify-center gap-3 bg-[var(--bg-stage)]">
              <div className="w-16 h-16 rounded-full bg-[var(--bg-selected)] border border-[var(--border-focus)]/50 flex items-center justify-center">
                <Mic className="w-7 h-7 text-[var(--text-accent)]" />
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {isPaused ? 'Voiceover paused' : 'Capturing clear audio locally'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                No dummy video file is generated — saves directly as pure audio.
              </p>
            </div>
          ) : (
            <div className="relative aspect-video bg-black flex items-center justify-center">
              <video
                ref={previewScreenRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-contain ${mirrorActiveCam ? '-scale-x-100' : ''}`}
              />
              {captureMode === 'screen' && captureWebcam && (
                <video
                  ref={previewCamRef}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute bottom-4 right-4 w-24 h-24 sm:w-32 sm:h-32 rounded-full object-cover border border-white/40 ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              )}
            </div>
          )}
        </div>

        {deviceWarning && (
          <div
            role="status"
            className="w-full max-w-3xl rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/40 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-[var(--status-warning-text)]"
          >
            <span>{deviceWarning}</span>
            <button
              type="button"
              onClick={() => setDeviceWarning(null)}
              className="underline text-xs shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Recording Controls */}
        <div
          data-testid="recording-control-bar"
          className="relative z-30 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
        >
          <div className="flex items-center gap-2 px-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isPaused
                  ? 'bg-[var(--status-warning)]'
                  : 'bg-[var(--status-recording)] motion-safe:animate-pulse'
              }`}
            />
            <span className="font-mono text-sm font-medium tabular-nums text-[var(--text-primary)] min-w-[48px]">
              {formatClock(elapsedMs)}
            </span>
          </div>

          <div className="h-5 w-px bg-[var(--divider-subtle)]" />

          <button
            type="button"
            data-testid="recording-pause-btn"
            onClick={handleTogglePause}
            disabled={!canPause}
            title={canPause ? (isPaused ? 'Resume recording' : 'Pause recording') : 'Pause/Resume unavailable on this browser'}
            className="inline-flex items-center gap-1.5 min-h-10 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRestartRecording()}
            className="inline-flex items-center gap-1.5 min-h-10 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTeleprompter((v) => !v)}
            aria-pressed={showTeleprompter}
            className={`inline-flex items-center gap-1.5 min-h-10 sm:min-h-8 px-3 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer ${
              showTeleprompter
                ? 'bg-[var(--action-primary)]/20 text-[var(--text-primary)] border border-[var(--action-primary)]/45'
                : 'hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span>Script</span>
          </button>

          {!activeAudioModeRecording && (
            <button
              type="button"
              data-testid="recording-bookmark-btn"
              onClick={() => {
                const session = sessionRef.current;
                if (!session) return;
                const marker = session.addBookmark();
                setBookmarkCount(session.getBookmarkCount());
                addToast(`Bookmarked ${(marker.timeMs / 1000).toFixed(1)}s`, 'info');
              }}
              title="Drop chapter bookmark at current time (M)"
              className="inline-flex items-center gap-1.5 min-h-10 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5 text-[var(--text-accent)]" />
              <span>{bookmarkCount > 0 ? `Bookmark (${bookmarkCount})` : 'Bookmark (M)'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="recording-stop-btn"
            onClick={() => void handleStopRecording()}
            disabled={isFinalizing}
            className="inline-flex items-center gap-1.5 min-h-10 sm:min-h-8 px-4 rounded-[var(--radius-xs)] bg-[var(--status-recording)] hover:bg-[#BE123C] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            {isFinalizing ? (
              <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
            <span>
              {isFinalizing
                ? 'Saving...'
                : activeAudioModeRecording
                ? 'Stop Audio'
                : 'Stop & Edit'}
            </span>
          </button>
        </div>

        {showTeleprompter && (
          <Suspense fallback={null}>
            <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
          </Suspense>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {isFinalizing
            ? 'Finalizing and saving local recording.'
            : isPaused
            ? 'Recording paused.'
            : 'Recording active.'}
        </div>
      </div>
    );
  }

  const handleRunMicLoopbackTest = async () => {
    if (micLoopbackState !== 'idle') {
      micLoopbackCleanupRef.current?.();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      addToast('Browser microphone test is unavailable here.', 'info');
      return;
    }

    let testStream: MediaStream | null = null;
    let testRecorder: MediaRecorder | null = null;
    let testAudio: HTMLAudioElement | null = null;
    let testUrl: string | null = null;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      if (stopTimer) clearTimeout(stopTimer);
      try {
        if (testRecorder && testRecorder.state !== 'inactive') {
          testRecorder.stop();
        }
      } catch {
        // Ignore already stopped recorder
      }
      testStream?.getTracks().forEach((t) => t.stop());
      testStream = null;
      if (testAudio) {
        testAudio.pause();
        testAudio.src = '';
        testAudio = null;
      }
      if (testUrl) {
        URL.revokeObjectURL(testUrl);
        testUrl = null;
      }
      if (micLoopbackCleanupRef.current === cleanup) {
        micLoopbackCleanupRef.current = null;
      }
      if (isMountedRef.current) {
        setMicLoopbackState('idle');
      }
    };

    micLoopbackCleanupRef.current = cleanup;
    setMicLoopbackState('recording');

    try {
      testStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: micDeviceId ? { exact: micDeviceId } : undefined,
          echoCancellation,
          noiseSuppression,
        },
        video: false,
      });
      if (disposed) {
        testStream.getTracks().forEach((t) => t.stop());
        return;
      }
      const chunks: BlobPart[] = [];
      testRecorder = new MediaRecorder(testStream);
      testRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      testRecorder.onstop = () => {
        testStream?.getTracks().forEach((t) => t.stop());
        testStream = null;
        if (disposed) return;
        const blob = new Blob(chunks, { type: testRecorder?.mimeType || 'audio/webm' });
        if (blob.size === 0) {
          cleanup();
          return;
        }
        testUrl = URL.createObjectURL(blob);
        testAudio = new Audio(testUrl);
        setMicLoopbackState('playing');
        testAudio.onended = cleanup;
        testAudio.onerror = cleanup;
        void testAudio.play().catch(cleanup);
      };
      testRecorder.start();
      stopTimer = setTimeout(() => {
        if (testRecorder && testRecorder.state === 'recording') {
          testRecorder.stop();
        }
      }, 2500);
    } catch (err) {
      cleanup();
      addToast(describeDeviceError('Microphone', err), 'error');
    }
  };

  const startBtnLabel =
    captureMode === 'screen'
      ? isPreparing
        ? 'Preparing...'
        : 'Select Screen & Record'
      : captureMode === 'camera'
      ? isPreparing
        ? 'Starting Camera...'
        : 'Record Camera'
      : isPreparing
      ? 'Preparing Mic...'
      : 'Record Microphone';

  const canStartSelectedMode =
    (captureMode === 'screen' && capabilities.canRecordScreen) ||
    (captureMode === 'camera' && capabilities.canRecordCamera && !camErrorMsg) ||
    (captureMode === 'audio' && capabilities.canRecordMicrophone && !micErrorMsg);

  const handleSwitchMode = (next: CaptureMode) => {
    setCaptureMode(next);
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);
    setCamErrorMsg(null);
    setMicErrorMsg(null);
  };

  const handleBackToLanding = () => {
    captureAbortRef.current = true;
    releaseCamPreviewRef.current?.();
    releaseMicTestRef.current?.();
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);
    setView('landing');
  };

  const micStatusText =
    captureMode !== 'audio' && !captureMic
      ? 'Microphone off'
      : micErrorMsg
      ? 'Permission or input error'
      : !micTestEnabled
      ? 'Inactive — test optional'
      : micClipping
      ? 'Peak clipping (> -1 dBFS) — lower input gain slightly'
      : micLevel >= 0.03
      ? 'Signal active'
      : micReady
      ? 'Listening — speak to verify level'
      : 'Checking microphone...';

  // Setup View
  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-3 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <section
        aria-labelledby="recording-setup-title"
        className="w-full max-w-[52rem] rounded-[var(--radius-media)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden shadow-[var(--shadow-dialog)]"
      >
        <div className="px-3 sm:px-6 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-chrome)]">
          <button
            type="button"
            data-testid="recording-setup-back"
            onClick={handleBackToLanding}
            className="min-h-10 px-2 inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <BrandLockup variant="compact" height={22} theme="dark" />
          <button
            type="button"
            onClick={() => setShowTeleprompter((v) => !v)}
            aria-pressed={showTeleprompter}
            aria-label="Teleprompter"
            className={`min-h-9 inline-flex items-center gap-1.5 px-2.5 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              showTeleprompter
                ? 'bg-[var(--action-primary)]/20 border-[var(--action-primary)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span className="hidden min-[380px]:inline">Teleprompter</span>
          </button>
        </div>
        {showTeleprompter && (
          <Suspense fallback={null}>
            <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
          </Suspense>
        )}

        <div className="p-4 sm:p-7 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h1
              id="recording-setup-title"
              className="text-[24px] sm:text-[34px] tracking-[-0.045em] leading-tight font-medium"
            >
              Set up your recording
            </h1>

            {/* Recording Mode Switcher */}
            <div
              role="group"
              aria-label="Recording mode"
              className="grid grid-cols-3 gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs w-full sm:w-auto"
            >
              <button
                type="button"
                data-testid="capture-mode-screen"
                aria-pressed={captureMode === 'screen'}
                onClick={() => handleSwitchMode('screen')}
                className={`min-h-9 px-3 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  captureMode === 'screen'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Screen</span>
              </button>
              <button
                type="button"
                data-testid="capture-mode-camera"
                aria-pressed={captureMode === 'camera'}
                disabled={!capabilities.canRecordCamera}
                onClick={() => handleSwitchMode('camera')}
                className={`min-h-9 px-3 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  captureMode === 'camera'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Camera</span>
              </button>
              <button
                type="button"
                data-testid="capture-mode-audio"
                aria-pressed={captureMode === 'audio'}
                disabled={!capabilities.canRecordMicrophone}
                onClick={() => handleSwitchMode('audio')}
                className={`min-h-9 px-3 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  captureMode === 'audio'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice</span>
              </button>
            </div>
          </div>

          <LowStorageBanner active={view === 'recording-setup'} />

          {captureMode === 'screen' && !capabilities.canRecordScreen && (
            <div
              data-testid="screen-capture-unavailable-banner"
              className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-default)] p-3.5 space-y-2.5 text-xs"
            >
              <p className="font-medium text-[var(--text-primary)]">
                Browser screen capture is unavailable here
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {capabilities.displayCaptureLimitationReason ??
                  'Record your screen using your device’s built-in screen recorder, then import the video into Framely.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {capabilities.canRecordCamera && (
                  <Button size="sm" variant="primary" onClick={() => handleSwitchMode('camera')}>
                    Switch to Camera Recording
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  loading={isImportingFallback}
                  iconLeft={<Upload className="w-3.5 h-3.5" />}
                  onClick={() => importInputRef.current?.click()}
                >
                  Import Screen Recording
                </Button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="video/*,.mp4,.webm,.mov,.m4v"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFallbackFile(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          )}

          {captureMode === 'screen' && capabilities.canRecordScreen && (
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border-default)] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Monitor className="size-5 mt-0.5 shrink-0 text-[var(--text-accent)]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold">Screen source</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Choose a browser tab, window, or display when you click Record.
                  </p>
                </div>
              </div>
            </div>
          )}

          {deviceWarning && (
            <div
              role="status"
              className="rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/40 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[var(--status-warning-text)]"
            >
              <span>{deviceWarning}</span>
              <button
                type="button"
                onClick={() => setDeviceWarning(null)}
                className="text-[var(--text-primary)] underline text-xs shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Recorded Standalone Audio Note Review */}
          {captureMode === 'audio' && recordedAudioNote && (
            <div
              data-testid="recorded-audio-note-card"
              className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--brand-periwinkle)]/40 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <AudioLines className="w-4 h-4 text-[var(--text-accent)]" />
                  Recorded audio clip ({formatClock(recordedAudioNote.durationMs)})
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {recordedAudioNote.mimeType.split(';')[0]}
                </span>
              </div>
              <audio controls src={recordedAudioNote.url} className="w-full h-9" />
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={recordedAudioNote.url}
                  download={`framely-voice-${Date.now()}.${recordedAudioNote.mimeType.includes('mp4') ? 'm4a' : 'webm'}`}
                  className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Audio
                </a>
                {recentProjects.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                    <select
                      aria-label="Target project for voiceover"
                      value={targetAttachProjectId}
                      onChange={(e) => setTargetAttachProjectId(e.target.value)}
                      className="h-9 flex-1 min-w-0 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {recentProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="primary" onClick={() => void handleAttachVoiceoverToProject()}>
                      Add to Project Timeline
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Live Camera + Device Controls Grid */}
          <div className={`grid grid-cols-1 ${captureMode === 'audio' ? '' : 'sm:grid-cols-2'} gap-3.5 items-stretch`}>
            {captureMode !== 'audio' && (
              <div className="min-h-40 sm:min-h-48 rounded-[var(--radius-md)] bg-[var(--bg-stage)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center relative">
                {((captureMode === 'screen' && !captureWebcam) || !cameraPreviewEnabled || !cameraPreviewReady || camErrorMsg) && (
                  <div className="flex flex-col items-center gap-2 px-4 text-center text-[var(--text-secondary)]">
                    {captureMode === 'screen' && !captureWebcam ? (
                      <CameraOff className="size-6" />
                    ) : (
                      <Camera className="size-6 text-[var(--text-accent)]" />
                    )}
                    <span className="text-xs leading-snug max-w-[28ch]">
                      {camErrorMsg
                        ? camErrorMsg
                        : captureMode === 'screen' && !captureWebcam
                        ? 'Camera inactive until you turn on the overlay and enable preview.'
                        : !cameraPreviewEnabled
                        ? captureMode === 'camera'
                          ? 'Camera is inactive until you enable preview or start recording.'
                          : 'Camera overlay ready — enable preview to check framing.'
                        : 'Starting camera preview...'}
                    </span>
                    {camErrorMsg ? (
                      <button
                        type="button"
                        data-testid="retry-camera-preview-btn"
                        onClick={() => {
                          setCamErrorMsg(null);
                          if (captureMode === 'screen') setCaptureWebcam(true);
                          setCameraPreviewEnabled(true);
                          setPreviewRetryNonce((n) => n + 1);
                        }}
                        className="mt-1 min-h-9 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry Camera
                      </button>
                    ) : (
                      !cameraPreviewEnabled &&
                      capabilities.canRecordCamera && (
                        <button
                          type="button"
                          data-testid="enable-camera-preview-btn"
                          onClick={() => {
                            setCamErrorMsg(null);
                            if (captureMode === 'screen' && !captureWebcam) {
                              setCaptureWebcam(true);
                            }
                            setCameraPreviewEnabled(true);
                          }}
                          className="mt-1 min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-xs font-medium text-white cursor-pointer transition-colors"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          {captureMode === 'camera' ? 'Enable Camera' : 'Enable Camera Preview'}
                        </button>
                      )
                    )}
                  </div>
                )}
                {(captureMode === 'camera' || captureWebcam) && cameraPreviewEnabled && (
                  <video
                    ref={previewCamRef}
                    data-testid="recording-setup-camera-preview"
                    autoPlay
                    muted
                    playsInline
                    onPlaying={() => setCameraPreviewReady(true)}
                    onEmptied={() => setCameraPreviewReady(false)}
                    className={`absolute inset-0 w-full h-full object-cover ${
                      facingMode === 'user' ? '-scale-x-100' : ''
                    } ${cameraPreviewReady && !camErrorMsg ? 'visible' : 'invisible'}`}
                  />
                )}
                {cameraPreviewEnabled && cameraPreviewReady && !camErrorMsg && (
                  <>
                    {negotiatedPreview.width && (
                      <span
                        data-testid="negotiated-capture-badge"
                        className="absolute bottom-2 left-2 px-2 py-0.5 rounded-[var(--radius-xs)] bg-black/70 text-[11px] font-mono tabular-nums text-white"
                      >
                        {negotiatedPreview.width}×{negotiatedPreview.height}
                        {negotiatedPreview.frameRate ? ` · ${negotiatedPreview.frameRate}fps` : ''}
                      </span>
                    )}
                    <button
                      type="button"
                      data-testid="disable-camera-preview-btn"
                      onClick={() => setCameraPreviewEnabled(false)}
                      className="absolute top-2 right-2 min-h-8 px-2.5 py-1 rounded-[var(--radius-xs)] bg-black/70 hover:bg-black/85 border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CameraOff className="w-3 h-3" />
                      <span>Hide Preview</span>
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 space-y-3">
              {/* Camera Controls (shown for Screen overlay toggle or Camera-Only facing/device selection) */}
              {captureMode !== 'audio' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2">
                      {captureMode === 'camera' || captureWebcam ? (
                        <Camera className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                      ) : (
                        <CameraOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      )}
                      {captureMode === 'camera' ? 'Primary Camera' : 'Camera Overlay'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(captureMode === 'camera' || captureWebcam) && (
                        <button
                          type="button"
                          data-testid="flip-camera-btn"
                          onClick={() => {
                            setWebcamDeviceId('');
                            setFacingMode((m) => (m === 'user' ? 'environment' : 'user'));
                          }}
                          className="min-h-8 px-2 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                          title="Switch between front and rear camera"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{facingMode === 'user' ? 'Front' : 'Rear'}</span>
                        </button>
                      )}
                      {captureMode === 'screen' && (
                        <button
                          type="button"
                          role="switch"
                          aria-label="Webcam overlay"
                          aria-checked={captureWebcam}
                          onClick={() => {
                            setCamErrorMsg(null);
                            setCaptureWebcam((v) => {
                              const next = !v;
                              if (!next) {
                                setCameraPreviewEnabled(false);
                                setCameraPreviewReady(false);
                              }
                              return next;
                            });
                          }}
                          className={`min-h-8 min-w-12 px-2.5 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer ${
                            captureWebcam
                              ? 'bg-[var(--bg-selected)] text-[var(--text-accent)] border border-[var(--brand-periwinkle)]/45'
                              : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
                          }`}
                        >
                          {captureWebcam ? 'On' : 'Off'}
                        </button>
                      )}
                    </div>
                  </div>
                  {(captureMode === 'camera' || captureWebcam) && (
                    <select
                      aria-label="Webcam device"
                      value={webcamDeviceId}
                      onChange={(e) => setWebcamDeviceId(e.target.value)}
                      className="w-full h-9 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
                    >
                      <option value="">Default ({facingMode === 'user' ? 'Front' : 'Rear'})</option>
                      {cameras.map((c) => (
                        <option key={c.deviceId} value={c.deviceId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Microphone Controls + Explicit Test */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2">
                    {captureMode === 'audio' || captureMic ? (
                      <Mic className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    )}
                    Microphone
                  </span>
                  {captureMode !== 'audio' && (
                    <button
                      type="button"
                      role="switch"
                      aria-label="Microphone"
                      aria-checked={captureMic}
                      onClick={() => {
                        setMicErrorMsg(null);
                        setCaptureMic((v) => {
                          const next = !v;
                          if (!next) setMicTestEnabled(false);
                          return next;
                        });
                      }}
                      className={`min-h-8 min-w-12 px-2.5 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer ${
                        captureMic
                          ? 'bg-[var(--bg-selected)] text-[var(--text-accent)] border border-[var(--brand-periwinkle)]/45'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      {captureMic ? 'On' : 'Off'}
                    </button>
                  )}
                </div>
                {(captureMode === 'audio' || captureMic) && (
                  <select
                    aria-label="Microphone device"
                    value={micDeviceId}
                    onChange={(e) => setMicDeviceId(e.target.value)}
                    className="w-full h-9 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
                  >
                    <option value="">Default Microphone</option>
                    {microphones.map((m) => (
                      <option key={m.deviceId} value={m.deviceId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                )}

                <div className="space-y-1.5 pt-0.5" data-testid="mic-readiness-check">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={
                        micErrorMsg
                          ? 'text-[var(--status-error-text)]'
                          : micClipping
                          ? 'text-rose-400 font-medium'
                          : 'text-[var(--text-secondary)]'
                      }
                    >
                      {micStatusText}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {micErrorMsg && (
                        <button
                          type="button"
                          data-testid="retry-mic-test-btn"
                          onClick={() => {
                            setMicErrorMsg(null);
                            if (captureMode !== 'audio') setCaptureMic(true);
                            setMicTestEnabled(true);
                            setMicRetryNonce((n) => n + 1);
                          }}
                          className="underline text-[var(--text-accent)] cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                      {capabilities.canRecordMicrophone && (
                        <button
                          type="button"
                          data-testid="enable-mic-test-btn"
                          onClick={() => {
                            setMicErrorMsg(null);
                            if (micTestEnabled) {
                              setMicTestEnabled(false);
                            } else {
                              if (captureMode !== 'audio' && !captureMic) {
                                setCaptureMic(true);
                              }
                              setMicTestEnabled(true);
                            }
                          }}
                          className="min-h-8 px-2.5 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                        >
                          {micTestEnabled ? 'Stop Mic Test' : 'Test Microphone'}
                        </button>
                      )}
                    </div>
                  </div>
                  {micErrorMsg ? (
                    <p className="text-[11px] text-[var(--status-error-text)] leading-snug">
                      {micErrorMsg}
                    </p>
                  ) : micTestEnabled ? (
                    <div className="space-y-1.5">
                      <div className="relative h-2 rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-75 ${
                            micClipping ? 'bg-[var(--status-error)]' : 'bg-[var(--status-success)]'
                          }`}
                          style={{ width: `${Math.round(micLevel * 100)}%` }}
                        />
                        {micPeakHold > 0.04 && (
                          <div
                            className="absolute top-0 bottom-0 w-0.5 bg-white/90 transition-all duration-75"
                            style={{ left: `${Math.min(99, Math.round(micPeakHold * 100))}%` }}
                          />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[var(--text-muted)]">
                          Temporary test audio plays locally and is never saved.
                        </span>
                        <button
                          type="button"
                          data-testid="mic-loopback-test-btn"
                          onClick={() => void handleRunMicLoopbackTest()}
                          disabled={!micReady}
                          className="min-h-8 px-2.5 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] shrink-0 cursor-pointer disabled:opacity-45"
                        >
                          {micLoopbackState === 'recording'
                            ? 'Recording 2.5s...'
                            : micLoopbackState === 'playing'
                            ? 'Playing (Stop)'
                            : 'Mic Check (2.5s)'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[10px] text-[var(--text-muted)]">
                      {captureMode === 'audio' || captureMic
                        ? 'Microphone stays inactive until you click Test Microphone or Record.'
                        : 'Enable Microphone to record your voice alongside capture.'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Mode-Relevant Audio, Capture Quality & Countdown Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-[var(--divider-subtle)] text-xs">
            {captureMode === 'screen' && (
              <label className="flex items-center justify-between min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                <span className="text-[var(--text-primary)] flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  System Audio
                </span>
                <input
                  type="checkbox"
                  checked={captureSystemAudio}
                  onChange={(e) => setCaptureSystemAudio(e.target.checked)}
                  className="accent-[var(--action-primary)]"
                />
              </label>
            )}
            <label className="flex items-center justify-between min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
              <span className="text-[var(--text-primary)]">Echo Cancel</span>
              <input
                type="checkbox"
                checked={echoCancellation}
                onChange={(e) => setEchoCancellation(e.target.checked)}
                className="accent-[var(--action-primary)]"
              />
            </label>
            <label className="flex items-center justify-between min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
              <span className="text-[var(--text-primary)]">Noise Suppress</span>
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="accent-[var(--action-primary)]"
              />
            </label>

            {captureMode !== 'audio' && (
              <label className="flex items-center justify-between gap-2 min-h-10 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[var(--text-secondary)] shrink-0">Target</span>
                <select
                  aria-label="Target capture quality"
                  value={qualityPreset}
                  onChange={(e) => setQualityPreset(e.target.value as RecordingQualityPreset)}
                  className="bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none cursor-pointer"
                >
                  <option value="720p30">720p · 30fps</option>
                  <option value="1080p30">1080p · 30fps</option>
                  <option value="1080p60">1080p · 60fps</option>
                </select>
              </label>
            )}

            <div
              role="group"
              aria-label="Countdown timer"
              className="flex items-center justify-between gap-2 min-h-10 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
            >
              <span className="text-[var(--text-secondary)] shrink-0">Countdown</span>
              <div className="flex items-center gap-1">
                {([0, 3, 5] as CountdownSeconds[]).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`countdown-opt-${sec}`}
                    aria-pressed={countdownSetting === sec}
                    onClick={() => handleSelectCountdown(sec)}
                    className={`px-2 py-1 rounded-[var(--radius-xs)] text-[11px] font-medium cursor-pointer transition-colors ${
                      countdownSetting === sec
                        ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] border border-[var(--brand-periwinkle)]/50'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {sec === 0 ? 'Off' : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Start CTA & Screen Companion Badges */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center gap-2">
              {captureMode === 'screen' && capabilities.canRecordScreen && (
                <>
                  <button
                    type="button"
                    onClick={() => setExtensionModalOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                      extensionConnected || bridgeSnap.status === 'paired'
                        ? 'bg-[var(--status-success)]/15 border-[var(--status-success)]/35 text-[var(--status-success-text)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Puzzle className="w-3.5 h-3.5" />
                    {extensionConnected ? 'Cursor Extension Connected (60Hz)' : 'Cursor Companions'}
                  </button>

                  {bridgeSnap.status === 'paired' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#596FC9]/15 border border-[#596FC9]/40 text-[#DCE3FC] text-xs">
                      <MonitorSmartphone className="w-3.5 h-3.5 text-[#8FA2F2]" />
                      Desktop Bridge Paired
                    </span>
                  )}
                </>
              )}
              {captureMode === 'camera' && (
                <span className="text-xs text-[var(--text-muted)]">
                  Captures camera directly to IndexedDB without screen capture.
                </span>
              )}
            </div>
            <Button
              variant="primary"
              size="lg"
              data-testid="recording-start-btn"
              onClick={() => void handleBeginCapture()}
              disabled={isPreparing || countdown !== null || !canStartSelectedMode}
              loading={isPreparing}
              iconLeft={
                captureMode === 'camera' ? (
                  <Camera className="size-4" />
                ) : captureMode === 'audio' ? (
                  <Mic className="size-4" />
                ) : (
                  <Monitor className="size-4" />
                )
              }
              className="order-first sm:order-last w-full sm:w-auto min-h-11"
            >
              <span>{startBtnLabel}</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
