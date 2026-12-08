import type { AnnotationSegment } from '../../types/project';

const SENSITIVE_PATTERNS = [
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/, // Email
  /\b(?:sk|pk|rk|ghp|gho|xoxb|AIza)[-_a-zA-Z0-9]{8,}\b/i, // API keys / tokens
  /\b(?:bearer|token|secret|password|apikey)\b/i, // Credential labels
  /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/, // Card-like sequences
];

/**
 * Scans the current video frame using lazy-loaded tesseract.js OCR (if available)
 * to locate emails, API keys, and tokens, returning privacy-blur AnnotationSegments.
 */
export async function scanFrameForSensitiveText(
  video: HTMLVideoElement,
  timelineMs: number
): Promise<Omit<AnnotationSegment, 'id'>[]> {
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
    // Pre-flight CDN reachability before spawning Tesseract Web Worker so offline/firewall blocks
    // fail cleanly without triggering an uncaught WorkerGlobalScope importScripts exception.
    const probe = await fetch('https://cdn.jsdelivr.net/npm/tesseract.js@v7.0.0/dist/worker.min.js', {
      method: 'HEAD',
    });
    if (!probe.ok) {
      throw new Error(`OCR CDN returned HTTP ${probe.status}`);
    }
    const Tesseract = await import('tesseract.js');
    const result = await Tesseract.recognize(canvas, 'eng');
    const proposals: Omit<AnnotationSegment, 'id'>[] = [];
    const words =
      (result.data as unknown as {
        words?: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[];
      }).words ?? [];

    for (const word of words) {
      const txt = word.text?.trim() ?? '';
      if (!txt) continue;
      if (SENSITIVE_PATTERNS.some((re) => re.test(txt))) {
        const bx = Math.max(0, (word.bbox.x0 - 8) / w);
        const by = Math.max(0, (word.bbox.y0 - 6) / h);
        const bw = Math.min(1 - bx, Math.max(0.08, (word.bbox.x1 - word.bbox.x0 + 16) / w));
        const bh = Math.min(1 - by, Math.max(0.035, (word.bbox.y1 - word.bbox.y0 + 12) / h));
        proposals.push({
          type: 'privacy-blur',
          startTimeMs: Math.max(0, Math.round(timelineMs)),
          endTimeMs: Math.round(timelineMs + 4000),
          x: bx,
          y: by,
          width: bw,
          height: bh,
          color: '#6366f1',
          blurStrength: 16,
        });
      }
    }
    return proposals;
  } catch (err) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      throw new Error(
        'Offline — OCR model unavailable without initial download. Add Privacy Blur or Mosaic boxes manually.'
      );
    }
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    throw new Error(
      `OCR model unavailable or failed to initialize${detail}. Add Privacy Blur or Mosaic boxes manually.`
    );
  }
}
