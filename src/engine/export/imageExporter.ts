import type { AspectRatio, ExportResolution, Project } from '../../types/project';
import { renderFrame } from '../compositor/renderFrame';
import { mapTimelineToSource } from '../compositor/timelineMath';
import {
  applyNonDestructiveExportOverrides,
  resolveOutputDimensions,
  type ExportDiagnostics,
} from './exportConfig';
import { loadExportMediaAssets } from './exportMediaAssets';
import { sanitizeExportFilename } from './filenameUtils';
import { validateCompletedOutput, type OutputValidationResult } from './outputValidator';

export type ImageExportFormat = 'png' | 'jpeg' | 'webp';

export interface ImageExportOptions {
  format: ImageExportFormat;
  timelineMs: number;
  resolution: ExportResolution;
  aspectRatioOverride?: AspectRatio;
  includeCaptions?: boolean;
  quality?: number; // 0.6..0.98 for JPEG / WebP
  outputFilename?: string;
}

export interface ImageExportResult {
  blob: Blob;
  filename: string;
  format: ImageExportFormat;
  width: number;
  height: number;
  elapsedMs: number;
  diagnostics: ExportDiagnostics;
  validation: OutputValidationResult;
}

async function seekStillFrame(video: HTMLVideoElement, sourceTimeMs: number): Promise<void> {
  const sourceSec = sourceTimeMs / 1000;
  const lastFrameSec =
    Number.isFinite(video.duration) && video.duration > 0.05
      ? video.duration - 0.03
      : sourceSec;
  const targetSec = Math.max(0, Math.min(sourceSec, lastFrameSec));
  const frameReady = () => !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (Math.abs(video.currentTime - targetSec) <= 0.001 && frameReady()) return;

  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', checkFrame);
      video.removeEventListener('loadeddata', checkFrame);
      video.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };
    const checkFrame = () => {
      if (frameReady() && Math.abs(video.currentTime - targetSec) <= 0.01) finish();
    };
    const onError = () => finish(new Error('Unable to decode the selected video frame.'));
    const timeout = setTimeout(() => {
      finish(new Error('The selected frame did not finish decoding. Try exporting it again.'));
    }, 8000);
    video.addEventListener('seeked', checkFrame);
    video.addEventListener('loadeddata', checkFrame);
    video.addEventListener('error', onError);
    video.currentTime = targetSec;
  });
}

export async function exportCompositeImageFrame(
  project: Project,
  options: ImageExportOptions,
  signal: AbortSignal
): Promise<ImageExportResult> {
  const startWall = performance.now();
  const effectiveProject = applyNonDestructiveExportOverrides(project, {
    aspectRatioOverride: options.aspectRatioOverride,
    includeCaptions: options.includeCaptions,
  });
  const dims = resolveOutputDimensions(effectiveProject, { resolution: options.resolution });
  const mediaAssets = await loadExportMediaAssets(effectiveProject, signal);
  let usedSegmentation = false;

  try {
    const mapping = mapTimelineToSource(effectiveProject.clips, Math.max(0, options.timelineMs));
    const activeScreenVideo =
      (mapping?.clip.sourceBlobId ? mediaAssets.videoMap.get(mapping.clip.sourceBlobId) : null) ??
      mediaAssets.videoMap.get(effectiveProject.media.screenBlobId) ??
      null;

    if (!activeScreenVideo && effectiveProject.media.captureSource !== 'audio') {
      throw new Error('Source media not found.');
    }

    if (mapping) {
      if (activeScreenVideo && activeScreenVideo.readyState >= HTMLMediaElement.HAVE_METADATA) {
        await seekStillFrame(activeScreenVideo, mapping.sourceTimeMs);
      }
      if (mediaAssets.webcamVideo && !mediaAssets.webcamVideo.error) {
        await seekStillFrame(mediaAssets.webcamVideo, mapping.sourceTimeMs);
      }
    }

    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');

    let segCam: CanvasImageSource | null = null;
    if (
      mediaAssets.webcamVideo &&
      !mediaAssets.webcamVideo.error &&
      effectiveProject.webcamConfig.enabled &&
      effectiveProject.webcamConfig.bgMode !== 'original'
    ) {
      usedSegmentation = true;
      const { processWebcamFrame } = await import('../vision/cameraSegmenter');
      segCam = await processWebcamFrame(mediaAssets.webcamVideo, effectiveProject.webcamConfig);
    }

    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create image canvas context.');

    renderFrame(
      ctx,
      effectiveProject,
      Math.max(0, options.timelineMs),
      {
        screenVideo: activeScreenVideo,
        webcamVideo: mediaAssets.webcamVideo?.error ? null : mediaAssets.webcamVideo,
        segmentedWebcam: segCam,
        customBgImage: mediaAssets.customBgImg,
        brandLogoImage: mediaAssets.brandLogoImg,
      },
      dims.width,
      dims.height
    );

    const mime =
      options.format === 'jpeg'
        ? 'image/jpeg'
        : options.format === 'webp'
        ? 'image/webp'
        : 'image/png';
    const qualityArg = options.format === 'png' ? undefined : options.quality ?? 0.92;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, qualityArg)
    );
    if (!blob) {
      throw new Error(`${options.format.toUpperCase()} image capture is unsupported or failed.`);
    }

    const validation = await validateCompletedOutput(blob, options.format);
    if (validation.status === 'invalid') {
      throw new Error(validation.note);
    }

    const defaultStem = options.outputFilename?.trim() || `${effectiveProject.title || 'framely'}-frame`;
    const filename = sanitizeExportFilename(defaultStem, options.format === 'jpeg' ? 'jpg' : options.format);

    return {
      blob,
      filename,
      format: options.format,
      width: dims.width,
      height: dims.height,
      elapsedMs: performance.now() - startWall,
      diagnostics: {
        encoderLabel: `Canvas 2D ${options.format.toUpperCase()} (${dims.width}×${dims.height})`,
        encoderPath: 'canvas-image',
        width: dims.width,
        height: dims.height,
        hardwareAccelerationRequested: false,
        hardwareAccelerationConfirmed: false,
        softwareFallbackUsed: false,
        exportDurationMs: performance.now() - startWall,
        warningNotes: [],
      },
      validation,
    };
  } finally {
    if (usedSegmentation) {
      await import('../vision/cameraSegmenter')
        .then((m) => m.disposeCameraSegmenter())
        .catch(() => {});
    }
    mediaAssets.dispose();
  }
}
