import { saveMediaBlob, saveProject } from '../../db/database';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_WEBCAM_CONFIG,
  type Project,
} from '../../types/project';
import { probeVideoMetadata } from './webmDurationFix';

export async function importVideoFile(file: File): Promise<Project> {
  const hasVideoExt = /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
  if (!file.type.startsWith('video/') && !(file.type === '' && hasVideoExt)) {
    throw new Error(
      'Please choose a valid video file (MP4, WebM, MOV with browser-supported H.264/VP8/VP9 codecs, or .framely).'
    );
  }

  let meta: Awaited<ReturnType<typeof probeVideoMetadata>>;
  try {
    meta = await probeVideoMetadata(file);
  } catch {
    throw new Error(
      `This browser could not decode "${file.name}" (.mkv, HEVC/H.265, or ProRes .mov files are often unsupported in browsers — convert to H.264 MP4 or VP8/VP9 WebM and try again).`
    );
  }
  if (meta.durationMs <= 0) {
    throw new Error(
      `Could not read duration from "${file.name}". Ensure it uses a browser-supported codec (H.264 MP4 or VP8/VP9 WebM).`
    );
  }

  const now = Date.now();
  const screenBlobId = `media_import_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await saveMediaBlob(screenBlobId, file, file.type || 'video/mp4');

  const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Imported Video';
  const project: Project = {
    id: `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanName,
    createdAt: now,
    updatedAt: now,
    media: {
      screenBlobId,
      width: meta.width,
      height: meta.height,
      durationMs: meta.durationMs,
      hasAudio: meta.hasAudio,
      mimeType: file.type || 'video/mp4',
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
      macWindowTitle: cleanName,
    },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: false,
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
  };

  await saveProject(project);
  return project;
}
