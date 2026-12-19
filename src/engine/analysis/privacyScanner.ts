import type { AnnotationSegment, AnnotationType, Clip } from '../../types/project';
import { TESSERACT_ENG_LANG_PATH } from '../ai/modelRegistry';
import { mapTimelineToSource } from '../compositor/timelineMath';

declare const __OCR_RUNTIME_PATH__: string;

export type PrivacyRedactionType = Extract<
  AnnotationType,
  'privacy-solid' | 'privacy-blur' | 'privacy-mosaic'
>;

export interface SensitiveOcrProposal {
  id: string;
  matchedText: string;
  reason: 'Email' | 'API Key / Token' | 'URL Secret' | 'Credential Label' | 'Card Number' | 'JWT Token';
  segment: Omit<AnnotationSegment, 'id'>;
}

const SENSITIVE_RULES: {
  reason: SensitiveOcrProposal['reason'];
  pattern: RegExp;
}[] = [
  { reason: 'Email', pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/ },
  { reason: 'JWT Token', pattern: /\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{6,}(?:\.[a-zA-Z0-9_-]{4,})?/ },
  { reason: 'API Key / Token', pattern: /\b(?:sk|pk|rk|ghp|gho|xoxb|AIza)[-_a-zA-Z0-9]{8,}\b/i },
  { reason: 'URL Secret', pattern: /[?&](?:token|secret|api[_-]?key|access_token|auth|password)=[^\s&]{4,}/i },
  { reason: 'Credential Label', pattern: /\b(?:bearer|token|secret|password|apikey)\b/i },
  { reason: 'Card Number', pattern: /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/ },
];

export function redactPreviewMatch(raw: string): string {
  const txt = raw.trim();
  if (txt.length <= 6) return txt;
  return `${txt.slice(0, 4)}***${txt.slice(-2)}`;
}

export function matchSensitiveTextReason(text: string): SensitiveOcrProposal['reason'] | null {
  const txt = text.trim();
  if (!txt) return null;
  for (const rule of SENSITIVE_RULES) {
    if (rule.pattern.test(txt)) return rule.reason;
  }
  return null;
}

/**
 * Scans the current video frame using self-hosted Tesseract.js worker/core runtimes
 * and pinned English traineddata weights to propose opaque Solid Mask regions (or
 * user-selected Blur/Mosaic overlays) for review before application.
 */
export async function proposeSensitiveTextMasks(
  video: HTMLVideoElement,
  timelineMs: number,
  overlayType: PrivacyRedactionType = 'privacy-solid'
): Promise<SensitiveOcrProposal[]> {
  const w = video.videoWidth || 1280;
  const h = video.videoHeight || 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.drawImage(video, 0, 0, w, h);

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Browser is offline');
    }

    const runtimeRel =
      typeof __OCR_RUNTIME_PATH__ === 'string' ? __OCR_RUNTIME_PATH__ : 'ocr-runtime/7.0.0/';
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://framely.works';
    const workerPath = new URL(`${import.meta.env.BASE_URL}${runtimeRel}worker.min.js`, origin).href;
    const corePath = new URL(`${import.meta.env.BASE_URL}${runtimeRel}core/`, origin).href;

    const Tesseract = await import('tesseract.js');
    const worker = await Tesseract.createWorker('eng', 1, {
      workerPath,
      corePath,
      langPath: TESSERACT_ENG_LANG_PATH,
      workerBlobURL: false,
    });

    try {
      const result = await worker.recognize(canvas, undefined, { blocks: true });
      const proposals: SensitiveOcrProposal[] = [];

      interface OcrWord {
        text?: string;
        bbox?: { x0: number; y0: number; x1: number; y1: number };
      }
      const words: OcrWord[] = [];
      const data = result.data as unknown as {
        words?: OcrWord[];
        blocks?: {
          paragraphs?: {
            lines?: {
              words?: OcrWord[];
            }[];
          }[];
        }[];
      };
      if (Array.isArray(data.words)) {
        words.push(...data.words);
      } else if (Array.isArray(data.blocks)) {
        for (const block of data.blocks) {
          for (const para of block.paragraphs ?? []) {
            for (const line of para.lines ?? []) {
              for (const word of line.words ?? []) {
                words.push(word);
              }
            }
          }
        }
      }

      words.forEach((word, index) => {
        const txt = word.text?.trim() ?? '';
        const reason = matchSensitiveTextReason(txt);
        if (!reason || !word.bbox) return;

        const bx = Math.max(0, (word.bbox.x0 - 8) / w);
        const by = Math.max(0, (word.bbox.y0 - 6) / h);
        const bw = Math.min(1 - bx, Math.max(0.08, (word.bbox.x1 - word.bbox.x0 + 16) / w));
        const bh = Math.min(1 - by, Math.max(0.035, (word.bbox.y1 - word.bbox.y0 + 12) / h));

        proposals.push({
          id: `ocr_prop_${Math.round(timelineMs)}_${index}`,
          matchedText: reason === 'Credential Label' ? txt.slice(0, 20) : redactPreviewMatch(txt),
          reason,
          segment: {
            type: overlayType,
            startTimeMs: Math.max(0, Math.round(timelineMs)),
            endTimeMs: Math.round(timelineMs + 4000),
            x: bx,
            y: by,
            width: bw,
            height: bh,
            color: overlayType === 'privacy-solid' ? '#09090b' : '#596FC9',
            blurStrength:
              overlayType === 'privacy-blur'
                ? 16
                : overlayType === 'privacy-mosaic'
                ? 12
                : undefined,
          },
        });
      });

      return proposals;
    } finally {
      await worker.terminate().catch(() => {});
    }
  } catch (err) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      throw new Error(
        'Offline — OCR language weights unavailable without initial download. Add Solid Mask, Privacy Blur, or Mosaic boxes manually.'
      );
    }
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(
      `OCR model unavailable or failed to initialize${detail}. Add Solid Mask, Privacy Blur, or Mosaic boxes manually.`
    );
  }
}

export async function scanRangeForSensitiveText(options: {
  video: HTMLVideoElement;
  clips: Clip[];
  startMs: number;
  endMs: number;
  overlayType?: PrivacyRedactionType;
  sampleIntervalMs?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<SensitiveOcrProposal[]> {
  const stepMs = Math.max(1200, options.sampleIntervalMs ?? 2500);
  const start = Math.max(0, Math.round(options.startMs));
  const end = Math.max(start, Math.round(options.endMs));
  const times: number[] = [];
  for (let t = start; t <= end && times.length < 12; t += stepMs) {
    times.push(t);
  }
  if (times.length === 0) times.push(start);

  const collected: SensitiveOcrProposal[] = [];
  for (let i = 0; i < times.length; i++) {
    if (options.signal?.aborted) break;
    const tMs = times[i];
    const mapping = mapTimelineToSource(options.clips, tMs);
    if (!mapping) continue;
    const targetSec = mapping.sourceTimeMs / 1000;
    if (Math.abs(options.video.currentTime - targetSec) > 0.03) {
      options.video.currentTime = targetSec;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          options.video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        options.video.addEventListener('seeked', onSeeked);
        setTimeout(resolve, 400);
      });
    }
    if (options.signal?.aborted) break;
    const hits = await proposeSensitiveTextMasks(
      options.video,
      tMs,
      options.overlayType ?? 'privacy-solid'
    );
    for (const hit of hits) {
      // Merge overlapping identical-reason hits close in time and space
      const dup = collected.find(
        (ex) =>
          ex.reason === hit.reason &&
          Math.abs(ex.segment.x - hit.segment.x) < 0.06 &&
          Math.abs(ex.segment.y - hit.segment.y) < 0.04 &&
          hit.segment.startTimeMs <= ex.segment.endTimeMs + 1000
      );
      if (dup) {
        dup.segment.endTimeMs = Math.max(dup.segment.endTimeMs, hit.segment.startTimeMs + 2500);
      } else {
        collected.push({ ...hit, segment: { ...hit.segment, endTimeMs: Math.round(tMs + 2800) } });
      }
    }
    options.onProgress?.(Math.round(((i + 1) / times.length) * 100));
  }
  return collected;
}

export async function scanFrameForSensitiveText(
  video: HTMLVideoElement,
  timelineMs: number
): Promise<Omit<AnnotationSegment, 'id'>[]> {
  const proposals = await proposeSensitiveTextMasks(video, timelineMs, 'privacy-solid');
  return proposals.map((p) => p.segment);
}
