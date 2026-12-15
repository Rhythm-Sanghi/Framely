/**
 * Patches WebM EBML Segment Info Duration if Chrome produced a streaming WebM
 * with missing or Infinity duration, and falls back to probing via seeking.
 */
export async function fixWebmDuration(blob: Blob, fallbackDurationMs: number): Promise<{
  blob: Blob;
  durationMs: number;
}> {
  if (!blob.type.includes('webm') || blob.size === 0) {
    return { blob, durationMs: fallbackDurationMs };
  }

  try {
    // Only inspect and patch the first 16 KB EBML Segment Info header so multi-GB
    // (30+ minute) recordings never allocate a full duplicate ArrayBuffer in RAM.
    const headerLen = Math.min(blob.size, 16384);
    const buffer = await blob.slice(0, headerLen).arrayBuffer();
    const headerBytes = new Uint8Array(buffer);
    const patchedHeader = patchEbmlDuration(headerBytes, fallbackDurationMs);
    if (patchedHeader) {
      const parts: BlobPart[] = [patchedHeader.buffer as ArrayBuffer];
      if (blob.size > headerLen) {
        parts.push(blob.slice(headerLen));
      }
      return {
        blob: new Blob(parts, { type: blob.type }),
        durationMs: fallbackDurationMs,
      };
    }
  } catch {
    // Fallback to returning original blob with tracked duration
  }

  return { blob, durationMs: fallbackDurationMs };
}

/**
 * Scans the first 16KB of a WebM file for the Segment Info (0x1549A966),
 * TimecodeScale (0x2AD7B1), and Duration (0x4489) elements.
 * If Duration exists as a 4-byte or 8-byte float, updates it in-place.
 */
function patchEbmlDuration(bytes: Uint8Array, durationMs: number): Uint8Array | null {
  const scanLimit = Math.min(bytes.length, 16384);
  let timecodeScaleNs = 1_000_000; // default 1ms per tick

  // Find TimecodeScale: 0x2A 0xD7 0xB1
  for (let i = 0; i < scanLimit - 8; i++) {
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      const sizeByte = bytes[i + 3];
      const len = sizeByte & 0x7f;
      if (len >= 1 && len <= 4 && i + 4 + len <= scanLimit) {
        let val = 0;
        for (let j = 0; j < len; j++) {
          val = (val << 8) | bytes[i + 4 + j];
        }
        if (val > 0) timecodeScaleNs = val;
      }
      break;
    }
  }

  const durationInTicks = (durationMs * 1_000_000) / timecodeScaleNs;

  // Find Duration element: 0x44 0x89
  for (let i = 0; i < scanLimit - 12; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const sizeMarker = bytes[i + 2];
      // VINT size: 0x84 => 4 bytes float32, 0x88 => 8 bytes float64
      if (sizeMarker === 0x84 && i + 7 <= bytes.length) {
        const out = new Uint8Array(bytes);
        const view = new DataView(out.buffer, i + 3, 4);
        view.setFloat32(0, durationInTicks, false);
        return out;
      }
      if (sizeMarker === 0x88 && i + 11 <= bytes.length) {
        const out = new Uint8Array(bytes);
        const view = new DataView(out.buffer, i + 3, 8);
        view.setFloat64(0, durationInTicks, false);
        return out;
      }
    }
  }

  return null;
}

/**
 * Probes an HTMLVideoElement for accurate width, height, durationMs, video-frame decodability, and audio presence.
 */
export async function probeVideoMetadata(blob: Blob): Promise<{
  width: number;
  height: number;
  durationMs: number;
  hasAudio: boolean;
  hasVideoTrack: boolean;
}> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('error', onError);
        if (err) reject(err);
        else resolve();
      };
      const onReady = () => done();
      const onMeta = () => {
        // Resolve fast once video dimensions are known; only wait briefly for a first frame if dimensions are still 0
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          done();
          return;
        }
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          done();
          return;
        }
        setTimeout(() => {
          if (!settled && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
            done();
          }
        }, 500);
      };
      const onError = () => done(new Error('Unable to decode video stream or metadata.'));
      const timer = setTimeout(() => {
        if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
          done();
        } else {
          done(new Error('Timed out reading video metadata.'));
        }
      }, 6000);
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('error', onError);
    });

    let durationSec = video.duration;
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      // Chrome WebM Infinity workaround: seek to a large time
      video.currentTime = 1e7;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        setTimeout(resolve, 1200);
      });
      durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      video.currentTime = 0;
    }

    const rawWidth = video.videoWidth;
    const rawHeight = video.videoHeight;
    const hasVideoTrack = rawWidth > 0 && rawHeight > 0;
    const width = rawWidth || 1920;
    const height = rawHeight || 1080;

    // Detect audio presence via browser-specific properties or AudioContext fallback
    const vidAny = video as unknown as {
      mozHasAudio?: boolean;
      webkitAudioDecodedByteCount?: number;
      audioTracks?: { length: number };
    };
    let hasAudio =
      Boolean(vidAny.mozHasAudio) ||
      Boolean(vidAny.audioTracks && vidAny.audioTracks.length > 0) ||
      (typeof vidAny.webkitAudioDecodedByteCount === 'number' &&
        vidAny.webkitAudioDecodedByteCount > 0);

    if (!hasAudio && typeof AudioContext !== 'undefined') {
      try {
        const sampleSlice = await blob.slice(0, Math.min(blob.size, 8 * 1024 * 1024)).arrayBuffer();
        const audioCtx = new AudioContext();
        try {
          const decoded = await audioCtx.decodeAudioData(sampleSlice);
          hasAudio = decoded.numberOfChannels > 0 && decoded.length > 0;
        } catch {
          hasAudio = false;
        } finally {
          await audioCtx.close().catch(() => {});
        }
      } catch {
        hasAudio = false;
      }
    }

    return {
      width,
      height,
      durationMs: Math.round(durationSec * 1000),
      hasAudio,
      hasVideoTrack,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
