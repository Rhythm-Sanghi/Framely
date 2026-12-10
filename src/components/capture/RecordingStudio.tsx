import { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  listInputDevices,
  StudioRecorderSession,
  type MediaDeviceOption,
} from '../../engine/capture/captureEngine';
import {
  desktopBridgeClient,
  type DesktopBridgeSnapshot,
} from '../../engine/capture/desktopBridgeClient';
import { acquireScreenWakeLock } from '../../engine/export/exportClock';
import { applySharedPresetToProject } from '../../engine/presets/presetUrlCodec';
import { saveProject } from '../../db/database';
import { usePresetsStore } from '../../store/usePresetsStore';
import { useProjectStore } from '../../store/useProjectStore';
import type { CursorEvent, KeyEvent, TelemetryTrack } from '../../types/telemetry';
import { LowStorageBanner } from '../common/LowStorageBanner';
import { TeleprompterWindow } from './TeleprompterWindow';

function formatClock(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function RecordingStudio() {
  const view = useProjectStore((s) => s.view);
  const setView = useProjectStore((s) => s.setView);
  const setProject = useProjectStore((s) => s.setProject);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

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
  const [captureWebcam, setCaptureWebcam] = useState(true);
  const [webcamDeviceId, setWebcamDeviceId] = useState('');
  const [captureMic, setCaptureMic] = useState(true);
  const [micDeviceId, setMicDeviceId] = useState('');
  const [captureSystemAudio, setCaptureSystemAudio] = useState(true);
  const [echoCancellation, setEchoCancellation] = useState(true);
  const [noiseSuppression, setNoiseSuppression] = useState(true);

  const [micLevel, setMicLevel] = useState(0);
  const [micPeakHold, setMicPeakHold] = useState(0);
  const [micClipping, setMicClipping] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [showTeleprompter, setShowTeleprompter] = useState(false);

  const previewCamRef = useRef<HTMLVideoElement>(null);
  const previewScreenRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<StudioRecorderSession | null>(null);
  const captureAbortRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      captureAbortRef.current = true;
      const activeSession = sessionRef.current;
      if (activeSession) {
        sessionRef.current = null;
        void activeSession.discardAndCleanup();
      }
    };
  }, []);

  // Bridge with Companion Chrome Extension (Manifest V3)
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

  // Keep screen awake & protect against accidental tab close during active recording sessions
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
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (releaseFn) void releaseFn();
    };
  }, [view]);

  // Enumerate devices + live preview streams in setup mode
  useEffect(() => {
    if (view !== 'recording-setup') return;

    let previewCamStream: MediaStream | null = null;
    let previewMicStream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let cancelled = false;

    const describeDeviceError = (kind: 'Camera' | 'Microphone', err: unknown): string => {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return `${kind} permission denied — grant permission in browser settings or record screen without ${kind.toLowerCase()}.`;
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return `No ${kind.toLowerCase()} detected — connect a device or record without it.`;
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return `${kind} is busy in another app — close other apps or continue without it.`;
      }
      return err instanceof Error && err.message
        ? `${kind} unavailable: ${err.message}`
        : `${kind} unavailable.`;
    };

    const refreshDevices = async () => {
      try {
        const updatedDevices = await listInputDevices();
        if (cancelled) return;
        setCameras(updatedDevices.cameras);
        setMicrophones(updatedDevices.microphones);
        if (webcamDeviceId && !updatedDevices.cameras.some((c) => c.deviceId === webcamDeviceId)) {
          setWebcamDeviceId('');
          setDeviceWarning('Selected camera disconnected; switched to default device.');
        }
        if (micDeviceId && !updatedDevices.microphones.some((m) => m.deviceId === micDeviceId)) {
          setMicDeviceId('');
          setDeviceWarning('Selected microphone disconnected; switched to default device.');
        }
      } catch {
        // Ignore device enumeration errors
      }
    };

    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    const setupPreview = async () => {
      try {
        const warnings: string[] = [];
        const initialDevices = await listInputDevices();
        if (cancelled) return;
        setCameras(initialDevices.cameras);
        setMicrophones(initialDevices.microphones);

        if (captureWebcam) {
          try {
            const camStream = await navigator.mediaDevices.getUserMedia({
              video: webcamDeviceId ? { deviceId: { exact: webcamDeviceId } } : true,
              audio: false,
            });
            if (cancelled) {
              camStream.getTracks().forEach((t) => t.stop());
              return;
            }
            previewCamStream = camStream;
            camStream.getVideoTracks()[0]?.addEventListener('ended', () => {
              if (!cancelled) {
                setDeviceWarning('Camera disconnected.');
                void refreshDevices();
              }
            });
            if (previewCamRef.current) {
              previewCamRef.current.srcObject = camStream;
            }
          } catch (err) {
            if (!cancelled) {
              warnings.push(describeDeviceError('Camera', err));
              setCaptureWebcam(false);
            }
          }
        }

        if (captureMic) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: micDeviceId ? { exact: micDeviceId } : undefined,
                echoCancellation,
                noiseSuppression,
              },
              video: false,
            });
            if (cancelled) {
              micStream.getTracks().forEach((t) => t.stop());
              return;
            }
            previewMicStream = micStream;
            micStream.getAudioTracks()[0]?.addEventListener('ended', () => {
              if (!cancelled) {
                setDeviceWarning('Microphone disconnected.');
                void refreshDevices();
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

            const tickMeter = () => {
              if (cancelled) return;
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
                // > -1 dBFS peak clipping
                lastClipAt = now;
              }
              setMicLevel(level);
              setMicPeakHold(peakHold);
              setMicClipping(now - lastClipAt < 1200 && lastClipAt > 0);
              rafId = requestAnimationFrame(tickMeter);
            };
            tickMeter();
          } catch (err) {
            if (!cancelled) {
              warnings.push(describeDeviceError('Microphone', err));
              setCaptureMic(false);
            }
          }
        } else {
          setMicLevel(0);
          setMicPeakHold(0);
          setMicClipping(false);
        }

        if (!cancelled && warnings.length > 0) {
          setDeviceWarning(warnings.join(' '));
        }

        await refreshDevices();
      } catch {
        // Ignore unexpected device enumeration errors
      }
    };

    void setupPreview();

    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      cancelAnimationFrame(rafId);
      if (previewCamRef.current) previewCamRef.current.srcObject = null;
      previewCamStream?.getTracks().forEach((t) => t.stop());
      previewMicStream?.getTracks().forEach((t) => t.stop());
      if (audioCtx) void audioCtx.close().catch(() => {});
    };
  }, [view, captureWebcam, webcamDeviceId, captureMic, micDeviceId, echoCancellation, noiseSuppression]);

  // Update elapsed timer and guard accidental reload/close while recording
  useEffect(() => {
    if (view !== 'recording') return;
    const interval = setInterval(() => {
      if (sessionRef.current) {
        setElapsedMs(sessionRef.current.getElapsedMs());
      }
    }, 100);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [view]);

  // Attach live streams to HUD preview video elements when recording starts
  useEffect(() => {
    if (view !== 'recording' || !sessionRef.current) return;
    if (previewScreenRef.current) {
      previewScreenRef.current.srcObject = sessionRef.current.getScreenStream();
    }
    if (previewCamRef.current && sessionRef.current.getWebcamStream()) {
      previewCamRef.current.srcObject = sessionRef.current.getWebcamStream();
    }
  }, [view]);

  const handleCancelCountdown = async () => {
    captureAbortRef.current = true;
    setCountdown(null);
    setIsPreparing(false);
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) {
      await session.discardAndCleanup();
    }
    addToast('Recording cancelled before start.', 'info');
  };

  const handleBeginCapture = async () => {
    if (isPreparing || countdown !== null || isFinalizing) return;

    captureAbortRef.current = false;
    setIsPreparing(true);
    setDeviceWarning(null);

    const session = new StudioRecorderSession();
    sessionRef.current = session;
    let recordingStarted = false;

    try {
      const { webcamError, micError } = await session.prepareStreams(
        {
          captureWebcam,
          webcamDeviceId: webcamDeviceId || undefined,
          captureMic,
          micDeviceId: micDeviceId || undefined,
          captureSystemAudio,
          echoCancellation,
          noiseSuppression,
        },
        {
          onExternalStop: () => {
            if (!recordingStarted) {
              void handleCancelCountdown();
              addToast('Screen share ended before recording started.', 'info');
              return;
            }
            // User clicked "Stop sharing" in browser bar
            void handleStopRecording();
          },
          onTrackLost: (kind) => {
            addToast(
              kind === 'webcam'
                ? 'Webcam disconnected — continuing screen capture.'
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

      if (webcamError) {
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
      addToast(
        isCancel
          ? 'Screen capture permission was denied or cancelled.'
          : err instanceof Error
          ? err.message
          : 'Unable to start screen capture.',
        isCancel ? 'info' : 'error'
      );
      return;
    }

    setIsPreparing(false);

    // 3-2-1 Countdown
    for (let c = 3; c >= 1; c--) {
      if (captureAbortRef.current || !isMountedRef.current || sessionRef.current !== session) {
        await session.discardAndCleanup();
        if (sessionRef.current === session) sessionRef.current = null;
        setCountdown(null);
        return;
      }
      setCountdown(c);
      await new Promise((r) => setTimeout(r, 850));
    }

    if (captureAbortRef.current || !isMountedRef.current || sessionRef.current !== session) {
      await session.discardAndCleanup();
      if (sessionRef.current === session) sessionRef.current = null;
      setCountdown(null);
      return;
    }
    setCountdown(null);

    recordingStarted = true;
    telemetryRef.current = { source: 'extension', cursorEvents: [], keyEvents: [] };
    window.postMessage({ source: 'ssw-studio', type: 'SSW_START_TELEMETRY' }, '*');
    desktopBridgeClient.startCapture();
    session.startRecording();
    setIsPaused(false);
    setElapsedMs(0);
    setView('recording');
  };

  const handleStopRecording = async () => {
    const session = sessionRef.current;
    if (!session || isFinalizing) return;
    setIsFinalizing(true);
    window.postMessage({ source: 'ssw-studio', type: 'SSW_STOP_TELEMETRY' }, '*');
    const [bridgeTelemetry] = await Promise.all([
      desktopBridgeClient.stopCapture(),
      new Promise((r) => setTimeout(r, 150)),
    ]);
    const finalTelemetry =
      bridgeTelemetry && bridgeTelemetry.cursorEvents.length > 0
        ? bridgeTelemetry
        : telemetryRef.current;

    try {
      let project = await session.stopAndBuildProject(undefined, finalTelemetry);
      const staged = usePresetsStore.getState().stagedSharedPreset;
      if (staged) {
        project = applySharedPresetToProject(project, staged);
        await saveProject(project);
        usePresetsStore.getState().setStagedSharedPreset(null);
      }
      sessionRef.current = null;
      setProject(project);
      setView('editor');
      addToast('Recording saved locally to your studio.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to finalize recording.', 'error');
      setView('landing');
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleRestartRecording = async () => {
    const session = sessionRef.current;
    if (session) {
      await session.discardAndCleanup();
      sessionRef.current = null;
    }
    setView('recording-setup');
    addToast('Recording discarded. Ready to start fresh.', 'info');
  };

  const handleTogglePause = () => {
    const session = sessionRef.current;
    if (!session) return;
    if (isPaused) {
      session.resume();
      setIsPaused(false);
    } else {
      session.pause();
      setIsPaused(true);
    }
  };

  if (countdown !== null) {
    return (
      <div className="fixed inset-0 z-50 bg-[#09090B]/95 backdrop-blur-xl flex flex-col items-center justify-center gap-4">
        <div className="w-28 h-28 rounded-full bg-indigo-500/20 border-2 border-indigo-500 flex items-center justify-center text-5xl font-bold text-white shadow-2xl shadow-indigo-500/30 animate-pulse">
          {countdown}
        </div>
        <p className="text-sm text-zinc-400">Get ready — recording starts momentarily...</p>
        <button
          type="button"
          onClick={() => void handleCancelCountdown()}
          className="px-4 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (view === 'recording') {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6 gap-5">
        <div className="w-full max-w-3xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
              <span
                className={`w-2 h-2 rounded-full ${
                  isPaused ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-recording)] animate-pulse'
                }`}
              />
              {isPaused
                ? 'Recording paused'
                : captureWebcam
                ? 'Recording screen + separate camera track'
                : 'Recording screen'}
            </span>
            <span className="font-mono tabular-nums text-[var(--text-primary)]">{formatClock(elapsedMs)}</span>
          </div>
          <div className="relative aspect-video bg-black flex items-center justify-center">
            <video
              ref={previewScreenRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-contain"
            />
            {captureWebcam && (
              <video
                ref={previewCamRef}
                autoPlay
                muted
                playsInline
                className="absolute bottom-4 right-4 w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border border-white/40 -scale-x-100"
              />
            )}
          </div>
        </div>

        {/* Compact Recording Control Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 px-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isPaused ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-recording)] animate-pulse'
              }`}
            />
            <span className="font-mono text-sm font-medium tabular-nums text-[var(--text-primary)] min-w-[48px]">
              {formatClock(elapsedMs)}
            </span>
          </div>

          <div className="h-5 w-px bg-[var(--divider-subtle)]" />

          <button
            type="button"
            onClick={handleTogglePause}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRestartRecording()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTeleprompter((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--radius-xs)] text-xs font-medium transition-colors cursor-pointer ${
              showTeleprompter
                ? 'bg-[var(--action-primary)]/20 text-[var(--text-primary)] border border-[var(--action-primary)]/45'
                : 'hover:bg-[var(--bg-interactive)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span>Script</span>
          </button>

          <button
            type="button"
            onClick={() => void handleStopRecording()}
            disabled={isFinalizing}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-[var(--radius-xs)] bg-[var(--status-recording)] hover:bg-[#BE123C] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            {isFinalizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
            <span>{isFinalizing ? 'Saving...' : 'Stop & Edit'}</span>
          </button>
        </div>
        <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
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

  // Setup View
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl rounded-[var(--radius-lg)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              captureAbortRef.current = true;
              setView('landing');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h2 className="text-sm font-medium text-[var(--text-primary)]">Studio Capture Setup</h2>
          <button
            type="button"
            onClick={() => setShowTeleprompter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer ${
              showTeleprompter
                ? 'bg-[var(--action-primary)]/20 border-[var(--action-primary)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            <span>Teleprompter</span>
          </button>
        </div>
        <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />

        <div className="p-5 sm:p-6 space-y-5">
          <LowStorageBanner active={view === 'recording-setup'} />

          <div className="rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            Browser capture lets you select a display screen, application window, or individual tab
            when you start recording. Camera and microphone remain editable as separate tracks.
          </div>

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
          {/* Live Camera Preview */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div className="aspect-video rounded-xl bg-zinc-950 border border-[#27272A] overflow-hidden flex items-center justify-center relative">
              {captureWebcam ? (
                <video
                  ref={previewCamRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover -scale-x-100"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-zinc-500">
                  <CameraOff className="w-7 h-7" />
                  <span className="text-xs">Webcam disabled</span>
                </div>
              )}
              <span className="absolute bottom-2 left-2 text-[10px] px-2 py-0.5 rounded-full bg-black/60 text-zinc-300 backdrop-blur-sm">
                Separate editable track
              </span>
            </div>

            <div className="space-y-3">
              {/* Camera Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                    {captureWebcam ? (
                      <Camera className="w-3.5 h-3.5 text-indigo-400" />
                    ) : (
                      <CameraOff className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Webcam Overlay
                  </label>
                  <button
                    onClick={() => setCaptureWebcam((v) => !v)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      captureWebcam
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {captureWebcam ? 'On' : 'Off'}
                  </button>
                </div>
                {captureWebcam && cameras.length > 0 && (
                  <select
                    aria-label="Webcam device"
                    value={webcamDeviceId}
                    onChange={(e) => setWebcamDeviceId(e.target.value)}
                    className="w-full rounded-lg bg-zinc-900 border border-[#27272A] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">Default Camera</option>
                    {cameras.map((c) => (
                      <option key={c.deviceId} value={c.deviceId}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Microphone Selector + Live VU Meter */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                    {captureMic ? (
                      <Mic className="w-3.5 h-3.5 text-indigo-400" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-zinc-500" />
                    )}
                    Microphone
                  </label>
                  <button
                    onClick={() => setCaptureMic((v) => !v)}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      captureMic
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {captureMic ? 'On' : 'Off'}
                  </button>
                </div>
                {captureMic && microphones.length > 0 && (
                  <select
                    aria-label="Microphone device"
                    value={micDeviceId}
                    onChange={(e) => setMicDeviceId(e.target.value)}
                    className="w-full rounded-lg bg-zinc-900 border border-[#27272A] px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">Default Microphone</option>
                    {microphones.map((m) => (
                      <option key={m.deviceId} value={m.deviceId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                )}
                {/* Live Audio VU Meter + Peak Hold + Clipping Warning */}
                <div className="space-y-1">
                  <div className="relative h-2 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        micClipping
                          ? 'bg-[var(--status-error)]'
                          : 'bg-[var(--status-success)]'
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
                  {micClipping && (
                    <div className="text-[10px] font-medium text-rose-400 flex items-center justify-between">
                      <span>Clipping (&gt; -1 dBFS) — lower mic gain slightly</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Audio Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#27272A]">
            <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900/70 border border-zinc-800 cursor-pointer">
              <span className="text-xs text-zinc-300 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-zinc-400" />
                System Audio
              </span>
              <input
                type="checkbox"
                checked={captureSystemAudio}
                onChange={(e) => setCaptureSystemAudio(e.target.checked)}
                className="accent-indigo-500"
              />
            </label>
            <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900/70 border border-zinc-800 cursor-pointer">
              <span className="text-xs text-zinc-300">Echo Cancel</span>
              <input
                type="checkbox"
                checked={echoCancellation}
                onChange={(e) => setEchoCancellation(e.target.checked)}
                className="accent-indigo-500"
              />
            </label>
            <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900/70 border border-zinc-800 cursor-pointer">
              <span className="text-xs text-zinc-300">Noise Suppress</span>
              <input
                type="checkbox"
                checked={noiseSuppression}
                onChange={(e) => setNoiseSuppression(e.target.checked)}
                className="accent-indigo-500"
              />
            </label>
          </div>

          {/* Start CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setExtensionModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                  extensionConnected || bridgeSnap.status === 'connected'
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Puzzle className="w-3.5 h-3.5" />
                {extensionConnected ? 'Cursor Extension Connected (60Hz)' : 'Cursor Companions'}
              </button>

              {bridgeSnap.status === 'connected' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#596FC9]/15 border border-[#596FC9]/40 text-[#DCE3FC] text-xs">
                  <MonitorSmartphone className="w-3.5 h-3.5 text-[#8FA2F2]" />
                  Desktop Bridge Connected
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleBeginCapture()}
              disabled={isPreparing || countdown !== null}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer shrink-0"
            >
              {isPreparing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Monitor className="w-4 h-4" />
              )}
              <span>{isPreparing ? 'Preparing...' : 'Select Screen & Record'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
