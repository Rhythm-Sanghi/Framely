import type { AnnotationSegment, AnnotationType } from '../../types/project';

declare const __OCR_RUNTIME_PATH__: string;

export type PrivacyRedactionType = Extract<
  AnnotationType,
  'privacy-solid' | 'privacy-blur' | 'privacy-mosaic'
>;

export interface SensitiveOcrProposal {
  id: string;
  matchedText: string;
  reason: 'Email' | 'API Key / Token' | 'Credential Label' | 'Card Number';
  segment: Omit<AnnotationSegment, 'id'>;
}

const PINNED_TESSDATA_LANG_PATH =
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';

const SENSITIVE_RULES: {
  reason: SensitiveOcrProposal['reason'];
  pattern: RegExp;
}[] = [
  { reason: 'Email', pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/ },
  { reason: 'API Key / Token', pattern: /\b(?:sk|pk|rk|ghp|gho|xoxb|AIza)[-_a-zA-Z0-9]{8,}\b/i },
  { reason: 'Credential Label', pattern: /\b(?:bearer|token|secret|password|apikey)\b/i },
  { reason: 'Card Number', pattern: /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/ },
];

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
      langPath: PINNED_TESSDATA_LANG_PATH,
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
          matchedText: txt.length > 28 ? `${txt.slice(0, 25)}...` : txt,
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

export async function scanFrameForSensitiveText(
  video: HTMLVideoElement,
  timelineMs: number
): Promise<Omit<AnnotationSegment, 'id'>[]> {
  const proposals = await proposeSensitiveTextMasks(video, timelineMs, 'privacy-solid');
  return proposals.map((p) => p.segment);
}
