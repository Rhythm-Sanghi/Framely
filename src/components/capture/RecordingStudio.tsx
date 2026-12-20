import { useFramelyTheme } from '../../hooks/useFramelyTheme';
import './setup.css';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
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
  Eye,
  EyeOff,
  HardDrive,
  SlidersHorizontal,
  Plus,
  Copy,
  Trash2,
  Check,
  AlertTriangle,
} from 'lucide-react';
import {
  getBrowserCapabilities,
  type CaptureMode,
} from '../../engine/capture/capabilities';
import {
  createStandaloneVoiceProject,
  saveVoiceNote,
  estimateRemainingRecordingSeconds,
  listInputDevices,
  parseRecordingQualityPreset,
  RecordingFinalizationError,
  StudioAudioRecorderSession,
  StudioRecorderSession,
  type MediaDeviceOption,
  type NegotiatedCaptureInfo,
  type RecordingQualityPreset,
} from '../../engine/capture/captureEngine';
import {
  BUILTIN_RECORDING_PRESETS,
  deleteCustomRecordingPreset,
  duplicateCustomRecordingPreset,
  loadCustomRecordingPresets,
  loadRecordingPreferences,
  renameCustomRecordingPreset,
  resetRecordingPreferences,
  resolveReconciledDevicePreference,
  saveCustomRecordingPreset,
  saveRecordingPreferences,
  type CountdownSeconds,
  type RecordingPreset,
  type RecordingWorkflowMode,
} from '../../engine/capture/recordingPresets';
import { importVideoFile } from '../../engine/capture/mediaImport';
import {
  desktopBridgeClient,
  type DesktopBridgeSnapshot,
} from '../../engine/capture/desktopBridgeClient';
import { acquireScreenWakeLock } from '../../engine/export/exportClock';
import { applySharedPresetToProject } from '../../engine/presets/presetUrlCodec';
import { getFreeStorageStatus, listProjects, loadMediaBlob, saveProject } from '../../db/database';
import { getStoragePersistenceStatus, type StoragePersistenceStatus } from '../../engine/storage/storagePersistence';
import { useStagedPresetStore } from '../../store/useStagedPresetStore';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import type { AspectRatio, Project } from '../../types/project';
import type { CursorEvent, KeyEvent, TelemetryTrack } from '../../types/telemetry';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { BrandLockup } from '../brand';
import { Button } from '../ui';

const TeleprompterWindow = lazy(() =>
  import('./TeleprompterWindow').then((m) => ({ default: m.TeleprompterWindow }))
);

function formatClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRemainingTime(sec: number): string {
  if (sec < 60) return `~${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `~${mins} min`;
  const hrs = (mins / 60).toFixed(1);
  return `~${hrs} hr`;
}

function toCaptureMode(wf: RecordingWorkflowMode): CaptureMode {
  return wf === 'screen-cam' ? 'screen' : wf;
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
  const { theme } = useFramelyTheme();
  const view = useProjectStore((s) => s.view);
  const setView = useProjectStore((s) => s.setView);
  const setProject = useProjectStore((s) => s.setProject);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const [capabilities] = useState(() => getBrowserCapabilities());
  const [initialPrefs] = useState(() => loadRecordingPreferences(capabilities.recommendedMode));
  const [workflowMode, setWorkflowMode] = useState<RecordingWorkflowMode>(() => {
    if (
      (initialPrefs.workflowMode === 'screen' || initialPrefs.workflowMode === 'screen-cam') &&
      !capabilities.canRecordScreen
    ) {
      return capabilities.recommendedMode ?? 'camera';
    }
    return initialPrefs.workflowMode;
  });
  const captureMode: CaptureMode = toCaptureMode(workflowMode);
  const [qualityPreset, setQualityPreset] = useState<RecordingQualityPreset>(initialPrefs.qualityPreset);
  const [countdownSetting, setCountdownSetting] = useState<CountdownSeconds>(initialPrefs.countdown);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(initialPrefs.facingMode);
  const [preferredAspectRatio, setPreferredAspectRatio] = useState<AspectRatio | undefined>(
    initialPrefs.preferredAspectRatio
  );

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
  const [captureWebcam, setCaptureWebcam] = useState<boolean>(
    workflowMode === 'screen-cam' ? true : workflowMode === 'screen' ? false : initialPrefs.captureWebcam
  );
  const [cameraPreviewEnabled, setCameraPreviewEnabled] = useState(false);
  const [webcamDeviceId, setWebcamDeviceId] = useState(initialPrefs.webcamDeviceId);
  const [captureMic, setCaptureMic] = useState<boolean>(
    workflowMode === 'screen-cam' || workflowMode === 'audio' ? true : initialPrefs.captureMic
  );
  const [micTestEnabled, setMicTestEnabled] = useState(false);
  const [micDeviceId, setMicDeviceId] = useState(initialPrefs.micDeviceId);
  const [captureSystemAudio, setCaptureSystemAudio] = useState(initialPrefs.captureSystemAudio);
  const [echoCancellation, setEchoCancellation] = useState(initialPrefs.echoCancellation);
  const [noiseSuppression, setNoiseSuppression] = useState(initialPrefs.noiseSuppression);
  const [previewRetryNonce, setPreviewRetryNonce] = useState(0);
  const [micRetryNonce, setMicRetryNonce] = useState(0);

  // Presets & Storage Availability state
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [customPresets, setCustomPresets] = useState<RecordingPreset[]>(() =>
    loadCustomRecordingPresets()
  );
  const [showPresetDrawer, setShowPresetDrawer] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [storageMeta, setStorageMeta] = useState<{
    freeBytes: number | null;
    persistence: StoragePersistenceStatus;
  }>({ freeBytes: null, persistence: 'unsupported' });

  const [negotiatedPreview, setNegotiatedPreview] = useState<NegotiatedCaptureInfo>({});
  const [activeNegotiated, setActiveNegotiated] = useState<NegotiatedCaptureInfo>({});
  const [micLevel, setMicLevel] = useState(0);
  const [micPeakHold, setMicPeakHold] = useState(0);
  const [micClipping, setMicClipping] = useState(false);
  const [micNoSignal, setMicNoSignal] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [micErrorMsg, setMicErrorMsg] = useState<string | null>(null);
  const [camErrorMsg, setCamErrorMsg] = useState<string | null>(null);

  const [countdown, setCountdown] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [pausedMs, setPausedMs] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [hudCamHidden, setHudCamHidden] = useState(false);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [liveMicClip, setLiveMicClip] = useState(false);
  const [liveStorageStats, setLiveStorageStats] = useState<{
    persistedBytes: number;
    remainingSec: number | null;
  }>({ persistedBytes: 0, remainingSec: null });
  const [confirmRestartPending, setConfirmRestartPending] = useState(false);
  const [finalizationStage, setFinalizationStage] = useState<
    'idle' | 'stopping' | 'saving' | 'preparing' | 'error'
  >('idle');
  const [finalizationError, setFinalizationError] = useState<{
    message: string;
    recoverableBlob?: Blob;
    recoverableMimeType?: string;
  } | null>(null);
  const isFinalizing = finalizationStage !== 'idle' && finalizationStage !== 'error';
  const [isPreparing, setIsPreparing] = useState(false);
  const [isImportingFallback, setIsImportingFallback] = useState(false);
  const [isOpeningVoiceStudio, setIsOpeningVoiceStudio] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [showTeleprompter, setShowTeleprompter] = useState(false);
  const [cameraPreviewReady, setCameraPreviewReady] = useState(false);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [micLoopbackState, setMicLoopbackState] = useState<'idle' | 'recording' | 'playing'>('idle');
  const [activeAudioModeRecording, setActiveAudioModeRecording] = useState(false);
  const [recordedAudioNote, setRecordedAudioNote] = useState<{
    sessionId: string;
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
  const stopInFlightRef = useRef<Promise<void> | null>(null);
  const finalizationStageRef = useRef(finalizationStage);
  finalizationStageRef.current = finalizationStage;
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
  const freeBytesRef = useRef<number | null>(null);
  freeBytesRef.current = storageMeta.freeBytes;

  // Persist user preferences passively whenever setup options change
  useEffect(() => {
    saveRecordingPreferences({
      workflowMode,
      qualityPreset,
      countdown: countdownSetting,
      captureWebcam,
      captureMic,
      captureSystemAudio,
      echoCancellation,
      noiseSuppression,
      webcamDeviceId,
      micDeviceId,
      facingMode,
      preferredAspectRatio,
    });
  }, [
    workflowMode,
    qualityPreset,
    countdownSetting,
    captureWebcam,
    captureMic,
    captureSystemAudio,
    echoCancellation,
    noiseSuppression,
    webcamDeviceId,
    micDeviceId,
    facingMode,
    preferredAspectRatio,
  ]);

  const refreshStorageStatus = useCallback(async () => {
    const [free, persistence] = await Promise.all([
      getFreeStorageStatus().catch(() => ({ freeBytes: null, usageBytes: 0, quotaBytes: null, isLow: false })),
      getStoragePersistenceStatus().catch(() => 'unsupported' as StoragePersistenceStatus),
    ]);
    if (isMountedRef.current) {
      setStorageMeta({ freeBytes: free.freeBytes, persistence });
    }
  }, []);

  useEffect(() => {
    if (view !== 'recording-setup') return;
    void refreshStorageStatus();
  }, [view, refreshStorageStatus]);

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
        sessionRef.current?.flushChunkRequest();
        audioSessionRef.current?.flushChunkRequest();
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
        const validCams = updated.cameras.filter((c) => Boolean(c.deviceId));
        const validMics = updated.microphones.filter((m) => Boolean(m.deviceId));
        setCameras(validCams);
        setMicrophones(validMics);
        const camRes = resolveReconciledDevicePreference(webcamDeviceId, updated.cameras);
        if (camRes.missingRemembered) {
          setWebcamDeviceId('');
          setDeviceWarning('Selected or remembered camera unavailable; switched to default device.');
        }
        const micRes = resolveReconciledDevicePreference(micDeviceId, updated.microphones);
        if (micRes.missingRemembered) {
          setMicDeviceId('');
          setDeviceWarning('Selected or remembered microphone unavailable; switched to default device.');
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
        const { width: idealW, height: idealH, fps: idealFps } =
          captureMode === 'camera'
            ? parseRecordingQualityPreset(qualityPreset)
            : { width: 1280, height: 720, fps: 30 };
        let camStream: MediaStream;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: webcamDeviceId
              ? { deviceId: { exact: webcamDeviceId }, width: { ideal: idealW }, height: { ideal: idealH }, frameRate: { ideal: idealFps } }
              : { facingMode, width: { ideal: idealW }, height: { ideal: idealH }, frameRate: { ideal: idealFps } },
            audio: false,
          });
        } catch (firstCamErr) {
          if (
            webcamDeviceId ||
            (firstCamErr instanceof DOMException && firstCamErr.name === 'OverconstrainedError')
          ) {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode },
              audio: false,
            });
          } else {
            throw firstCamErr;
          }
        }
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
      setMicNoSignal(false);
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
      setMicNoSignal(false);
    };
    releaseMicTestRef.current = cleanupMic;

    const startMicTest = async () => {
      setMicErrorMsg(null);
      setMicNoSignal(false);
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
        let silenceSince = performance.now();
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
          if (maxAbs >= 0.004) {
            silenceSince = now;
          }
          if (now - lastUiEmit >= 70) {
            lastUiEmit = now;
            setMicLevel(level);
            setMicPeakHold(peakHold);
            setMicClipping(now - lastClipAt < 1200 && lastClipAt > 0);
            setMicNoSignal(now - silenceSince >= 2500);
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

  // Update elapsed timer, paused time, and local storage progress during active recording
  useEffect(() => {
    if (view !== 'recording') return;
    const interval = setInterval(() => {
      const activeAudio = activeAudioModeRecording ? audioSessionRef.current : null;
      const activeVideo = !activeAudioModeRecording ? sessionRef.current : null;
      const rawMs = activeAudio ? activeAudio.getElapsedMs() : activeVideo ? activeVideo.getElapsedMs() : null;
      const rawPausedMs = activeAudio
        ? activeAudio.getPausedMs()
        : activeVideo
        ? activeVideo.getPausedMs()
        : null;
      if (rawMs !== null) {
        const quantizedMs = Math.floor(rawMs / 1000) * 1000;
        setElapsedMs((prev) => (prev === quantizedMs ? prev : quantizedMs));
      }
      if (rawPausedMs !== null) {
        const qPaused = Math.floor(rawPausedMs / 1000) * 1000;
        setPausedMs((prev) => (prev === qPaused ? prev : qPaused));
      }
      const prog = activeAudio ? activeAudio.getStorageProgress() : activeVideo?.getStorageProgress();
      if (prog) {
        const remainingSec = estimateRemainingRecordingSeconds(
          freeBytesRef.current,
          prog.estimatedBytesPerSec
        );
        setLiveStorageStats({ persistedBytes: prog.persistedBytes, remainingSec });
      }
    }, 250);
    return () => clearInterval(interval);
  }, [view, activeAudioModeRecording]);

  // Read-only live microphone meter during active recording (zero audio routing to output)
  useEffect(() => {
    if (view !== 'recording') {
      setLiveMicLevel(0);
      setLiveMicClip(false);
      return;
    }
    const stream = activeAudioModeRecording
      ? audioSessionRef.current?.getAudioMonitorStream()
      : sessionRef.current?.getAudioMonitorStream();
    if (!stream || stream.getAudioTracks().length === 0 || typeof AudioContext === 'undefined') {
      return;
    }
    let ctx: AudioContext | null = null;
    let rafId = 0;
    let stopped = false;
    try {
      ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      let lastEmit = 0;
      let lastClip = 0;
      const sample = () => {
        if (stopped) return;
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        let maxAbs = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
          const a = Math.abs(v);
          if (a > maxAbs) maxAbs = a;
        }
        const now = performance.now();
        if (maxAbs >= 0.891) lastClip = now;
        if (now - lastEmit >= 90) {
          lastEmit = now;
          const level = Math.min(1, Math.sqrt(sum / buf.length) * 4.5);
          setLiveMicLevel(level);
          setLiveMicClip(now - lastClip < 1200 && lastClip > 0);
        }
        rafId = requestAnimationFrame(sample);
      };
      sample();
    } catch {
      // Ignore restricted AudioContext errors during monitoring
    }
    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      if (ctx) void ctx.close().catch(() => {});
    };
  }, [view, activeAudioModeRecording]);

  // Auto-clear pending restart confirmation after 4 seconds to avoid sticky confirm state
  useEffect(() => {
    if (!confirmRestartPending) return;
    const t = setTimeout(() => setConfirmRestartPending(false), 4000);
    return () => clearTimeout(t);
  }, [confirmRestartPending]);

  // Attach live streams to HUD preview video elements when recording starts
  useEffect(() => {
    if (view !== 'recording' || activeAudioModeRecording || !sessionRef.current) return;
    if (previewScreenRef.current) {
      previewScreenRef.current.srcObject = sessionRef.current.getScreenStream();
    }
    if (previewCamRef.current && sessionRef.current.getWebcamStream()) {
      previewCamRef.current.srcObject = sessionRef.current.getWebcamStream();
    }
  }, [view, activeAudioModeRecording, hudCamHidden]);

  const handleSelectCountdown = (sec: CountdownSeconds) => {
    setCountdownSetting(sec);
    setActivePresetId('');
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
    setFinalizationStage('idle');
    setFinalizationError(null);
    setConfirmRestartPending(false);
    setMicMuted(false);
    setPausedMs(0);
    setHudCamHidden(false);
    setLiveStorageStats({ persistedBytes: 0, remainingSec: null });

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
            if (audioSessionRef.current !== audioSession) return;
            addToast('Microphone input was disconnected; saving captured audio.', 'error');
            void handleStopRecording();
          },
          (err) => {
            if (audioSessionRef.current !== audioSession) return;
            setDeviceWarning(err.message);
            void handleStopRecording();
          },
          (err) => {
            if (audioSessionRef.current !== audioSession) return;
            addToast(err.message, 'error');
            setDeviceWarning(err.message);
            void handleStopRecording();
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
    const effectiveWebcam = workflowMode === 'camera' || workflowMode === 'screen-cam' || captureWebcam;

    try {
      const { webcamError, micError, constraintFallbackReason } = await session.prepareStreams(
        {
          mode: captureMode,
          captureWebcam: effectiveWebcam,
          webcamDeviceId: webcamDeviceId || undefined,
          facingMode,
          qualityPreset,
          captureMic,
          micDeviceId: micDeviceId || undefined,
          captureSystemAudio: captureMode === 'screen' ? captureSystemAudio : false,
          echoCancellation,
          noiseSuppression,
          preferredAspectRatio,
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
            if (kind === 'webcam' && previewCamRef.current) {
              previewCamRef.current.srcObject = null;
            }
            addToast(
              kind === 'webcam'
                ? 'Webcam disconnected — captured camera clips preserved, continuing main recording.'
                : 'Microphone disconnected — continuing recording.',
              'error'
            );
            setDeviceWarning(
              kind === 'webcam'
                ? 'Camera disconnected mid-recording. Main screen capture continues normally.'
                : 'Microphone disconnected mid-recording. Recording continues without mic audio.'
            );
          },
          onTrackStateChange: ({ kind, state }) => {
            if (kind === 'mic' && state === 'muted') {
              setDeviceWarning('Microphone input was muted by hardware or OS.');
            } else if (kind === 'screen' && state === 'muted') {
              setDeviceWarning('Shared screen source paused or occluded by the operating system.');
            }
          },
          onChunkError: (err) => {
            addToast(
              `Local recording storage issue (${err.message}). Stop now to save captured data before quota fills.`,
              'error'
            );
            setDeviceWarning(`Storage warning: ${err.message}. Stop soon so you can save or download.`);
          },
          onRecorderError: (err) => {
            addToast(`Capture error (${err.message}); finalizing available recording.`, 'error');
            void handleStopRecording();
          },
        }
      );

      if (constraintFallbackReason) {
        addToast(constraintFallbackReason, 'info');
      }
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

  const handleStopRecording = () => {
    if (stopInFlightRef.current || finalizationStageRef.current !== 'idle') {
      return stopInFlightRef.current ?? Promise.resolve();
    }

    const work = (async () => {
      // Device and storage callbacks are registered before React enters recording mode.
      // Consult the live session so a disconnect can finalize the note on its own.
      if (audioSessionRef.current?.getSessionId()) {
        const audioSession = audioSessionRef.current;
        setFinalizationStage('stopping');
        try {
          const stopPromise = audioSession.stop();
          setFinalizationStage('saving');
          const res = await stopPromise;
          audioSessionRef.current = null;
          setFinalizationStage('preparing');
          const url = URL.createObjectURL(res.blob);
          setRecordedAudioNote({ ...res, url });
          setActiveAudioModeRecording(false);
          setFinalizationStage('idle');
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
          setFinalizationStage('idle');
          setView('recording-setup');
          addToast(
            err instanceof Error
              ? err.message
              : 'Audio capture failed. Recorded audio preserved for recovery.',
            'error'
          );
        }
        return;
      }

      const session = sessionRef.current;
      if (!session) return;
      setFinalizationStage('stopping');
      setFinalizationError(null);

      let finalTelemetry: Promise<TelemetryTrack | undefined> | undefined;
      if (session.getMode() === 'screen') {
        window.postMessage({ source: 'ssw-studio', type: 'SSW_STOP_TELEMETRY' }, '*');
        // Do not keep recording while the bridge sends its final events.
        finalTelemetry = Promise.all([
          desktopBridgeClient.stopCapture(),
          new Promise((r) => setTimeout(r, 150)),
        ]).then(([bridgeTelemetry]) =>
          bridgeTelemetry && (bridgeTelemetry.cursorEvents.length > 0 || bridgeTelemetry.keyEvents.length > 0)
            ? bridgeTelemetry
            : telemetryRef.current
        ).catch(() => telemetryRef.current);
      }

      try {
        setFinalizationStage('saving');
        let project = await Promise.race([
          session.stopAndBuildProject(undefined, finalTelemetry),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Saving is taking longer than expected. Check Projects for the recording or saved parts.')), 20_000)
          ),
        ]);
        setFinalizationStage('preparing');
        const staged = useStagedPresetStore.getState().stagedSharedPreset;
        if (staged) {
          const nextWithPreset = applySharedPresetToProject(project, staged);
          try {
            await saveProject(nextWithPreset);
            project = nextWithPreset;
          } catch (saveErr) {
            const mediaRec = await loadMediaBlob(project.media.screenBlobId).catch(() => undefined);
            if (mediaRec?.blob) {
              throw new RecordingFinalizationError(
                saveErr instanceof Error ? saveErr.message : 'Failed to save recording project with preset.',
                { recoverableBlob: mediaRec.blob, recoverableMimeType: mediaRec.mimeType || project.media.mimeType }
              );
            }
            throw saveErr;
          }
          useStagedPresetStore.getState().setStagedSharedPreset(null);
        }
        sessionRef.current = null;
        setFinalizationStage('idle');
        setProject(project);
        setView('editor');
        if (session.captureWarning) addToast(session.captureWarning, 'error');
        else addToast('Recording saved locally to your studio.', 'success');
      } catch (err) {
        await session.preserveForRecovery().catch(() => {});
        desktopBridgeClient.cancelCapture();
        sessionRef.current = null;
        const message = err instanceof Error ? err.message : 'Failed to finalize recording.';
        const recErr = err instanceof RecordingFinalizationError ? err : null;
        setFinalizationError({
          message,
          recoverableBlob: recErr?.recoverableBlob,
          recoverableMimeType: recErr?.recoverableMimeType,
        });
        setFinalizationStage('error');
        addToast(message, 'error');
      }
    })();

    stopInFlightRef.current = work.finally(() => {
      stopInFlightRef.current = null;
    });
    return stopInFlightRef.current;
  };

  const handleRestartRecording = async () => {
    if (isFinalizing) return;
    if (elapsedMs >= 5000 && !confirmRestartPending) {
      setConfirmRestartPending(true);
      return;
    }
    setConfirmRestartPending(false);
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

  const handleToggleMicMute = () => {
    const next = !micMuted;
    const applied = activeAudioModeRecording
      ? audioSessionRef.current?.setMicMuted(next)
      : sessionRef.current?.setMicMuted(next);
    if (typeof applied === 'boolean') {
      setMicMuted(applied);
    }
  };

  const handleToggleHudCamera = () => {
    const nextHidden = !hudCamHidden;
    setHudCamHidden(nextHidden);
    sessionRef.current?.setDefaultWebcamVisible(!nextHidden);
  };

  const handleOpenVoiceInStudio = async () => {
    if (!recordedAudioNote || isOpeningVoiceStudio) return;
    setIsOpeningVoiceStudio(true);
    try {
      const voiceProj = await createStandaloneVoiceProject({
        sessionId: recordedAudioNote.sessionId,
        blob: recordedAudioNote.blob,
        mimeType: recordedAudioNote.mimeType,
        durationMs: recordedAudioNote.durationMs,
      });
      URL.revokeObjectURL(recordedAudioNote.url);
      setRecordedAudioNote(null);
      setProject(voiceProj);
      setView('editor');
      addToast(`Opened "${voiceProj.title}" in Studio.`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to save standalone voice project.', 'error');
    } finally {
      setIsOpeningVoiceStudio(false);
    }
  };

  const handleApplyPreset = (preset: RecordingPreset) => {
    const s = preset.settings;
    let nextWf = s.workflowMode ?? workflowMode;
    if ((nextWf === 'screen' || nextWf === 'screen-cam') && !capabilities.canRecordScreen) {
      nextWf = capabilities.canRecordCamera ? 'camera' : 'audio';
    }
    setWorkflowMode(nextWf);
    if (s.qualityPreset) setQualityPreset(s.qualityPreset);
    if (s.countdown !== undefined) setCountdownSetting(s.countdown);
    if (typeof s.captureWebcam === 'boolean') {
      setCaptureWebcam(nextWf === 'screen-cam' || nextWf === 'camera' ? true : nextWf === 'screen' ? false : s.captureWebcam);
    } else {
      setCaptureWebcam(nextWf === 'screen-cam' || nextWf === 'camera');
    }
    if (typeof s.captureMic === 'boolean') setCaptureMic(nextWf === 'audio' ? true : s.captureMic);
    if (typeof s.captureSystemAudio === 'boolean') setCaptureSystemAudio(s.captureSystemAudio);
    if (typeof s.echoCancellation === 'boolean') setEchoCancellation(s.echoCancellation);
    if (typeof s.noiseSuppression === 'boolean') setNoiseSuppression(s.noiseSuppression);
    if (s.facingMode) setFacingMode(s.facingMode);
    setPreferredAspectRatio(s.preferredAspectRatio);
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);
    setActivePresetId(preset.id);
    addToast(`Applied "${preset.name}" setup.`, 'info');
  };

  const handleResetRecordingSetup = () => {
    const defaults = resetRecordingPreferences(capabilities.recommendedMode);
    setWorkflowMode(defaults.workflowMode);
    setQualityPreset(defaults.qualityPreset);
    setCountdownSetting(defaults.countdown);
    setCaptureWebcam(defaults.captureWebcam);
    setCaptureMic(defaults.captureMic);
    setCaptureSystemAudio(defaults.captureSystemAudio);
    setEchoCancellation(defaults.echoCancellation);
    setNoiseSuppression(defaults.noiseSuppression);
    setWebcamDeviceId('');
    setMicDeviceId('');
    setFacingMode('user');
    setPreferredAspectRatio(undefined);
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);
    setCamErrorMsg(null);
    setMicErrorMsg(null);
    setDeviceWarning(null);
    setActivePresetId('');
    addToast('Recording preferences reset to defaults.', 'info');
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
    if (!recordedAudioNote || !targetAttachProjectId || isOpeningVoiceStudio) return;
    const target = recentProjects.find((p) => p.id === targetAttachProjectId);
    if (!target) return;
    const blobId = `media_vo_standalone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
    setIsOpeningVoiceStudio(true);
    try {
      await saveVoiceNote(updated, blobId, recordedAudioNote, target.updatedAt);
      URL.revokeObjectURL(recordedAudioNote.url);
      setRecordedAudioNote(null);
      setProject(updated);
      setView('editor');
      addToast(`Added voiceover to "${updated.title}".`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not attach voiceover. Your note is still available.', 'error');
    } finally {
      setIsOpeningVoiceStudio(false);
    }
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
    const hasLiveMic = activeAudioModeRecording
      ? true
      : Boolean(sessionRef.current?.hasLiveMicTrack() || activeNegotiated.hasMic);
    const hasSysAudio = Boolean(
      !activeAudioModeRecording &&
        captureMode === 'screen' &&
        (sessionRef.current?.hasSystemAudioTrack() || activeNegotiated.hasSystemAudio)
    );
    const hasWebcamTrack = Boolean(
      !activeAudioModeRecording &&
        captureMode === 'screen' &&
        (captureWebcam || sessionRef.current?.getWebcamStream()) &&
        sessionRef.current?.getWebcamStream()
    );
    const finalizationLabel =
      finalizationStage === 'stopping'
        ? 'Stopping capture...'
        : finalizationStage === 'saving'
        ? 'Saving recording locally...'
        : finalizationStage === 'preparing'
        ? 'Preparing Studio...'
        : '';

    return (
      <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-2.5 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] gap-3 sm:gap-4">
        <div className="w-full max-w-3xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="px-3 sm:px-4 py-2 sm:py-2.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] min-w-0 truncate">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isPaused
                    ? 'bg-[var(--status-warning)]'
                    : 'bg-[var(--status-recording)] motion-safe:animate-pulse'
                }`}
              />
              {finalizationStage === 'error'
                ? 'Could not finish saving'
                : isFinalizing
                ? finalizationLabel
                : isPaused
                ? 'Recording paused'
                : activeAudioModeRecording
                ? 'Recording microphone voiceover'
                : captureMode === 'camera'
                ? 'Recording camera'
                : hasWebcamTrack
                ? 'Recording screen + camera track'
                : 'Recording screen'}
            </span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!activeAudioModeRecording && captureMode === 'screen' && (
                <span
                  data-testid="recording-sysaudio-badge"
                  className={`hidden sm:inline px-2 py-0.5 rounded-[var(--radius-xs)] text-[11px] font-medium ${
                    hasSysAudio
                      ? 'bg-[var(--status-success)]/15 text-[var(--status-success-text)]'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                  }`}
                  title={
                    hasSysAudio
                      ? 'System/tab audio track is active'
                      : captureSystemAudio
                      ? 'System audio was requested but no audio track was shared by the browser picker'
                      : 'System audio capture is off'
                  }
                >
                  {hasSysAudio ? 'System audio' : 'No system audio'}
                </span>
              )}
              {!activeAudioModeRecording && activeNegotiated.width && activeNegotiated.height && (
                <span
                  data-testid="recording-negotiated-hud"
                  className="hidden sm:inline font-mono text-[11px] text-[var(--text-muted)]"
                  title="Negotiated stream resolution & frame rate from browser/hardware"
                >
                  {activeNegotiated.width}×{activeNegotiated.height}
                  {activeNegotiated.frameRate ? ` · ${activeNegotiated.frameRate}fps` : ''}
                </span>
              )}
              {pausedMs >= 1000 && (
                <span
                  data-testid="recording-paused-clock"
                  className="font-mono text-[11px] text-[var(--status-warning-text)] tabular-nums"
                  title="Time spent paused (excluded from active recorded duration)"
                >
                  +{formatClock(pausedMs)} paused
                </span>
              )}
              <span data-testid="recording-elapsed-clock" className="font-mono tabular-nums text-[var(--text-primary)] font-semibold">
                {formatClock(elapsedMs)}
              </span>
            </div>
          </div>

          {finalizationStage === 'error' && finalizationError ? (
            <div
              data-testid="recording-finalization-error"
              role="alert"
              className="p-5 sm:p-8 flex flex-col items-start gap-3 bg-[var(--bg-stage)]"
            >
              <div className="flex items-start gap-2.5 text-[var(--status-error-text)]">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Studio could not finish saving. Check Projects for any recoverable recording.
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {finalizationError.message}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {finalizationError.recoverableBlob && (
                  <button
                    type="button"
                    data-testid="finalization-download-fallback-btn"
                    onClick={() => {
                      const ext = finalizationError.recoverableMimeType?.includes('mp4') ? 'mp4' : 'webm';
                      const url = URL.createObjectURL(finalizationError.recoverableBlob!);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `framely-capture-backup-${Date.now()}.${ext}`;
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(url), 4000);
                    }}
                    className="min-h-11 px-4 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Download Raw Recording
                  </button>
                )}
                <button
                  type="button"
                  data-testid="finalization-back-landing-btn"
                  onClick={() => {
                    setFinalizationStage('idle');
                    setFinalizationError(null);
                    setView('landing');
                  }}
                  className="min-h-11 px-4 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Return to Projects
                </button>
              </div>
            </div>
          ) : isFinalizing ? (
            <div
              data-testid="recording-finalization-status"
              role="status"
              aria-live="polite"
              className="py-14 px-6 flex flex-col items-center justify-center gap-3 bg-[var(--bg-stage)] text-center"
            >
              <Loader2 className="w-8 h-8 text-[var(--text-accent)] motion-safe:animate-spin" />
              <p className="text-sm font-medium text-[var(--text-primary)]">{finalizationLabel}</p>
              <p className="text-xs text-[var(--text-muted)] max-w-sm">
                Everything stays in local browser storage. Keep this tab open until Studio loads.
              </p>
            </div>
          ) : activeAudioModeRecording ? (
            <div className="py-10 sm:py-12 px-6 flex flex-col items-center justify-center gap-3 bg-[var(--bg-stage)]">
              <div className="w-16 h-16 rounded-full bg-[var(--bg-selected)] border border-[var(--border-focus)]/50 flex items-center justify-center">
                {micMuted ? (
                  <MicOff className="w-7 h-7 text-[var(--status-warning-text)]" />
                ) : (
                  <Mic className="w-7 h-7 text-[var(--text-accent)]" />
                )}
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {micMuted
                  ? 'Microphone muted'
                  : isPaused
                  ? 'Voiceover paused'
                  : 'Capturing clear audio locally'}
              </p>
              <div className="w-48 h-2 rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    micMuted
                      ? 'bg-[var(--text-muted)]/35'
                      : liveMicClip
                      ? 'bg-[var(--status-error)]'
                      : 'bg-[var(--status-success)]'
                  }`}
                  style={{ width: `${micMuted || isPaused ? 0 : Math.round(liveMicLevel * 100)}%` }}
                />
              </div>
              <p className="text-xs text-[var(--text-muted)] text-center">
                No dummy video file is generated — saves directly as pure audio.
              </p>
            </div>
          ) : (
            <div className="relative aspect-video max-h-[46dvh] sm:max-h-[58dvh] w-full bg-black flex items-center justify-center">
              <video
                ref={previewScreenRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-contain ${mirrorActiveCam ? '-scale-x-100' : ''}`}
              />
              {captureMode === 'screen' && hasWebcamTrack && !hudCamHidden && (
                <video
                  ref={previewCamRef}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute bottom-3 right-3 w-20 h-20 sm:w-32 sm:h-32 rounded-full object-cover border border-white/40 ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              )}
            </div>
          )}

          {/* Live storage & mic bar during recording */}
          {finalizationStage === 'idle' && (
            <div className="px-3 sm:px-4 py-1.5 border-t border-[var(--divider-subtle)] bg-[var(--bg-chrome)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                {hasLiveMic ? (
                  <span className="inline-flex items-center gap-1.5" data-testid="hud-mic-status">
                    {micMuted ? (
                      <MicOff className="w-3 h-3 text-[var(--status-warning-text)]" />
                    ) : (
                      <Mic className="w-3 h-3 text-[var(--status-success-text)]" />
                    )}
                    <span>{micMuted ? 'Mic muted' : liveMicClip ? 'Mic clipping' : 'Mic active'}</span>
                    {!micMuted && (
                      <span className="inline-block w-14 h-1.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                        <span
                          className={`block h-full transition-all duration-75 ${
                            liveMicClip ? 'bg-[var(--status-error)]' : 'bg-[var(--status-success)]'
                          }`}
                          style={{ width: `${isPaused ? 0 : Math.round(liveMicLevel * 100)}%` }}
                        />
                      </span>
                    )}
                  </span>
                ) : (
                  <span>Mic off</span>
                )}
              </div>
              <span
                data-testid="recording-storage-progress"
                className="font-mono tabular-nums"
                title="Estimated from written recording chunks and browser storage quota; actual disk availability may vary"
              >
                {liveStorageStats.persistedBytes > 0
                  ? `${formatBytesCompact(liveStorageStats.persistedBytes)} saved${
                      liveStorageStats.remainingSec !== null
                        ? ` · Est. ${formatRemainingTime(liveStorageStats.remainingSec)} quota left`
                        : ''
                    }`
                  : 'Persisting chunks locally...'}
              </span>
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

        {/* Active Recording Controls (44px+ primary touch targets on mobile) */}
        {finalizationStage !== 'error' && (
          <div
            data-testid="recording-control-bar"
            className="relative z-30 w-full max-w-4xl sm:w-auto flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
          >
            <div className="flex items-center gap-2 px-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  isPaused
                    ? 'bg-[var(--status-warning)]'
                    : 'bg-[var(--status-recording)] motion-safe:animate-pulse'
                }`}
              />
              <span className="font-mono text-sm font-medium tabular-nums text-[var(--text-primary)] min-w-[46px]">
                {formatClock(elapsedMs)}
              </span>
            </div>

            <div className="h-5 w-px bg-[var(--divider-subtle)]" />

            <button
              type="button"
              data-testid="recording-pause-btn"
              onClick={handleTogglePause}
              disabled={!canPause || isFinalizing}
              title={canPause ? (isPaused ? 'Resume recording' : 'Pause recording') : 'Pause/Resume unavailable on this browser'}
              className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{isPaused ? 'Resume' : 'Pause'}</span>
            </button>

            {hasLiveMic && (
              <button
                type="button"
                data-testid="recording-mute-mic-btn"
                onClick={handleToggleMicMute}
                aria-pressed={micMuted}
                disabled={isFinalizing}
                title={micMuted ? 'Unmute microphone track' : 'Mute microphone track'}
                className={`inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                  micMuted
                    ? 'bg-[var(--status-warning)]/15 text-[var(--status-warning-text)]'
                    : 'hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{micMuted ? 'Unmute' : 'Mute'}</span>
              </button>
            )}

            {hasWebcamTrack && (
              <button
                type="button"
                data-testid="recording-toggle-cam-btn"
                onClick={handleToggleHudCamera}
                aria-pressed={!hudCamHidden}
                disabled={isFinalizing}
                title={hudCamHidden ? 'Show camera bubble preview & start Studio overlay visible' : 'Hide camera preview bubble (still recorded cleanly)'}
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45"
              >
                {hudCamHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span className="hidden min-[400px]:inline">{hudCamHidden ? 'Cam Hidden' : 'Cam Bubble'}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="recording-restart-btn"
              onClick={() => void handleRestartRecording()}
              disabled={isFinalizing}
              className={`inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                confirmRestartPending
                  ? 'bg-[var(--status-warning)]/20 text-[var(--status-warning-text)] border border-[var(--status-warning)]/40'
                  : 'hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{confirmRestartPending ? 'Confirm Discard?' : 'Restart'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTeleprompter((v) => !v)}
              aria-pressed={showTeleprompter}
              disabled={isFinalizing}
              className={`inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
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
                disabled={isFinalizing}
                onClick={() => {
                  const session = sessionRef.current;
                  if (!session) return;
                  const marker = session.addBookmark();
                  setBookmarkCount(session.getBookmarkCount());
                  addToast(`Bookmarked ${(marker.timeMs / 1000).toFixed(1)}s`, 'info');
                }}
                title="Drop chapter bookmark at current time (M)"
                className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer disabled:opacity-45"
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
              className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-4 rounded-[var(--radius-xs)] bg-[var(--status-recording)] hover:bg-[#BE123C] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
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
        )}

        {showTeleprompter && (
          <Suspense fallback={null}>
            <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
          </Suspense>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {isFinalizing
            ? finalizationLabel
            : micMuted
            ? 'Microphone muted.'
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
    workflowMode === 'screen-cam'
      ? isPreparing
        ? 'Preparing...'
        : 'Select Screen & Record'
      : captureMode === 'screen'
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

  const handleSwitchWorkflow = (next: RecordingWorkflowMode) => {
    setWorkflowMode(next);
    setActivePresetId('');
    if (next === 'screen-cam') {
      setCaptureWebcam(true);
      setCaptureMic(true);
    } else if (next === 'screen') {
      setCaptureWebcam(false);
    } else if (next === 'camera') {
      setCaptureWebcam(true);
    } else if (next === 'audio') {
      setCaptureMic(true);
    }
    setCameraPreviewEnabled(false);
    setMicTestEnabled(false);
    setCamErrorMsg(null);
    setMicErrorMsg(null);
  };

  const handleBackToLanding = async () => {
    captureAbortRef.current = true;
    setIsPreparing(false);
    setCountdown(null);
    const pendingSession = sessionRef.current;
    sessionRef.current = null;
    if (pendingSession) {
      await pendingSession.discardAndCleanup().catch(() => {});
    }
    if (audioSessionRef.current) {
      audioSessionRef.current.discard();
      audioSessionRef.current = null;
    }
    desktopBridgeClient.cancelCapture();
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
      : micNoSignal
      ? 'No audio signal detected — check mic mute or device'
      : micReady
      ? 'Listening — speak to verify level'
      : 'Checking microphone...';

  const modeDescription =
    captureMode === 'screen'
      ? captureWebcam
        ? 'Choose a tab, window or screen when you press Record. Your camera is saved on a separate track.'
        : 'When you press Record, choose a tab, window or entire screen to share.'
      : captureMode === 'camera'
        ? 'Record from your selected camera. Turn on the microphone to include your voice.'
        : 'Record your microphone as an audio track. Your screen and camera stay off.';

  const parsedQuality = parseRecordingQualityPreset(qualityPreset);
  const allPresets = [...BUILTIN_RECORDING_PRESETS, ...customPresets];

  // Setup View
  return (
    <div data-theme={theme} className="framely-surface setup-view min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-2.5 sm:p-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <section
        aria-labelledby="recording-setup-title"
        className="w-full max-w-[54rem] rounded-[var(--radius-media)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-x-clip shadow-[var(--shadow-dialog)]"
      >
        <div className="px-3 sm:px-6 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-chrome)]">
          <button
            type="button"
            data-testid="recording-setup-back"
            onClick={() => void handleBackToLanding()}
            className="min-h-11 sm:min-h-9 px-2 inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <BrandLockup variant="compact" height={22} theme={theme} />
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              data-testid="setup-storage-badge"
              title="Browser storage estimate and eviction durability"
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] tabular-nums"
            >
              <HardDrive className="w-3 h-3 text-[var(--text-muted)]" />
              {storageMeta.freeBytes !== null ? `${formatBytesCompact(storageMeta.freeBytes)} free` : 'Local IDB'}
              {' · '}
              {storageMeta.persistence === 'persistent' ? 'Persistent' : storageMeta.persistence === 'best-effort' ? 'Best-effort' : 'Browser-managed'}
            </span>
            <button
              type="button"
              onClick={() => setShowTeleprompter((v) => !v)}
              aria-pressed={showTeleprompter}
              aria-label="Teleprompter"
              className={`min-h-10 sm:min-h-9 inline-flex items-center gap-1.5 px-2.5 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                showTeleprompter
                  ? 'bg-[var(--action-primary)]/20 border-[var(--action-primary)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              <span className="hidden min-[380px]:inline">Teleprompter</span>
            </button>
          </div>
        </div>
        {showTeleprompter && (
          <Suspense fallback={null}>
            <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
          </Suspense>
        )}

        <div className="setup-body p-4 sm:p-7 space-y-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1
                  id="recording-setup-title"
                  className="text-[22px] sm:text-[32px] tracking-[-0.04em] leading-tight font-medium"
                >
                  Set up your recording
                </h1>
                <p className="mt-1 text-xs sm:text-[13px] text-[var(--text-secondary)]">
                  {modeDescription}
                </p>
              </div>
            </div>

            {/* 4-Mode Workflow Switcher */}
            <div
              role="group"
              aria-label="Recording mode"
              className="source-modes grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs w-full"
            >
              <button
                type="button"
                data-testid="capture-mode-screen"
                aria-pressed={workflowMode === 'screen'}
                onClick={() => handleSwitchWorkflow('screen')}
                className={`min-h-10 sm:min-h-9 px-2.5 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  workflowMode === 'screen'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5 shrink-0" />
                <span>Screen</span>
              </button>
              <button
                type="button"
                data-testid="capture-mode-screen-cam"
                aria-pressed={workflowMode === 'screen-cam'}
                disabled={!capabilities.canRecordScreenAndCamera}
                onClick={() => handleSwitchWorkflow('screen-cam')}
                className={`min-h-10 sm:min-h-9 px-2.5 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  workflowMode === 'screen-cam'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <MonitorUp className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Screen + Cam</span>
              </button>
              <button
                type="button"
                data-testid="capture-mode-camera"
                aria-pressed={workflowMode === 'camera'}
                disabled={!capabilities.canRecordCamera}
                onClick={() => handleSwitchWorkflow('camera')}
                className={`min-h-10 sm:min-h-9 px-2.5 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  workflowMode === 'camera'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>Camera</span>
              </button>
              <button
                type="button"
                data-testid="capture-mode-audio"
                aria-pressed={workflowMode === 'audio'}
                disabled={!capabilities.canRecordMicrophone}
                onClick={() => handleSwitchWorkflow('audio')}
                className={`min-h-10 sm:min-h-9 px-2.5 rounded-[var(--radius-sm)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  workflowMode === 'audio'
                    ? 'bg-[var(--bg-selected)] border border-[var(--brand-periwinkle)]/50 text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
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
              {capabilities.likelyMobileDevice && (
                <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-[var(--text-muted)]">
                  {capabilities.mobilePlatform === 'ios' ? (
                    <>
                      <li>Open iOS Control Center and record your screen to Photos or Files.</li>
                      <li>Import the MP4 or MOV file into Framely Studio below.</li>
                      <li>Or switch to Camera / Voice above to record directly in {capabilities.isStandalonePwa ? 'the Framely app' : 'Safari'}.</li>
                    </>
                  ) : (
                    <>
                      <li>Swipe down Quick Settings on Android and tap Screen record.</li>
                      <li>Tap Import Screen Recording below to cut, caption, zoom, and export locally.</li>
                      <li>Or use Camera / Voice above — note browsers pause web capture if switched to the background.</li>
                    </>
                  )}
                </ol>
              )}
              <div className="flex flex-wrap gap-2 pt-0.5">
                {capabilities.canRecordCamera && (
                  <Button size="sm" variant="primary" className="min-h-11 sm:min-h-8" onClick={() => handleSwitchWorkflow('camera')}>
                    Switch to Camera Recording
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11 sm:min-h-8"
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
                <Button
                  size="sm"
                  variant="primary"
                  data-testid="open-voice-in-studio-btn"
                  loading={isOpeningVoiceStudio}
                  onClick={() => void handleOpenVoiceInStudio()}
                >
                  Open in Studio
                </Button>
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
                    <Button size="sm" variant="secondary" disabled={isOpeningVoiceStudio} onClick={() => void handleAttachVoiceoverToProject()}>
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
              <div className="camera-preview min-h-40 sm:min-h-48 rounded-[var(--radius-md)] bg-[var(--bg-stage)] border border-[var(--border-subtle)] overflow-hidden flex items-center justify-center relative">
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
                        ? 'Previewing your camera also turns on the overlay.'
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
                          if (captureMode === 'screen') {
                            setCaptureWebcam(true);
                            setWorkflowMode('screen-cam');
                          }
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
                              setWorkflowMode('screen-cam');
                            }
                            setCameraPreviewEnabled(true);
                          }}
                          className="mt-1 min-h-10 sm:min-h-9 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] text-xs font-medium text-[var(--text-primary)] cursor-pointer transition-colors"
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

            <div className="devices rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 space-y-3">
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
                              setWorkflowMode(next ? 'screen-cam' : 'screen');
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
          <div className="flex flex-wrap items-stretch gap-2.5 pt-2 border-t border-[var(--divider-subtle)] text-xs">
            {captureMode === 'screen' && (
              <label
                title="Browser-dependent: Chrome/Edge can capture tab/system audio if enabled in the share picker; macOS/Firefox may omit system audio"
                className="flex-1 min-w-[148px] flex items-center justify-between gap-2 min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer"
              >
                <span className="text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap">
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
            {(captureMode === 'audio' || captureMic) && (
              <>
                <label className="flex-1 min-w-[140px] flex items-center justify-between gap-2 min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                  <span className="text-[var(--text-primary)] whitespace-nowrap">Echo Cancel</span>
                  <input
                    type="checkbox"
                    checked={echoCancellation}
                    onChange={(e) => setEchoCancellation(e.target.checked)}
                    className="accent-[var(--action-primary)]"
                  />
                </label>
                <label className="flex-1 min-w-[148px] flex items-center justify-between gap-2 min-h-10 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] cursor-pointer">
                  <span className="text-[var(--text-primary)] whitespace-nowrap">Noise Suppress</span>
                  <input
                    type="checkbox"
                    checked={noiseSuppression}
                    onChange={(e) => setNoiseSuppression(e.target.checked)}
                    className="accent-[var(--action-primary)]"
                  />
                </label>
              </>
            )}

            {captureMode !== 'audio' && (
              <div
                title="Target resolution & frame rate requested from the browser. Hardware & display picker determine the actual negotiated capture stream."
                className="flex-1 min-w-[172px] flex items-center justify-between gap-2 min-h-10 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
              >
                <span className="text-[var(--text-secondary)] shrink-0">Target</span>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Target capture quality"
                    data-testid="capture-resolution-select"
                    value={parsedQuality.resolution}
                    onChange={(e) => {
                      const nextRes = e.target.value;
                      setQualityPreset(`${nextRes}${parsedQuality.fps}` as RecordingQualityPreset);
                    }}
                    className="bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none cursor-pointer"
                  >
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                    <option value="1440p">1440p</option>
                    <option value="2160p">4K</option>
                  </select>
                  <span className="text-[var(--text-muted)]">·</span>
                  <select
                    aria-label="Target capture frame rate"
                    data-testid="capture-fps-select"
                    value={String(parsedQuality.fps)}
                    onChange={(e) => {
                      const nextFps = e.target.value;
                      setQualityPreset(`${parsedQuality.resolution}${nextFps}` as RecordingQualityPreset);
                    }}
                    className="bg-transparent text-xs font-mono text-[var(--text-primary)] focus:outline-none cursor-pointer"
                  >
                    <option value="30">30fps</option>
                    <option value="60">60fps</option>
                  </select>
                </div>
              </div>
            )}

            <div
              role="group"
              aria-label="Countdown timer"
              className="w-full sm:w-auto shrink-0 flex items-center justify-between gap-2 min-h-10 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
            >
              <span className="text-[var(--text-secondary)] shrink-0">Countdown</span>
              <div className="flex items-center gap-1">
                {([0, 3, 5, 10] as CountdownSeconds[]).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`countdown-opt-${sec}`}
                    aria-pressed={countdownSetting === sec}
                    onClick={() => handleSelectCountdown(sec)}
                    className={`min-h-8 sm:min-h-7 px-2 py-1 rounded-[var(--radius-xs)] text-[11px] font-medium cursor-pointer transition-colors ${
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

          {/* Local Recording Presets Bar (never auto-enables hardware permissions) */}
          <div
            data-testid="recording-presets-bar"
            className="rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3 py-2 space-y-2 text-xs"
          >
            <div className="flex flex-col min-[460px]:flex-row min-[460px]:items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <select
                  aria-label="Recording preset"
                  data-testid="recording-preset-select"
                  value={activePresetId}
                  onChange={(e) => {
                    const found = allPresets.find((p) => p.id === e.target.value);
                    if (found) handleApplyPreset(found);
                  }}
                  className="h-9 sm:h-8 flex-1 min-w-0 sm:max-w-[240px] rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-focus)]"
                >
                  <option value="">Choose preset…</option>
                  {BUILTIN_RECORDING_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  {customPresets.length > 0 && (
                    <optgroup label="Your saved presets">
                      {customPresets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {activePresetId && (
                  <span className="hidden md:inline text-[11px] text-[var(--text-muted)] truncate">
                    {allPresets.find((p) => p.id === activePresetId)?.description}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="toggle-preset-manager-btn"
                  aria-expanded={showPresetDrawer}
                  onClick={() => setShowPresetDrawer((v) => !v)}
                  className="min-h-8 px-2.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showPresetDrawer ? 'Done' : 'Save / Manage'}
                </button>
                <button
                  type="button"
                  data-testid="reset-recording-prefs-btn"
                  onClick={handleResetRecordingSetup}
                  title="Reset recording mode, device selections, quality & countdown to defaults"
                  className="min-h-8 px-2 rounded-[var(--radius-xs)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>

            {showPresetDrawer && (
              <div
                data-testid="preset-manager-panel"
                className="pt-2 border-t border-[var(--divider-subtle)] space-y-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="New preset name"
                    data-testid="new-preset-name-input"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Preset name (e.g. Sprint Demo)..."
                    className="h-8 flex-1 min-w-[140px] rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-2 text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    data-testid="save-custom-preset-btn"
                    onClick={() => {
                      const next = saveCustomRecordingPreset(
                        newPresetName || 'My Recording Setup',
                        {
                          workflowMode,
                          qualityPreset,
                          countdown: countdownSetting,
                          captureWebcam,
                          captureMic,
                          captureSystemAudio,
                          echoCancellation,
                          noiseSuppression,
                          webcamDeviceId: '',
                          micDeviceId: '',
                          facingMode,
                          preferredAspectRatio,
                        }
                      );
                      setCustomPresets(next);
                      setNewPresetName('');
                      if (next[0]) setActivePresetId(next[0].id);
                      addToast('Recording preset saved locally.', 'success');
                    }}
                    className="min-h-8 px-3 rounded-[var(--radius-xs)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Save Current
                  </button>
                </div>

                {customPresets.length > 0 && (
                  <ul className="space-y-1 max-h-36 overflow-y-auto">
                    {customPresets.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                      >
                        {editingPresetId === p.id ? (
                          <div className="flex items-center gap-1 flex-1 min-w-0">
                            <input
                              type="text"
                              aria-label="Rename preset"
                              value={editingPresetName}
                              onChange={(e) => setEditingPresetName(e.target.value)}
                              className="h-7 flex-1 min-w-0 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-focus)] px-1.5 text-xs text-[var(--text-primary)]"
                            />
                            <button
                              type="button"
                              aria-label="Confirm rename"
                              onClick={() => {
                                setCustomPresets(renameCustomRecordingPreset(p.id, editingPresetName));
                                setEditingPresetId(null);
                              }}
                              className="min-h-7 px-2 rounded-[var(--radius-xs)] bg-[var(--action-primary)] text-white text-[11px] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(p)}
                              className="text-left flex-1 min-w-0 truncate text-[var(--text-primary)] hover:text-[var(--text-accent)] cursor-pointer"
                            >
                              <span className="font-medium">{p.name}</span>{' '}
                              <span className="text-[10px] text-[var(--text-muted)]">({p.description})</span>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPresetId(p.id);
                                  setEditingPresetName(p.name);
                                }}
                                className="px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                aria-label={`Duplicate ${p.name}`}
                                onClick={() => setCustomPresets(duplicateCustomRecordingPreset(p.id))}
                                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${p.name}`}
                                onClick={() => {
                                  setCustomPresets(deleteCustomRecordingPreset(p.id));
                                  if (activePresetId === p.id) setActivePresetId('');
                                }}
                                className="p-1 text-[var(--status-error-text)] hover:opacity-80 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Keep Record reachable while scrolling device settings. */}
        <div className="setup-actions">
          <div className="flex flex-wrap items-center gap-2 pb-2 sm:pb-0">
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
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#596FC9]/15 border border-[#596FC9]/40 text-[var(--text-accent)] text-xs">
                    <MonitorSmartphone className="w-3.5 h-3.5 text-[#8FA2F2]" />
                    Desktop Bridge Paired
                  </span>
                )}
              </>
            )}
            {captureMode === 'camera' && (
              <span className="text-xs text-[var(--text-muted)]">
                Your camera recording stays on this device.
              </span>
            )}
          </div>
          <div className="record-submit">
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
              className="w-full sm:w-auto min-h-11"
            >
              <span>{startBtnLabel}</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
