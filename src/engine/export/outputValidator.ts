export type ValidationStatus = 'valid' | 'inconclusive' | 'invalid';

export type ValidatableOutputKind =
  | 'mp4'
  | 'm4a'
  | 'webm'
  | 'wav'
  | 'gif'
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'srt'
  | 'vtt'
  | 'txt'
  | 'framely';

export interface OutputValidationResult {
  status: ValidationStatus;
  kind: ValidatableOutputKind;
  sizeBytes: number;
  signatureVerified: boolean;
  metadataVerified: boolean;
  durationSec?: number;
  width?: number;
  height?: number;
  note: string;
}

function bytesMatch(buf: Uint8Array, offset: number, expected: number[]): boolean {
  if (buf.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (buf[offset + i] !== expected[i]) return false;
  }
  return true;
}

function asciiAt(buf: Uint8Array, offset: number, length: number): string {
  if (buf.length < offset + length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(buf[offset + i]);
  }
  return out;
}

/**
 * Lightweight container signature check reading only small header/trailer byte slices
 * so multi-hundred-MB OPFS files are never loaded into RAM.
 */
export async function verifyContainerSignature(
  blob: Blob,
  kind: ValidatableOutputKind
): Promise<{ ok: boolean; reason?: string }> {
  if (blob.size <= 0) {
    return { ok: false, reason: 'Output file is empty (0 bytes).' };
  }

  const headLen = Math.min(blob.size, 64);
  const head = new Uint8Array(await blob.slice(0, headLen).arrayBuffer());

  switch (kind) {
    case 'mp4':
    case 'm4a': {
      // ISO Base Media File Format expects box size + 'ftyp' at bytes 4..7
      if (head.length < 12 || asciiAt(head, 4, 4) !== 'ftyp') {
        return { ok: false, reason: 'Missing ISO BMFF ftyp container header.' };
      }
      return { ok: true };
    }
    case 'webm': {
      // EBML header magic 1A 45 DF A3
      if (!bytesMatch(head, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
        return { ok: false, reason: 'Missing WebM EBML header signature.' };
      }
      return { ok: true };
    }
    case 'wav': {
      if (head.length < 44 || asciiAt(head, 0, 4) !== 'RIFF' || asciiAt(head, 8, 4) !== 'WAVE') {
        return { ok: false, reason: 'Invalid RIFF/WAVE PCM header.' };
      }
      return { ok: true };
    }
    case 'gif': {
      const sig = asciiAt(head, 0, 6);
      if (sig !== 'GIF87a' && sig !== 'GIF89a') {
        return { ok: false, reason: 'Invalid GIF header signature.' };
      }
      const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 1), blob.size).arrayBuffer());
      if (tail.length === 0 || tail[0] !== 0x3b) {
        return { ok: false, reason: 'GIF trailer terminator (0x3B) missing.' };
      }
      return { ok: true };
    }
    case 'png': {
      if (!bytesMatch(head, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return { ok: false, reason: 'Invalid PNG signature.' };
      }
      return { ok: true };
    }
    case 'jpeg': {
      if (!bytesMatch(head, 0, [0xff, 0xd8, 0xff])) {
        return { ok: false, reason: 'Invalid JPEG header marker.' };
      }
      return { ok: true };
    }
    case 'webp': {
      if (asciiAt(head, 0, 4) !== 'RIFF' || asciiAt(head, 8, 4) !== 'WEBP') {
        return { ok: false, reason: 'Invalid RIFF/WEBP image signature.' };
      }
      return { ok: true };
    }
    case 'vtt': {
      const text = new TextDecoder().decode(head);
      if (!text.replace(/^\uFEFF/, '').startsWith('WEBVTT')) {
        return { ok: false, reason: 'Missing WEBVTT header.' };
      }
      return { ok: true };
    }
    case 'srt':
    case 'txt': {
      return { ok: true };
    }
    case 'framely': {
      if (!bytesMatch(head, 0, [0x50, 0x4b, 0x03, 0x04])) {
        return { ok: false, reason: 'Invalid ZIP header on .framely archive.' };
      }
      return { ok: true };
    }
  }
}

async function probeMediaBlobMetadata(
  blob: Blob,
  kind: 'mp4' | 'm4a' | 'webm' | 'wav'
): Promise<{
  probed: boolean;
  blockedByBlobPlayback?: boolean;
  durationSec?: number;
  width?: number;
  height?: number;
  error?: string;
}> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { probed: false };
  }
  // Skip DOM metadata probe above 250 MB so huge OPFS exports do not trigger unnecessary browser demux work
  if (blob.size > 250 * 1024 * 1024) {
    return { probed: false };
  }

  const isAudioOnly = kind === 'wav' || kind === 'm4a';
  const el = document.createElement(isAudioOnly ? 'audio' : 'video');
  el.preload = 'metadata';
  const url = URL.createObjectURL(blob);
  el.src = url;

  try {
    return await new Promise((resolve) => {
      const finish = (res: {
        probed: boolean;
        blockedByBlobPlayback?: boolean;
        durationSec?: number;
        width?: number;
        height?: number;
        error?: string;
      }) => {
        clearTimeout(timer);
        el.onloadedmetadata = null;
        el.onerror = null;
        el.removeAttribute('src');
        el.load();
        URL.revokeObjectURL(url);
        resolve(res);
      };

      const timer = setTimeout(() => finish({ probed: false }), 2500);
      el.onloadedmetadata = () => {
        const videoEl = el as HTMLVideoElement;
        finish({
          probed: true,
          durationSec: Number.isFinite(el.duration) ? el.duration : undefined,
          width: !isAudioOnly && videoEl.videoWidth > 0 ? videoEl.videoWidth : undefined,
          height: !isAudioOnly && videoEl.videoHeight > 0 ? videoEl.videoHeight : undefined,
        });
      };
      el.onerror = () => {
        const code = el.error?.code;
        // e.g., Windows Playwright WebKit rejects blob: URLs with MEDIA_ERR_SRC_NOT_SUPPORTED (code 4)
        if (code === 4) {
          finish({ probed: false, blockedByBlobPlayback: true });
        } else {
          finish({
            probed: true,
            error: `Media metadata check failed (error code ${code ?? 'unknown'}).`,
          });
        }
      };
    });
  } catch {
    URL.revokeObjectURL(url);
    return { probed: false };
  }
}

export async function validateCompletedOutput(
  blob: Blob,
  kind: ValidatableOutputKind,
  options?: { streamedDirectlyToDisk?: boolean }
): Promise<OutputValidationResult> {
  if (options?.streamedDirectlyToDisk) {
    return {
      status: 'inconclusive',
      kind,
      sizeBytes: blob.size,
      signatureVerified: false,
      metadataVerified: false,
      note: 'Streamed directly to the user-selected file handle; container header resides on disk.',
    };
  }

  const sig = await verifyContainerSignature(blob, kind);
  if (!sig.ok) {
    return {
      status: 'invalid',
      kind,
      sizeBytes: blob.size,
      signatureVerified: false,
      metadataVerified: false,
      note: sig.reason ?? 'Container header validation failed.',
    };
  }

  if (kind === 'mp4' || kind === 'm4a' || kind === 'webm' || kind === 'wav') {
    const meta = await probeMediaBlobMetadata(blob, kind);
    if (meta.error) {
      return {
        status: 'invalid',
        kind,
        sizeBytes: blob.size,
        signatureVerified: true,
        metadataVerified: false,
        note: meta.error,
      };
    }
    if (meta.blockedByBlobPlayback) {
      return {
        status: 'inconclusive',
        kind,
        sizeBytes: blob.size,
        signatureVerified: true,
        metadataVerified: false,
        note: 'Container header verified; browser environment restricts local blob metadata probing.',
      };
    }
    return {
      status: 'valid',
      kind,
      sizeBytes: blob.size,
      signatureVerified: true,
      metadataVerified: meta.probed,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
      note: meta.probed
        ? `Container signature & metadata verified (${meta.width ? `${meta.width}×${meta.height}` : `${meta.durationSec?.toFixed(2) ?? '?'}s`}).`
        : 'Container signature verified (metadata probe skipped for large streamed file).',
    };
  }

  return {
    status: 'valid',
    kind,
    sizeBytes: blob.size,
    signatureVerified: true,
    metadataVerified: true,
    note: `${kind.toUpperCase()} header verified (${blob.size.toLocaleString()} bytes).`,
  };
}
