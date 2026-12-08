import { loadMediaBlob } from '../../db/database';
import { getEditedDurationMs } from '../../store/useProjectStore';
import type { Clip, Project, ZoomSegment } from '../../types/project';
import { decodeAudioFromBlob, detectSilences } from '../analysis/audioAnalyzer';
import { suggestZoomsFromMotion } from '../analysis/motionDetector';
import { generateAutoZoomsFromClicks } from '../compositor/cursorRenderer';
import { getClipDurationMs } from '../compositor/timelineMath';

export interface MagicPolishResult {
  nextProject: Project;
  summary: string;
}

/**
 * 1-Click "Magic Polish" Auto-Director:
 * 1. Trims leading/trailing dead air (>0.6s) & removes internal long silences (>1.0s)
 * 2. Generates click-based zooms (if telemetry exists) OR 2fps motion-hotspot zooms
 * 3. Applies harmonious dark gradient, 8% padding, rounded corners, shadow, gentle 3D tilt & Studio Voice Enhance
 */
export async function computeMagicPolish(project: Project): Promise<MagicPolishResult> {
  const changes: string[] = [];
  let workingClips: Clip[] = project.clips.map((c) => ({ ...c }));
  let removedSilencesCount = 0;

  const screenRec = await loadMediaBlob(project.media.screenBlobId);

  // 1. Audio dead-air & silence cleanup
  if (screenRec && project.media.hasAudio && !project.audioConfig.muted) {
    const audioBuf = await decodeAudioFromBlob(screenRec.blob);
    if (audioBuf && audioBuf.length > 0) {
      const totalMs = getEditedDurationMs(workingClips);
      const edgeSilences = detectSilences(
        audioBuf,
        workingClips,
        project.audioConfig.silenceThresholdDb,
        650,
        100
      );

      const leadTrim = edgeSilences.find((s) => s.startTimeMs < 240);
      const trailTrim = edgeSilences.find((s) => s.endTimeMs > totalMs - 250);

      // Keep internal silences > 1000ms + leading/trailing > 650ms with 100ms breath padding
      const internalSilences = detectSilences(
        audioBuf,
        workingClips,
        project.audioConfig.silenceThresholdDb,
        Math.max(1000, project.audioConfig.minSilenceMs),
        100
      ).filter((s) => s.startTimeMs >= 240 && s.endTimeMs <= totalMs - 250);

      const toCut = [...internalSilences];
      if (leadTrim) toCut.unshift(leadTrim);
      if (trailTrim) toCut.push(trailTrim);

      if (toCut.length > 0) {
        const sorted = toCut.sort((a, b) => a.startTimeMs - b.startTimeMs);
        let cursor = 0;
        const cutClips: Clip[] = [];
        for (const clip of workingClips) {
          const clipDur = getClipDurationMs(clip);
          const clipStart = cursor;
          const clipEnd = clipStart + clipDur;
          if (clip.isFreeze) {
            cutClips.push(clip);
            cursor = clipEnd;
            continue;
          }
          let localStart = clipStart;

          for (const sil of sorted) {
            if (sil.endTimeMs <= localStart || sil.startTimeMs >= clipEnd) continue;
            const c0 = Math.max(sil.startTimeMs, localStart);
            const c1 = Math.min(sil.endTimeMs, clipEnd);
            if (c0 - localStart > 180) {
              cutClips.push({
                id: `clip_${Math.random().toString(36).slice(2, 9)}`,
                sourceBlobId: clip.sourceBlobId,
                sourceStartMs: Math.round(clip.sourceStartMs + (localStart - clipStart) * clip.speed),
                sourceEndMs: Math.round(clip.sourceStartMs + (c0 - clipStart) * clip.speed),
                speed: clip.speed,
                transition: clip.transition,
              });
            }
            localStart = c1;
          }
          if (clipEnd - localStart > 180) {
            cutClips.push({
              id: `clip_${Math.random().toString(36).slice(2, 9)}`,
              sourceBlobId: clip.sourceBlobId,
              sourceStartMs: Math.round(clip.sourceStartMs + (localStart - clipStart) * clip.speed),
              sourceEndMs: clip.sourceEndMs,
              speed: clip.speed,
              transition: clip.transition,
            });
          }
          cursor = clipEnd;
        }
        if (cutClips.length > 0) {
          workingClips = cutClips;
          removedSilencesCount = toCut.length;
        }
      }
    }
  }

  if (removedSilencesCount > 0) {
    changes.push(`Removed ${removedSilencesCount} silence${removedSilencesCount === 1 ? '' : 's'}`);
  }

  // 2. Smart Zooms (Click telemetry priority -> Motion hotspot fallback)
  let nextZooms: ZoomSegment[] = [...project.zoomSegments];
  if (project.telemetry && project.telemetry.cursorEvents.some((e) => e.type === 'click')) {
    const clickZooms = generateAutoZoomsFromClicks(project.telemetry, workingClips);
    if (clickZooms.length > 0) {
      nextZooms = clickZooms;
      changes.push(`Added ${clickZooms.length} click zoom${clickZooms.length === 1 ? '' : 's'}`);
    }
  } else if (screenRec && nextZooms.length === 0) {
    const motionZooms = await suggestZoomsFromMotion(screenRec.blob, workingClips);
    if (motionZooms.length > 0) {
      nextZooms = motionZooms;
      changes.push(`Added ${motionZooms.length} smart zoom${motionZooms.length === 1 ? '' : 's'}`);
    }
  }

  // 3. Studio Aesthetic & Voice Enhance
  changes.push('Applied studio frame & 3D tilt');
  if (project.media.hasAudio && !project.audioConfig.muted) {
    changes.push('Enhanced voice');
  }

  const nextProject: Project = {
    ...project,
    clips: workingClips,
    zoomSegments: nextZooms,
    canvasStyle: {
      ...project.canvasStyle,
      backgroundType: 'gradient',
      gradientId: 'obsidian-aurora',
      paddingPercent: 8,
      borderRadius: 16,
      shadowIntensity: 0.78,
      insetBorder: true,
      tiltIntensity: 0.25,
      motionBlurEnabled: true,
      noiseEnabled: true,
    },
    audioConfig: {
      ...project.audioConfig,
      voiceEnhance: true,
      noiseReduction: true,
      autoLevel: true,
    },
    updatedAt: Date.now(),
  };

  return {
    nextProject,
    summary: changes.join(' · '),
  };
}
