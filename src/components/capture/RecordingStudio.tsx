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

  // Update elapsed timer while recording
  useEffect(() => {
    if (view !== 'recording') return;
    const interval = setInterval(() => {
      if (sessionRef.current) {
        setElapsedMs(sessionRef.current.getElapsedMs());
      }
    }, 100);
    return () => clearInterval(interval);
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
      addToast('Recording saved locally to your studio!', 'success');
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
      <div className="min-h-screen bg-[#09090B] flex flex-col items-center justify-center p-6 gap-6">
        <div className="w-full max-w-3xl rounded-2xl bg-[#18181B] border border-[#27272A] overflow-hidden shadow-2xl">
          <div className="px-4 py-2.5 border-b border-[#27272A] flex items-center justify-between text-xs text-zinc-400">
            <span className="inline-flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isPaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                }`}
              />
              {isPaused ? 'Paused' : 'Recording Live Screen + Separate Webcam'}
            </span>
            <span className="font-mono text-zinc-200">{formatClock(elapsedMs)}</span>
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
                className="absolute bottom-4 right-4 w-32 h-32 rounded-full object-cover border-2 border-white/30 shadow-xl -scale-x-100"
              />
            )}
          </div>
        </div>

        {/* Floating Recording HUD Pill */}
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#18181B] border border-[#27272A] shadow-2xl">
          <div className="flex items-center gap-2 px-2.5">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isPaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
              }`}
            />
            <span className="font-mono text-sm font-medium text-zinc-100 min-w-[48px]">
              {formatClock(elapsedMs)}
            </span>
          </div>

          <div className="h-5 w-px bg-zinc-800" />

          <button
            onClick={handleTogglePause}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full hover:bg-zinc-800 text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {isPaused ? 'Resume' : 'Pause'}
          </button>

          <button
            onClick={() => void handleRestartRecording()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart
          </button>

          <button
            onClick={() => setShowTeleprompter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
              showTeleprompter ? 'bg-indigo-500/25 text-indigo-200' : 'hover:bg-zinc-800 text-zinc-300'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            Script
          </button>

          <button
            onClick={() => void handleStopRecording()}
            disabled={isFinalizing}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {isFinalizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
            {isFinalizing ? 'Saving...' : 'Stop & Edit'}
          </button>
        </div>
        <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />
      </div>
    );
  }

  // Setup View
  return (
    <div className="min-h-screen bg-[#09090B] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-2xl rounded-2xl bg-[#18181B] border border-[#27272A] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#27272A] flex items-center justify-between">
          <button
            onClick={() => {
              captureAbortRef.current = true;
              setView('landing');
            }}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <h2 className="text-sm font-semibold text-zinc-100">Studio Capture Setup</h2>
          <button
            onClick={() => setShowTeleprompter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer ${
              showTeleprompter
                ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            Teleprompter
          </button>
        </div>
        <TeleprompterWindow open={showTeleprompter} onClose={() => setShowTeleprompter(false)} />

        <div className="p-6 space-y-6">
          <LowStorageBanner active={view === 'recording-setup'} />
          {deviceWarning && (
            <div
              role="status"
              className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-200"
            >
              <span>{deviceWarning}</span>
              <button
                type="button"
                onClick={() => setDeviceWarning(null)}
                className="text-amber-300 hover:text-white underline text-[11px] shrink-0 cursor-pointer"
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
                  <div className="relative h-2 rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        micClipping
                          ? 'bg-gradient-to-r from-amber-500 via-rose-500 to-red-500'
                          : 'bg-gradient-to-r from-emerald-500 via-indigo-500 to-violet-500'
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
              onClick={() => void handleBeginCapture()}
              disabled={isPreparing || countdown !== null}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:opacity-60 text-white text-sm font-medium shadow-lg shadow-[#596FC9]/20 transition-all cursor-pointer shrink-0"
            >
              {isPreparing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Monitor className="w-4 h-4" />
              )}
              {isPreparing ? 'Preparing...' : 'Select Screen & Record'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
