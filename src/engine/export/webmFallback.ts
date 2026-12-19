import type { ExportSettings, Project } from '../../types/project';
import { projectExpectsAudio, renderDeterministicExportAudio } from '../audio/audioProcessor';
import { pickSupportedMimeType } from '../capture/captureEngine';
import { renderFrame } from '../compositor/renderFrame';
import { mapTimelineToSource } from '../compositor/timelineMath';
import { disposeCameraSegmenter, processWebcamFrame } from '../vision/cameraSegmenter';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import {
  applyNonDestructiveExportOverrides,
  resolveExportRange,
  resolveOutputDimensions,
  type ExportDiagnostics,
} from './exportConfig';
import { loadExportMediaAssets, type LoadedExportMediaAssets } from './exportMediaAssets';
import { sanitizeExportFilename } from './filenameUtils';
import { validateCompletedOutput } from './outputValidator';
import {
  getWebmBitrateForSettings,
  type ExportProgress,
  type ExportResult,
} from './webcodecsExporter';

function selectPreferredWebmMime(
  withAudio: boolean,
  preferredCodec: 'auto' | 'vp9' | 'vp8' = 'auto'
): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return pickSupportedMimeType(withAudio);
  }
  const vp9Candidates = withAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9']
    : ['video/webm;codecs=vp9'];
  const vp8Candidates = withAudio
    ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm']
    : ['video/webm;codecs=vp8', 'video/webm'];

  const order =
    preferredCodec === 'vp8'
      ? [...vp8Candidates, ...vp9Candidates]
      : [...vp9Candidates, ...vp8Candidates];

  return order.find((m) => MediaRecorder.isTypeSupported(m)) || pickSupportedMimeType(withAudio);
}

/**
 * Real-time Canvas.captureStream() + MediaRecorder fallback using the shared compositor
 * and deterministic Web Audio mixer (voice enhance, voiceovers, music bed, click SFX)
 * supporting non-destructive aspect overrides, caption toggle, and selected range bounds.
 */
export async function exportWithWebmFallback(
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const startWallMs = performance.now();
  const effectiveProject = applyNonDestructiveExportOverrides(project, settings);
  const { width, height } = resolveOutputDimensions(effectiveProject, settings);
  const fps = settings.fps;
  const resolvedRange = resolveExportRange(effectiveProject, settings.range, fps);
  const rangeStartMs = resolvedRange.startMs;
  const editedDurationMs = resolvedRange.durationMs;
  const totalFrames = Math.max(1, Math.ceil((editedDurationMs / 1000) * fps));

  onProgress({
    phase: 'preparing',
    currentFrame: 0,
    totalFrames,
    percent: 0,
    elapsedMs: 0,
    etaMs: -1,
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
    mediaAssets = await loadExportMediaAssets(effectiveProject, signal);
    const { videoMap, webcamVideo, customBgImg, brandLogoImg } = mediaAssets;
    const primaryVideo = videoMap.get(effectiveProject.media.screenBlobId) ?? null;
    if (!primaryVideo && effectiveProject.media.captureSource !== 'audio') {
      throw new Error('Source screen recording not found in IndexedDB.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create canvas context.');

    const startMapping = mapTimelineToSource(effectiveProject.clips, rangeStartMs);
    let activeClipVideo: HTMLVideoElement | null =
      (startMapping?.clip.sourceBlobId ? videoMap.get(startMapping.clip.sourceBlobId) : null) ??
      primaryVideo;
    // captureStream may publish the canvas immediately. Decode the selected
    // source frame before drawing anything, including the webcam layer.
    if (startMapping) {
      const startSec = startMapping.sourceTimeMs / 1000;
      await Promise.all([activeClipVideo, webcamVideo].map(async (video) => {
        if (!video) return;
        if (Math.abs(video.currentTime - startSec) > 0.001) video.currentTime = startSec;
        const deadline = performance.now() + 5000;
        while (video.seeking || video.readyState < 2) {
          signal.throwIfAborted();
          if (video.error || performance.now() >= deadline) {
            throw new Error('Could not decode the first frame of the selected WebM range.');
          }
          await clock.waitMs(10);
        }
      }));
    }
    signal.throwIfAborted();
    renderFrame(
      ctx,
      effectiveProject,
      rangeStartMs,
      {
        screenVideo: activeClipVideo,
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

    captureStream = stream;

    // Mix studio audio across exact selected range
    if (projectExpectsAudio(effectiveProject)) {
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
          const mixed = await renderDeterministicExportAudio(effectiveProject, {
            range:
              resolvedRange.mode === 'full'
                ? undefined
                : { startMs: resolvedRange.startMs, endMs: resolvedRange.endMs },
          });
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

    const mimeType = selectPreferredWebmMime(hasAudioTrack, settings.preferredWebmCodec ?? 'auto');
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

    signal.throwIfAborted();
    recorder.start();
    audioSource?.start();
    requestVideoFrame?.();

    const playbackStartWallMs = performance.now();
    const frameIntervalMs = Math.max(8, Math.round(1000 / fps));
    let prevClipIndex = startMapping ? startMapping.clipIndex : 0;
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

      const localElapsedMs = Math.max(0, performance.now() - playbackStartWallMs);
      const clampedLocalMs = Math.min(localElapsedMs, editedDurationMs);
      const timelineMs = rangeStartMs + clampedLocalMs;
      const mapping = mapTimelineToSource(effectiveProject.clips, timelineMs);
      const nextScreenVideo =
        (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
        primaryVideo;

      if (mapping && mapping.clipIndex !== prevClipIndex) {
        if (mapping.clip.transition === 'crossfade' && activeClipVideo) {
          const sw = activeClipVideo.videoWidth || effectiveProject.media.width || 1280;
          const sh = activeClipVideo.videoHeight || effectiveProject.media.height || 720;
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
        activeClipVideo?.pause();
        activeClipVideo = nextScreenVideo;
      }

      if (mapping && activeClipVideo) {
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
      if (
        webcamVideo &&
        effectiveProject.webcamConfig.enabled &&
        effectiveProject.webcamConfig.bgMode !== 'original'
      ) {
        usedSegmentation = true;
        segmentedWebcam = await processWebcamFrame(webcamVideo, effectiveProject.webcamConfig);
      }

      renderFrame(
        ctx,
        effectiveProject,
        timelineMs,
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
      const pct = Math.min(95, Math.round((clampedLocalMs / editedDurationMs) * 95));
      onProgress({
        phase: 'encoding',
        currentFrame: Math.min(totalFrames, Math.round((clampedLocalMs / 1000) * fps)),
        totalFrames,
        percent: pct,
        elapsedMs,
        etaMs: Math.max(0, editedDurationMs - clampedLocalMs),
        speedMultiplier: elapsedMs > 120 ? Number((clampedLocalMs / elapsedMs).toFixed(2)) : undefined,
      });

      if (localElapsedMs >= editedDurationMs) {
        await clock.waitMs(50);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        break;
      }

      await clock.waitMs(frameIntervalMs);
    }

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      percent: 97,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });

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

    onProgress({
      phase: 'validating',
      currentFrame: totalFrames,
      totalFrames,
      percent: 99,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });
    const validation = await validateCompletedOutput(webmBlob, 'webm');
    if (validation.status === 'invalid') {
      throw new Error(validation.note);
    }

    const finalElapsed = performance.now() - startWallMs;
    const videoCodecLabel = mimeType.includes('vp8') ? 'vp8' : 'vp9';
    const diagnostics: ExportDiagnostics = {
      encoderLabel: `MediaRecorder WebM (${videoCodecLabel.toUpperCase()}${hasAudioTrack ? ' + Opus' : ''})`,
      encoderPath: 'mediarecorder-webm',
      videoCodec: videoCodecLabel,
      audioCodec: hasAudioTrack ? 'opus' : undefined,
      width,
      height,
      fps,
      hardwareAccelerationRequested: false,
      hardwareAccelerationConfirmed: false,
      softwareFallbackUsed: false,
      speedMultiplier: Number(((editedDurationMs / 1000) / Math.max(0.05, finalElapsed / 1000)).toFixed(2)),
      exportDurationMs: finalElapsed,
      warningNotes: [
        'Realtime MediaRecorder capture (~1x duration).',
        ...(audioOmittedReason ? [audioOmittedReason] : []),
      ],
    };

    return {
      blob: webmBlob,
      filename: sanitizeExportFilename(settings.outputFilename?.trim() || project.title, 'webm'),
      extension: 'webm',
      durationMs: editedDurationMs,
      elapsedMs: finalElapsed,
      width,
      height,
      fps,
      hasAudioTrack,
      audioCodec: hasAudioTrack ? 'opus' : undefined,
      audioOmittedReason,
      diagnostics,
      validation,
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
