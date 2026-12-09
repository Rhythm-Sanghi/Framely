import {
  ArrayBufferTarget,
  FileSystemWritableFileStreamTarget,
  Muxer,
  StreamTarget,
} from 'mp4-muxer';
import { loadMediaBlob } from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type { ExportFps, ExportResolution, ExportSettings, Project } from '../../types/project';
import { projectExpectsAudio, renderDeterministicExportAudio } from '../audio/audioProcessor';
import { renderFrame } from '../compositor/renderFrame';
import { getCanvasDimensions, mapTimelineToSource } from '../compositor/timelineMath';
import { disposeCameraSegmenter, processWebcamFrame } from '../vision/cameraSegmenter';
import { acquireScreenWakeLock, createBackgroundClock } from './exportClock';
import { findSupportedMp4AudioCodec, type Mp4AudioCodecSupport } from './audioCodecSupport';
export { findSupportedMp4AudioCodec, type Mp4AudioCodecSupport };
import { sanitizeExportFilename } from './filenameUtils';

export interface ExportProgress {
  phase: 'preparing' | 'encoding' | 'audio' | 'muxing';
  currentFrame: number;
  totalFrames: number;
  percent: number;
  elapsedMs: number;
  etaMs: number;
  speedMultiplier?: number;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  extension: 'mp4' | 'webm';
  durationMs: number;
  elapsedMs: number;
  streamedToDisk?: boolean;
  hasAudioTrack?: boolean;
  audioCodec?: 'aac' | 'opus';
  audioOmittedReason?: string;
}

export function getPreferredH264Codecs(resolution: ExportResolution, fps: ExportFps): string[] {
  if (resolution === '4k') {
    return fps >= 60
      ? ['avc1.640034', 'avc1.4d0034', 'avc1.640033', 'avc1.4d0033', 'avc1.42E01F']
      : ['avc1.640033', 'avc1.4d0033', 'avc1.640034', 'avc1.4d0034', 'avc1.42E01F'];
  }
  if (resolution === '1080p' && fps >= 60) {
    return ['avc1.64002a', 'avc1.4d002a', 'avc1.4d0034', 'avc1.640032', 'avc1.42E01F'];
  }
  return ['avc1.640028', 'avc1.64002a', 'avc1.4d0034', 'avc1.4D4028', 'avc1.42E01F'];
}

export function getBitrateForSettings(settings: ExportSettings): number {
  if (settings.quality === 'draft') {
    return 2_200_000;
  }
  let base: number;
  if (settings.resolution === '4k') {
    base = settings.fps >= 60 ? 35_000_000 : 22_000_000;
  } else if (settings.resolution === '1080p') {
    base = settings.fps >= 60 ? 12_000_000 : 8_000_000;
  } else {
    base = settings.fps >= 60 ? 6_000_000 : 4_000_000;
  }

  if (settings.quality === 'lossless') return Math.round(base * 1.45);
  if (settings.quality === 'standard' || settings.quality === 'medium') {
    return Math.round(base * 0.68);
  }
  return base;
}

export function estimateExportBytes(
  durationMs: number,
  settings: ExportSettings,
  hasAudio = true
): number {
  const totalBps = getBitrateForSettings(settings) + (hasAudio ? 192_000 : 0);
  return Math.max(1024, Math.round((totalBps / 8) * Math.max(0.25, durationMs / 1000)));
}

export async function findSupportedH264Codec(
  width: number,
  height: number,
  bitrate: number,
  fps: ExportFps,
  resolution: ExportResolution
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  const evenW = Math.max(2, Math.floor(width / 2) * 2);
  const evenH = Math.max(2, Math.floor(height / 2) * 2);
  const candidates = getPreferredH264Codecs(resolution, fps);

  for (const codec of candidates) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: evenW,
          height: evenH,
          bitrate,
          framerate: fps,
          hardwareAcceleration,
        });
        if (res.supported) return codec;
      } catch {
        // Try next config
      }
    }
  }
  return null;
}

export async function isWebCodecsSupported(
  resolution: ExportResolution = '1080p',
  fps: ExportFps = 60
): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return false;
  }
  const dims = getCanvasDimensions('16:9', 1920, 1080, resolution);
  const bitrate = getBitrateForSettings({ resolution, fps, quality: 'high' });
  const codec = await findSupportedH264Codec(dims.width, dims.height, bitrate, fps, resolution);
  return codec !== null;
}

async function seekVideoTo(
  video: HTMLVideoElement,
  targetSec: number,
  skipThresholdSec = 0.002
): Promise<number> {
  const maxSec =
    Number.isFinite(video.duration) && video.duration > 0.05
      ? Math.max(0, video.duration - 0.03)
      : Math.max(0, targetSec);
  const clamped = Math.max(0, Math.min(targetSec, maxSec));

  if (Math.abs(video.currentTime - clamped) < skipThresholdSec) {
    if (video.readyState >= 2) return clamped;
    await new Promise<void>((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          video.removeEventListener('canplay', onReady);
          resolve();
        }
      }, 250);
      const onReady = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('canplay', onReady);
        resolve();
      };
      video.addEventListener('canplay', onReady);
    });
    return clamped;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        video.removeEventListener('seeked', finish);
        resolve();
      }
    }, 300);
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish);
    video.currentTime = clamped;
  });
  return clamped;
}

async function loadVideoElementFromBlobId(
  blobId: string
): Promise<{ video: HTMLVideoElement; url: string } | null> {
  const rec = await loadMediaBlob(blobId);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error(`Could not load video blob ${blobId}`));
  });
  return { video, url };
}

export async function exportWithWebCodecs(
  project: Project,
  settings: ExportSettings,
  onProgress: (p: ExportProgress) => void,
  signal: AbortSignal
): Promise<ExportResult> {
  const startWallMs = performance.now();
  const rawDims = getCanvasDimensions(
    project.canvasStyle.aspectRatio,
    project.media.width,
    project.media.height,
    settings.resolution
  );
  const width = Math.max(2, Math.floor(rawDims.width / 2) * 2);
  const height = Math.max(2, Math.floor(rawDims.height / 2) * 2);

  const fps = settings.fps;
  const bitrate = getBitrateForSettings(settings);

  const codec = await findSupportedH264Codec(
    width,
    height,
    bitrate,
    fps,
    settings.resolution
  );
  if (!codec) {
    throw new Error('WebCodecs H.264 configuration is not supported in this browser.');
  }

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

  const urlsToRevoke: string[] = [];
  const videoMap = new Map<string, HTMLVideoElement>();
  let webcamVideo: HTMLVideoElement | null = null;
  let customBgImg: HTMLImageElement | null = null;
  let brandLogoImg: HTMLImageElement | null = null;
  let usedSegmentation = false;
  const clock = createBackgroundClock();
  const wakeLock = await acquireScreenWakeLock();
  let opfsTempName: string | null = null;
  let opfsRoot: FileSystemDirectoryHandle | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;
  const directWritable = settings.directWritableStream ?? null;
  let directCompleted = false;

  try {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const primary = await loadVideoElementFromBlobId(project.media.screenBlobId);
    if (!primary) throw new Error('Source screen recording not found in IndexedDB.');
    videoMap.set(project.media.screenBlobId, primary.video);
    urlsToRevoke.push(primary.url);
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    // Load any additional stitched clip source videos
    for (const clip of project.clips) {
      if (clip.sourceBlobId && !videoMap.has(clip.sourceBlobId)) {
        const extra = await loadVideoElementFromBlobId(clip.sourceBlobId);
        if (extra) {
          videoMap.set(clip.sourceBlobId, extra.video);
          urlsToRevoke.push(extra.url);
        }
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      }
    }

    if (project.media.webcamBlobId && project.webcamConfig.enabled) {
      const cam = await loadVideoElementFromBlobId(project.media.webcamBlobId);
      if (cam) {
        webcamVideo = cam.video;
        urlsToRevoke.push(cam.url);
      }
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    }

    if (project.canvasStyle.backgroundType === 'image' && project.canvasStyle.customImageId) {
      const bgRec = await loadMediaBlob(project.canvasStyle.customImageId);
      if (bgRec) {
        const bgUrl = URL.createObjectURL(bgRec.blob);
        urlsToRevoke.push(bgUrl);
        customBgImg = new Image();
        customBgImg.src = bgUrl;
        await new Promise<void>((resolve) => {
          customBgImg!.onload = () => resolve();
          customBgImg!.onerror = () => resolve();
        });
      }
    }

    if (project.brandWatermark?.logoBlobId) {
      const logoRec = await loadMediaBlob(project.brandWatermark.logoBlobId);
      if (logoRec) {
        const logoUrl = URL.createObjectURL(logoRec.blob);
        urlsToRevoke.push(logoUrl);
        brandLogoImg = new Image();
        brandLogoImg.src = logoUrl;
        await new Promise<void>((resolve) => {
          brandLogoImg!.onload = () => resolve();
          brandLogoImg!.onerror = () => resolve();
        });
      }
    }

    // Prepare deterministic audio mix (voice enhance + voiceovers + ducked music)
    const targetSampleRate = 48000;
    let mixedAudio: { left: Float32Array; right: Float32Array; totalSamples: number } | null = null;
    const audioCodecSpec = await findSupportedMp4AudioCodec(targetSampleRate, 2);
    let encodeAudio = false;
    let audioOmittedReason: string | undefined;

    if (audioCodecSpec) {
      try {
        mixedAudio = await renderDeterministicExportAudio(project);
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        encodeAudio = mixedAudio !== null;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        encodeAudio = false;
        audioOmittedReason = 'Audio mixing failed for this clip.';
      }
    } else if (projectExpectsAudio(project)) {
      if (!settings.allowSilentFallback) {
        throw new Error(
          'This browser cannot encode MP4 audio (neither AAC nor Opus WebCodecs AudioEncoder is available). Allow video-only MP4 export or switch to WebM fallback to preserve audio.'
        );
      }
      audioOmittedReason =
        'Browser lacks WebCodecs AAC and Opus encoders; audio track was omitted by request.';
    }

    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;

    if (!ctx) throw new Error('Unable to create 2D canvas context for export.');

    const buildVideoEncoderConfig = async (
      hwAccel: 'prefer-hardware' | 'prefer-software' | 'no-preference'
    ): Promise<VideoEncoderConfig> => {
      const fullConfig: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hwAccel,
        latencyMode: 'quality',
        bitrateMode: 'variable',
      };
      try {
        const check = await VideoEncoder.isConfigSupported(fullConfig);
        if (check.supported) return fullConfig;
      } catch {
        // Fallback below
      }
      return {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: hwAccel,
      };
    };

    const outFilename = sanitizeExportFilename(project.title, 'mp4');

    const estBytes = estimateExportBytes(editedDurationMs, settings, encodeAudio);
    const wantStreaming = Boolean(settings.streamToDisk || estBytes > 150 * 1024 * 1024);

    let opfsWriteChain: Promise<void> = Promise.resolve();

    if (!directWritable && wantStreaming && typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        opfsRoot = await navigator.storage.getDirectory();
        opfsTempName = `framely_stream_${Date.now()}.mp4`;
        const handle = await opfsRoot.getFileHandle(opfsTempName, { create: true });
        opfsWritable = await handle.createWritable();
      } catch {
        opfsTempName = null;
        opfsRoot = null;
        opfsWritable = null;
      }
    }

    const createAttemptMuxer = () => {
      if (directWritable) {
        return new Muxer({
          target: new FileSystemWritableFileStreamTarget(directWritable),
          video: { codec: 'avc', width, height },
          audio:
            encodeAudio && audioCodecSpec
              ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
              : undefined,
          fastStart: false,
          firstTimestampBehavior: 'offset',
        });
      }
      if (opfsWritable) {
        return new Muxer({
          target: new StreamTarget({
            chunked: true,
            chunkSize: 4 * 1024 * 1024,
            onData: (data, position) => {
              const copy = new Uint8Array(data);
              opfsWriteChain = opfsWriteChain.then(async () => {
                if (!opfsWritable) return;
                await opfsWritable.seek(position);
                await opfsWritable.write(copy);
              });
            },
          }),
          video: { codec: 'avc', width, height },
          audio:
            encodeAudio && audioCodecSpec
              ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
              : undefined,
          fastStart: false,
          firstTimestampBehavior: 'offset',
        });
      }
      return new Muxer({
        target: new ArrayBufferTarget(),
        video: { codec: 'avc', width, height },
        audio:
          encodeAudio && audioCodecSpec
            ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: targetSampleRate }
            : undefined,
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      });
    };

    const runAttempt = async (hwAccel: 'prefer-hardware' | 'prefer-software') => {
      const muxer = createAttemptMuxer();

      let encoderError: Error | null = null;
      let localVideoEncoder: VideoEncoder | null = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      let localAudioEncoder: AudioEncoder | null = null;

      try {
        const vConfig = await buildVideoEncoderConfig(hwAccel);
        localVideoEncoder.configure(vConfig);

        const frameDurationUs = Math.round(1_000_000 / fps);
        const lastSeekSecMap = new WeakMap<HTMLVideoElement, number>();
        const minSeekDeltaSec = Math.min(0.008, 0.45 / fps);

        for (let i = 0; i < totalFrames; i++) {
          if (signal.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          if (encoderError) throw encoderError;

          const timelineMs = (i / fps) * 1000;
          const mapping = mapTimelineToSource(project.clips, timelineMs);
          const activeScreenVideo =
            (mapping?.clip.sourceBlobId ? videoMap.get(mapping.clip.sourceBlobId) : null) ??
            primary.video;

          const opaqueTitleCoversFrame = (project.titleCards ?? []).some(
            (tc) => timelineMs >= tc.startTimeMs + 250 && timelineMs <= tc.endTimeMs - 250
          );

          if (mapping && !opaqueTitleCoversFrame) {
            const targetSec = mapping.sourceTimeMs / 1000;
            const seekOne = async (vid: HTMLVideoElement) => {
              const maxSec =
                Number.isFinite(vid.duration) && vid.duration > 0.05
                  ? Math.max(0, vid.duration - 0.03)
                  : Math.max(0, targetSec);
              const clamped = Math.max(0, Math.min(targetSec, maxSec));
              const prevSec = lastSeekSecMap.get(vid);
              if (prevSec === undefined || Math.abs(prevSec - clamped) >= minSeekDeltaSec) {
                const actualClamped = await seekVideoTo(vid, clamped, minSeekDeltaSec);
                lastSeekSecMap.set(vid, actualClamped);
              }
            };
            const seeks: Promise<void>[] = [seekOne(activeScreenVideo)];
            if (webcamVideo) seeks.push(seekOne(webcamVideo));
            await Promise.all(seeks);
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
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
            timelineMs,
            {
              screenVideo: activeScreenVideo,
              webcamVideo,
              segmentedWebcam,
              customBgImage: customBgImg,
              brandLogoImage: brandLogoImg,
            },
            width,
            height
          );

          while (localVideoEncoder.encodeQueueSize > 8) {
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            if (encoderError) throw encoderError;
            await clock.waitMs(8);
          }

          const timestampUs = i * frameDurationUs;
          const frame = new VideoFrame(canvas as CanvasImageSource, {
            timestamp: timestampUs,
            duration: frameDurationUs,
          });

          try {
            localVideoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
          } finally {
            frame.close();
          }

          if (i % 6 === 5) {
            await clock.yieldTick();
          }

          const elapsedMs = performance.now() - startWallMs;
          const pct = Math.min(92, Math.round(((i + 1) / totalFrames) * 92));
          const msPerFrame = elapsedMs / (i + 1);
          const etaMs = Math.max(0, msPerFrame * (totalFrames - i - 1));
          const speedMultiplier =
            elapsedMs > 50 ? Number((timelineMs / elapsedMs).toFixed(2)) : undefined;

          onProgress({
            phase: 'encoding',
            currentFrame: i + 1,
            totalFrames,
            percent: pct,
            elapsedMs,
            etaMs,
            speedMultiplier,
          });
        }

        await localVideoEncoder.flush();
        if (localVideoEncoder.state !== 'closed') localVideoEncoder.close();
        localVideoEncoder = null;

        if (encodeAudio && mixedAudio && audioCodecSpec) {
          onProgress({
            phase: 'audio',
            currentFrame: totalFrames,
            totalFrames,
            percent: 95,
            elapsedMs: performance.now() - startWallMs,
            etaMs: 500,
          });

          localAudioEncoder = new AudioEncoder({
            output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
            error: (err) => {
              encoderError = err instanceof Error ? err : new Error(String(err));
            },
          });
          localAudioEncoder.configure({
            codec: audioCodecSpec.webCodecsCodec,
            sampleRate: targetSampleRate,
            numberOfChannels: 2,
            bitrate: audioCodecSpec.bitrate,
          });

          const { left, right, totalSamples } = mixedAudio;
          const chunkSamples = audioCodecSpec.muxerCodec === 'opus' ? 960 : 1024;
          for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
            if (signal.aborted) {
              throw new DOMException('Export cancelled', 'AbortError');
            }
            if (encoderError) throw encoderError;

            while (localAudioEncoder.encodeQueueSize > 16) {
              if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
              await clock.waitMs(4);
            }

            const count = Math.min(chunkSamples, totalSamples - offset);
            const planar = new Float32Array(count * 2);
            planar.set(left.subarray(offset, offset + count), 0);
            planar.set(right.subarray(offset, offset + count), count);

            const audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: targetSampleRate,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: Math.round((offset / targetSampleRate) * 1_000_000),
              data: planar,
            });

            try {
              localAudioEncoder.encode(audioData);
            } finally {
              audioData.close();
            }
          }

          await localAudioEncoder.flush();
          if (localAudioEncoder.state !== 'closed') localAudioEncoder.close();
          localAudioEncoder = null;
        }

        return muxer;
      } finally {
        if (localVideoEncoder && localVideoEncoder.state !== 'closed') {
          try {
            localVideoEncoder.close();
          } catch {
            // Ignore
          }
        }
        if (localAudioEncoder && localAudioEncoder.state !== 'closed') {
          try {
            localAudioEncoder.close();
          } catch {
            // Ignore
          }
        }
      }
    };

    type ActiveMuxer = Muxer<ArrayBufferTarget | FileSystemWritableFileStreamTarget | StreamTarget>;
    let muxer: ActiveMuxer;
    try {
      muxer = (await runAttempt('prefer-hardware')) as ActiveMuxer;
    } catch (hwErr) {
      if (hwErr instanceof DOMException && hwErr.name === 'AbortError') throw hwErr;
      if (directWritable || opfsWritable) throw hwErr; // Don't retry onto already-written stream
      console.warn('Hardware WebCodecs attempt failed, retrying software encoder:', hwErr);
      muxer = (await runAttempt('prefer-software')) as ActiveMuxer;
    }
    mixedAudio = null;

    onProgress({
      phase: 'muxing',
      currentFrame: totalFrames,
      totalFrames,
      percent: 99,
      elapsedMs: performance.now() - startWallMs,
      etaMs: 0,
    });

    muxer.finalize();

    if (directWritable) {
      await directWritable.close();
      directCompleted = true;
      return {
        blob: new Blob([], { type: 'video/mp4' }),
        filename: outFilename,
        extension: 'mp4',
        durationMs: editedDurationMs,
        elapsedMs: performance.now() - startWallMs,
        streamedToDisk: true,
        hasAudioTrack: encodeAudio,
        audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
        audioOmittedReason,
      };
    }

    if (opfsWritable && opfsRoot && opfsTempName) {
      await opfsWriteChain;
      await opfsWritable.close();
      opfsWritable = null;
      const handle = await opfsRoot.getFileHandle(opfsTempName);
      const file = await handle.getFile();
      const opfsBlob = new Blob([await file.arrayBuffer()], { type: 'video/mp4' });
      await opfsRoot.removeEntry(opfsTempName).catch(() => {});
      return {
        blob: opfsBlob,
        filename: outFilename,
        extension: 'mp4',
        durationMs: editedDurationMs,
        elapsedMs: performance.now() - startWallMs,
        hasAudioTrack: encodeAudio,
        audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
        audioOmittedReason,
      };
    }

    const arrayTarget = muxer.target as ArrayBufferTarget;
    const mp4Blob = new Blob([arrayTarget.buffer], { type: 'video/mp4' });

    return {
      blob: mp4Blob,
      filename: outFilename,
      extension: 'mp4',
      durationMs: editedDurationMs,
      elapsedMs: performance.now() - startWallMs,
      hasAudioTrack: encodeAudio,
      audioCodec: encodeAudio ? audioCodecSpec?.muxerCodec : undefined,
      audioOmittedReason,
    };
  } finally {
    if (directWritable && !directCompleted) {
      await directWritable.abort().catch(() => {});
    }
    if (opfsWritable) {
      await opfsWritable.abort().catch(() => {});
    }
    if (opfsRoot && opfsTempName) {
      await opfsRoot.removeEntry(opfsTempName).catch(() => {});
    }
    if (usedSegmentation) {
      disposeCameraSegmenter();
    }
    clock.dispose();
    await wakeLock.release();
    videoMap.forEach((v) => {
      v.pause();
      v.removeAttribute('src');
      v.load();
    });
    if (webcamVideo) {
      webcamVideo.pause();
      webcamVideo.removeAttribute('src');
      webcamVideo.load();
    }
    urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
  }
}
