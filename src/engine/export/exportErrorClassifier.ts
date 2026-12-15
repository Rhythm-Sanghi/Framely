export type ExportFailureKind =
  | 'abort'
  | 'permission'
  | 'storage'
  | 'source'
  | 'audio'
  | 'unsupported'
  | 'encoder'
  | 'runtime';

export interface ClassifiedExportFailure {
  kind: ExportFailureKind;
  message: string;
  canOfferWebmFallback: boolean;
}

export interface WebmFallbackDisclosure {
  reasonKind: 'unsupported' | 'encoder' | 'audio';
  title: string;
  summary: string;
  differences: string[];
  hasAudioWarning: boolean;
}

/**
 * Classifies export failures accurately so cancellation, storage/quota exhaustion,
 * permission denial, corrupt/missing sources, and programming errors are never
 * concealed behind a generic fallback.
 */
export function classifyExportError(err: unknown): ClassifiedExportFailure {
  if (err instanceof DOMException && err.name === 'AbortError') {
    return {
      kind: 'abort',
      message: 'Export cancelled.',
      canOfferWebmFallback: false,
    };
  }

  if (
    err instanceof TypeError ||
    err instanceof ReferenceError ||
    err instanceof RangeError ||
    err instanceof SyntaxError
  ) {
    return {
      kind: 'runtime',
      message: err.message || 'An internal export error occurred.',
      canOfferWebmFallback: false,
    };
  }

  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err || 'Export failed.');

  if (name === 'NotAllowedError' || name === 'SecurityError' || /permission denied|not allowed/i.test(msg)) {
    return {
      kind: 'permission',
      message: msg,
      canOfferWebmFallback: false,
    };
  }

  if (
    name === 'QuotaExceededError' ||
    /quota|storage|disk|origin-private|no space|failed writing streamed/i.test(msg)
  ) {
    return {
      kind: 'storage',
      message: msg,
      canOfferWebmFallback: false,
    };
  }

  if (
    /not found in IndexedDB|Could not load video blob|unable to create canvas|empty MP4 file|empty video file|failed to load source/i.test(
      msg
    )
  ) {
    return {
      kind: 'source',
      message: msg,
      canOfferWebmFallback: false,
    };
  }

  if (/AudioEncoder|cannot encode MP4 audio/i.test(msg)) {
    return {
      kind: 'audio',
      message: msg,
      canOfferWebmFallback: true,
    };
  }

  if (/WebCodecs H\.264 configuration is not supported|VideoEncoder.*unavailable/i.test(msg)) {
    return {
      kind: 'unsupported',
      message: msg,
      canOfferWebmFallback: true,
    };
  }

  if (/VideoEncoder|EncodingError|encoder|muxer|codec/i.test(msg) || name === 'EncodingError') {
    return {
      kind: 'encoder',
      message: msg,
      canOfferWebmFallback: true,
    };
  }

  return {
    kind: 'runtime',
    message: msg,
    canOfferWebmFallback: false,
  };
}

export function buildWebmFallbackDisclosure(
  reasonKind: 'unsupported' | 'encoder' | 'audio',
  detailMessage?: string,
  resolutionLabel = 'selected resolution'
): WebmFallbackDisclosure {
  const differences = [
    'Output format will be WebM (.webm, VP9/VP8 + Opus) instead of H.264 MP4 (.mp4).',
    'Encoding runs in real time via MediaRecorder (~1x video duration) and cannot stream directly to MP4 disk targets.',
    'All timeline edits, captions, zoom keyframes, camera layouts, Voice Enhance, voiceovers, music bed, and click SFX remain included via the shared compositor.',
  ];

  if (reasonKind === 'audio') {
    return {
      reasonKind,
      title: 'MP4 audio encoding is unavailable — export as WebM instead?',
      summary:
        detailMessage ||
        'This browser cannot encode AAC or Opus audio inside an MP4 container. WebM preserves full processed audio with Opus.',
      differences,
      hasAudioWarning: true,
    };
  }

  if (reasonKind === 'encoder') {
    return {
      reasonKind,
      title: 'H.264 MP4 encoder failed — switch to WebM fallback?',
      summary:
        detailMessage ||
        `Hardware and software H.264 MP4 encoding failed at ${resolutionLabel}. Your project and edits are untouched.`,
      differences,
      hasAudioWarning: false,
    };
  }

  return {
    reasonKind,
    title: 'WebCodecs H.264 MP4 is unavailable — export as WebM instead?',
    summary:
      detailMessage ||
      `This browser or device does not support WebCodecs H.264 MP4 encoding at ${resolutionLabel}.`,
    differences,
    hasAudioWarning: false,
  };
}
