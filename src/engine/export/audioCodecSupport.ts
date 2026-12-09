export interface Mp4AudioCodecSupport {
  webCodecsCodec: 'mp4a.40.2' | 'opus';
  muxerCodec: 'aac' | 'opus';
  bitrate: number;
}

/**
 * Probes WebCodecs AudioEncoder for MP4-compatible audio codecs in priority order:
 * AAC-LC (`mp4a.40.2`) for universal hardware compatibility, falling back to
 * open-source Opus (`opus`) on unbranded Chromium builds without proprietary AAC.
 */
export async function findSupportedMp4AudioCodec(
  sampleRate = 48000,
  numberOfChannels = 2
): Promise<Mp4AudioCodecSupport | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  const candidates: Mp4AudioCodecSupport[] = [
    { webCodecsCodec: 'mp4a.40.2', muxerCodec: 'aac', bitrate: 192_000 },
    { webCodecsCodec: 'opus', muxerCodec: 'opus', bitrate: 128_000 },
  ];
  for (const candidate of candidates) {
    try {
      const check = await AudioEncoder.isConfigSupported({
        codec: candidate.webCodecsCodec,
        sampleRate,
        numberOfChannels,
        bitrate: candidate.bitrate,
      });
      if (check.supported) {
        return candidate;
      }
    } catch {
      // Try next audio codec candidate
    }
  }
  return null;
}
