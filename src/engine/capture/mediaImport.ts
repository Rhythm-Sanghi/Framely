import { saveMediaBlob, saveProject } from '../../db/database';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  type Project,
} from '../../types/project';
import { ensureSeekableWebm, probeVideoMetadata } from './webmDurationFix';

export async function importVideoFile(file: File): Promise<Project> {
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes) and cannot be imported.`);
  }

  const hasVideoExt = /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
  if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') {
    throw new Error(
      'Please choose a supported video file (MP4, WebM, MOV with H.264/VP8/VP9 video, or a .framely archive).'
    );
  }
  if (!file.type && !hasVideoExt) {
    throw new Error(
      'Unrecognized file format. Choose an MP4, WebM, MOV, or .framely project file.'
    );
  }

  let meta: Awaited<ReturnType<typeof probeVideoMetadata>>;
  try {
    meta = await probeVideoMetadata(file);
  } catch {
    throw new Error(
      `This browser could not decode "${file.name}" (HEVC/H.265, ProRes .mov, or MKV tracks may not be supported on this device — convert to H.264 MP4 or VP8/VP9 WebM and try again).`
    );
  }
  if (!meta.hasVideoTrack || meta.durationMs <= 0) {
    throw new Error(
      `No decodable video stream found in "${file.name}". Ensure it is a valid MP4, MOV, or WebM video using H.264 or VP8/VP9.`
    );
  }

  const now = Date.now();
  const normalizedMime = file.type || (file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4');
  const isWebm = normalizedMime.includes('webm') || file.name.toLowerCase().endsWith('.webm');

  let activeBlob: Blob = file;
  let originalScreenBlobId: string | undefined;
  let metadataRepairNote: string | undefined;

  if (isWebm) {
    const repair = await ensureSeekableWebm(file, meta.durationMs);
    if (repair.repaired) {
      // Verify the derived seek-indexed WebM decodes cleanly before committing it; never touch original bytes
      const verified = await probeVideoMetadata(repair.blob).catch(() => null);
      if (verified && verified.hasVideoTrack && verified.durationMs > 0) {
        originalScreenBlobId = `media_orig_${now}_${Math.random().toString(36).slice(2, 7)}`;
        await saveMediaBlob(originalScreenBlobId, file, normalizedMime);
        activeBlob = repair.blob;
        meta = verified;
        metadataRepairNote = repair.repairReason;
      }
    }
  }

  const screenBlobId = `media_import_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await saveMediaBlob(screenBlobId, activeBlob, normalizedMime);

  const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Imported Video';
  const isPortraitSource = meta.height > meta.width;
  const project = ensureProjectDefaults({
    id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanName,
    createdAt: now,
    updatedAt: now,
    media: {
      screenBlobId,
      originalScreenBlobId,
      metadataRepairNote,
      captureSource: 'import',
      width: meta.width,
      height: meta.height,
      durationMs: meta.durationMs,
      hasAudio: meta.hasAudio,
      mimeType: normalizedMime,
    },
    clips: [
      {
        id: `clip_${Math.random().toString(36).slice(2, 9)}`,
        sourceStartMs: 0,
        sourceEndMs: meta.durationMs,
        speed: 1,
      },
    ],
    zoomSegments: [],
    canvasStyle: {
      ...DEFAULT_CANVAS_STYLE,
      aspectRatio: isPortraitSource ? 'auto' : DEFAULT_CANVAS_STYLE.aspectRatio,
      macWindowTitle: cleanName,
    },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: false,
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
  });

  await saveProject(project);
  return project;
}
