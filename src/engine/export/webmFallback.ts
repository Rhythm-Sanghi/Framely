import { getEditedDurationMs } from '../../store/useProjectStore';
import type { ExportSettings, Project } from '../../types/project';
import { projectExpectsAudio, renderDeterministicExportAudio } from '../audio/audioProcessor';
import { pickSupportedMimeType } from '../capture/captureEngine';
import { renderFrame } from '../compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../compositor/timelineMath';
import { disposeCameraSegmenter, processWebcamFrame } from '../vision/cameraSegmenter';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import { loadExportMediaAssets, type LoadedExportMediaAssets } from './exportMediaAssets';
import { sanitizeExportFilename } from './filenameUtils';
import {
  getWebmBitrateForSettings,
  type ExportProgress,
  type ExportResult,
} from './webcodecsExporter';

/**
 * Real-time Canvas.captureStream() + MediaRecorder fallback using the shared compositor
 * and deterministic Web Audio mixer (voice enhance, voiceovers, music bed, click SFX)
 * for full creative parity where WebCodecs H.264 MP4 is unavailable.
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
    settings.resolution,
    project.canvasStyle.customAspectRatio
  );
  const fps = settings.fps;
  const editedDurationMs = Math.max(250, getEditedDurationMs(project.clips));
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * fps));

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    percent: 0,
    elapsedMs: 0,
    etaMs: 0,
  });

  let mediaAssets: LoadedExportMediaAssets | null = null;
  let captureStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let usedSegmentation = false;
  let hasAudioTrack = false;
  let audioOmittedReason: string | undefined;
  const clock = createBackgroundClock();
  const wakeLock = await acquireScreenWakeLock();

  try {
    mediaAssets = await loadExportMediaAssets(project, signal);
    const { videoMap, webcamVideo, customBgImg, brandLogoImg } = mediaAssets;
    const primaryVideo = videoMap.get(project.media.screenBlobId);
    if (!primaryVideo) throw new Error('Source screen recording not found in IndexedDB.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create canvas context.');

    // Render frame 0 before starting MediaRecorder and push frames explicitly via requestFrame()
    // where supported so offscreen/headless exports never emit empty streams.
    renderFrame(
      ctx,
      project,
      0,
      {
        screenVideo: primaryVideo,
        webcamVideo,
        segmentedWebcam: null,
        customBgImage: customBgImg,
        brandLogoImage: brandLogoImg,
      },
      width,
      height
    );

    const manualStream = canvas.captureStream(0);
    const manualTrack = manualStream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;
    let stream: MediaStream;
    let requestVideoFrame: (() => void) | null = null;
    if (manualTrack && typeof manualTrack.requestFrame === 'function') {
      stream = manualStream;
      requestVideoFrame = () => manualTrack.requestFrame?.();
    } else {
      manualStream.getTracks().forEach((t) => t.stop());
      stream = canvas.captureStream(fps);
    }

    // Mix full studio audio (Voice Enhance, Noise Gate, Auto-Level, Voiceovers, Ducked Music, Click SFX)
    if (projectExpectsAudio(project)) {
      if (typeof AudioContext === 'undefined') {
        audioOmittedReason = 'Web Audio API is unavailable in this browser.';
        if (!settings.allowSilentFallback) {
          throw new Error(
            'Cannot mix WebM audio because Web Audio API is unavailable. Enable silent export or use a desktop browser.'
          );
        }
      } else {
        try {
          const targetRate = 48000;
          const mixed = await renderDeterministicExportAudio(project);
          if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
          if (mixed && mixed.totalSamples > 0) {
            audioCtx = new AudioContext({ sampleRate: targetRate });
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }
            const buf = audioCtx.createBuffer(2, mixed.totalSamples, targetRate);
            buf.copyToChannel(new Float32Array(mixed.left), 0);
            buf.copyToChannel(new Float32Array(mixed.right), 1);
            audioSource = audioCtx.createBufferSource();
            audioSource.buffer = buf;
            const destNode = audioCtx.createMediaStreamDestination();
            audioSource.connect(destNode);
            for (const audioTrack of destNode.stream.getAudioTracks()) {
              stream.addTrack(audioTrack);
              hasAudioTrack = true;
            }
          }
        } catch (audioErr) {
          if (audioErr instanceof DOMException && audioErr.name === 'AbortError') throw audioErr;
          audioOmittedReason =
            audioErr instanceof Error
              ? audioErr.message
              : 'Audio mixing failed during WebM export.';
          if (!settings.allowSilentFallback) {
            throw new Error(`WebM audio mixing failed: ${audioOmittedReason}`);
          }
        }
      }
    }

    captureStream = stream;
    const mimeType = pickSupportedMimeType(hasAudioTrack);
    const chunks: Blob[] = [];
    let recorderError: Error | null = null;
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: getWebmBitrateForSettings(settings),
    });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      recorderError ??= new Error('WebM MediaRecorder encountered an encoding error.');
    };

    const donePromise = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    if (audioSource) {
      audioSource.start();
    }
    await primaryVideo.play().catch(() => {});
    if (webcamVideo) await webcamVideo.play().catch(() => {});
    recorder.start();
    requestVideoFrame?.();

    const playbackStartWallMs = performance.now();
    const frameIntervalMs = Math.max(8, Math.round(1000 / fps));
    let activeClipVideo: HTMLVideoElement = primaryVideo;
    let prevClipIndex = 0;
    let outgoingSnapshotCanvas: HTMLCanvasElement | null = null;

    while (true) {
      if (signal.aborted) {
        if (recorder.state !== 'inactive') recorder.stop();
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (recorderError) {
        if (recorder.state !== 'inactive') recorder.stop();
        throw recorderError;
      }

      const timelineMs = Math.max(0, performance.now() - playbackStartWallMs);
      const clampedTimelineMs = Math.min(timelineMs, editedDurationMs);
      const mapping = mapTimelineToSource(project.clips, clampedTimelineMs);
      const nextScreenVideo =
        (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
        primaryVideo;

      if (mapping && mapping.clipIndex !== prevClipIndex) {
        if (mapping.clip.transition === 'crossfade') {
          const sw = activeClipVideo.videoWidth || project.media.width || 1280;
          const sh = activeClipVideo.videoHeight || project.media.height || 720;
          if (!outgoingSnapshotCanvas) {
            outgoingSnapshotCanvas = document.createElement('canvas');
          }
          outgoingSnapshotCanvas.width = sw;
          outgoingSnapshotCanvas.height = sh;
          outgoingSnapshotCanvas.getContext('2d')?.drawImage(activeClipVideo, 0, 0, sw, sh);
        } else {
          outgoingSnapshotCanvas = null;
        }
        prevClipIndex = mapping.clipIndex;
      }

      if (nextScreenVideo !== activeClipVideo) {
        activeClipVideo.pause();
        activeClipVideo = nextScreenVideo;
      }

      if (mapping) {
        const expectedSec = mapping.sourceTimeMs / 1000;
        if (mapping.clip.isFreeze) {
          if (!activeClipVideo.paused) activeClipVideo.pause();
          if (Math.abs(activeClipVideo.currentTime - expectedSec) > 0.04) {
            activeClipVideo.currentTime = expectedSec;
          }
          if (webcamVideo) {
            if (!webcamVideo.paused) webcamVideo.pause();
            if (Math.abs(webcamVideo.currentTime - expectedSec) > 0.04) {
              webcamVideo.currentTime = expectedSec;
            }
          }
        } else {
          if (activeClipVideo.paused) {
            void activeClipVideo.play().catch(() => {});
          }
          activeClipVideo.playbackRate = mapping.speed;
          if (Math.abs(activeClipVideo.currentTime - expectedSec) > 0.14) {
            activeClipVideo.currentTime = expectedSec;
          }
          if (webcamVideo) {
            if (webcamVideo.paused) {
              void webcamVideo.play().catch(() => {});
            }
            webcamVideo.playbackRate = mapping.speed;
            if (Math.abs(webcamVideo.currentTime - expectedSec) > 0.16) {
              webcamVideo.currentTime = expectedSec;
            }
          }
        }
      }

      let segmentedWebcam: CanvasImageSource | null = null;
      if (webcamVideo && project.webcamConfig.enabled && project.webcamConfig.bgMode !== 'original') {
        usedSegmentation = true;
        segmentedWebcam = await processWebcamFrame(webcamVideo, project.webcamConfig);
      }

      renderFrame(
        ctx,
        project,
        clampedTimelineMs,
        {
          screenVideo: activeClipVideo,
          outgoingScreenVideo: outgoingSnapshotCanvas,
          webcamVideo,
          segmentedWebcam,
          customBgImage: customBgImg,
          brandLogoImage: brandLogoImg,
        },
        width,
        height
      );
      requestVideoFrame?.();

      const elapsedMs = performance.now() - startWallMs;
      const pct = Math.min(99, Math.round((clampedTimelineMs / editedDurationMs) * 100));
      onProgress({
        phase: 'encoding',
        currentFrame: Math.min(totalFrames, Math.round((clampedTimelineMs / 1000) * fps)),
        totalFrames,
        percent: pct,
        elapsedMs,
        etaMs: Math.max(0, editedDurationMs - clampedTimelineMs),
        speedMultiplier: elapsedMs > 50 ? Number((clampedTimelineMs / elapsedMs).toFixed(2)) : undefined,
      });

      if (timelineMs >= editedDurationMs) {
        await clock.waitMs(50);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        break;
      }

      await clock.waitMs(frameIntervalMs);
    }

    await donePromise;
    try {
      audioSource?.stop();
    } catch {
      // Ignore already stopped
    }
    videoMap.forEach((v) => v.pause());
    webcamVideo?.pause();

    if (recorderError) {
      throw recorderError;
    }
    const webmBlob = new Blob(chunks, { type: mimeType });
    if (webmBlob.size === 0) {
      throw new Error('WebM export produced an empty video file.');
    }

    return {
      blob: webmBlob,
      filename: sanitizeExportFilename(project.title, 'webm'),
      extension: 'webm',
      durationMs: editedDurationMs,
      elapsedMs: performance.now() - startWallMs,
      hasAudioTrack,
      audioCodec: hasAudioTrack ? 'opus' : undefined,
      audioOmittedReason,
    };
  } finally {
    captureStream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    if (usedSegmentation) {
      disposeCameraSegmenter();
    }
    clock.dispose();
    await wakeLock.release();
    mediaAssets?.dispose();
  }
}
