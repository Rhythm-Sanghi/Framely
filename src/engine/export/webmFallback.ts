import { loadMediaBlob } from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type { ExportSettings, Project } from '../../types/project';
import { pickSupportedMimeType } from '../capture/captureEngine';
import { renderFrame } from '../compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../compositor/timelineMath';
import { sanitizeExportFilename } from './filenameUtils';
import type { ExportProgress, ExportResult } from './webcodecsExporter';

/**
 * Real-time Canvas.captureStream() + MediaRecorder fallback for browsers without WebCodecs.
 */
export async function exportWithWebmFallback(
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const startWallMs = performance.now();
  const { width, height } = getCanvasDimensions(
    project.canvasStyle.aspectRatio,
    project.media.width,
    project.media.height,
    settings.resolution
  );
  const fps = settings.fps;
  const editedDurationMs = Math.max(250, getEditedDurationMs(project.clips));
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * fps));

  const screenRec = await loadMediaBlob(project.media.screenBlobId);
  if (!screenRec) throw new Error('Source screen recording not found in IndexedDB.');

  const screenUrl = URL.createObjectURL(screenRec.blob);
  const screenVideo = document.createElement('video');
  screenVideo.playsInline = true;
  screenVideo.preload = 'auto';
  screenVideo.src = screenUrl;
  screenVideo.muted = project.audioConfig.muted;
  screenVideo.volume = Math.max(0, Math.min(1, project.audioConfig.volume));

  let webcamUrl: string | null = null;
  let webcamVideo: HTMLVideoElement | null = null;
  let captureStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let hasAudioTrack = false;

  try {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    await new Promise<void>((resolve, reject) => {
      screenVideo.onloadeddata = () => resolve();
      screenVideo.onerror = () => reject(new Error('Failed to load source video.'));
    });
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    if (project.media.webcamBlobId && project.webcamConfig.enabled) {
      const camRec = await loadMediaBlob(project.media.webcamBlobId);
      if (camRec) {
        webcamUrl = URL.createObjectURL(camRec.blob);
        webcamVideo = document.createElement('video');
        webcamVideo.muted = true;
        webcamVideo.playsInline = true;
        webcamVideo.src = webcamUrl;
        await new Promise<void>((resolve) => {
          webcamVideo!.onloadeddata = () => resolve();
          webcamVideo!.onerror = () => resolve();
        });
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create canvas context.');

    const stream = canvas.captureStream(fps);
    if (project.media.hasAudio && !project.audioConfig.muted && typeof AudioContext !== 'undefined') {
      try {
        audioCtx = new AudioContext({ sampleRate: 48000 });
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const sourceNode = audioCtx.createMediaElementSource(screenVideo);
        const destNode = audioCtx.createMediaStreamDestination();
        sourceNode.connect(destNode);
        for (const audioTrack of destNode.stream.getAudioTracks()) {
          stream.addTrack(audioTrack);
          hasAudioTrack = true;
        }
      } catch {
        hasAudioTrack = false;
      }
    }
    captureStream = stream;
    const mimeType = pickSupportedMimeType(hasAudioTrack);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: settings.quality === 'high' ? 10_000_000 : 6_000_000,
    });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(250);
    await screenVideo.play().catch(() => {});
    if (webcamVideo) await webcamVideo.play().catch(() => {});

    let timelineMs = 0;
    let lastNow = performance.now();

    await new Promise<void>((resolve, reject) => {
      const tick = (now: number) => {
        if (signal.aborted) {
          recorder.stop();
          reject(new DOMException('Export cancelled', 'AbortError'));
          return;
        }

        const dt = now - lastNow;
        lastNow = now;
        timelineMs += dt;

        const mapping = mapTimelineToSource(project.clips, timelineMs);
        if (mapping) {
          screenVideo.playbackRate = mapping.speed;
          const expectedSec = mapping.sourceTimeMs / 1000;
          if (Math.abs(screenVideo.currentTime - expectedSec) > 0.14) {
            screenVideo.currentTime = expectedSec;
          }
          if (webcamVideo) {
            webcamVideo.playbackRate = mapping.speed;
            if (Math.abs(webcamVideo.currentTime - expectedSec) > 0.16) {
              webcamVideo.currentTime = expectedSec;
            }
          }
        }

        renderFrame(
          ctx,
          project,
          Math.min(timelineMs, editedDurationMs),
          { screenVideo, webcamVideo },
          width,
          height
        );

        const elapsedMs = now - startWallMs;
        const pct = Math.min(99, Math.round((timelineMs / editedDurationMs) * 100));
        onProgress({
          phase: 'encoding',
          currentFrame: Math.min(totalFrames, Math.round((timelineMs / 1000) * fps)),
          totalFrames,
          percent: pct,
          elapsedMs,
          etaMs: Math.max(0, editedDurationMs - timelineMs),
        });

        if (timelineMs >= editedDurationMs) {
          recorder.stop();
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await donePromise;
    screenVideo.pause();
    webcamVideo?.pause();

    const webmBlob = new Blob(chunks, { type: mimeType });

    return {
      blob: webmBlob,
      filename: sanitizeExportFilename(project.title, 'webm'),
      extension: 'webm',
      durationMs: editedDurationMs,
      elapsedMs: performance.now() - startWallMs,
      hasAudioTrack,
      audioCodec: hasAudioTrack ? 'opus' : undefined,
      audioOmittedReason:
        !hasAudioTrack && project.media.hasAudio && !project.audioConfig.muted
          ? 'Audio capture stream unavailable in MediaRecorder fallback.'
          : undefined,
    };
  } finally {
    captureStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    screenVideo.pause();
    screenVideo.removeAttribute('src');
    screenVideo.load();
    if (webcamVideo) {
      webcamVideo.pause();
      webcamVideo.removeAttribute('src');
      webcamVideo.load();
    }
    URL.revokeObjectURL(screenUrl);
    if (webcamUrl) URL.revokeObjectURL(webcamUrl);
  }
}
