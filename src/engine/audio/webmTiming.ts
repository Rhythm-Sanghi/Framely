import { readEbmlId, readEbmlVintSize, readUintBE } from '../capture/ebml';

// Web Audio returns samples relative to the first audio packet. Media elements
// and the timeline use the common A/V origin. Read packet times before passing
// the array buffer to decodeAudioData (which detaches it).
export function webmAudioLeadInSeconds(bytes: Uint8Array): number {
  if (readEbmlId(bytes, 0)?.id !== 0x1a45dfa3) return 0;
  let scale = 1_000_000; // nanoseconds per tick
  let video = 0, audio = 0;
  let firstVideo: number | undefined;
  let firstAudio: number | undefined;
  let clusterTime: number | undefined;
  let number = 0, type = 0;
  // Skip compressed payloads. Only descend into recognized master elements.
  // An unknown-length Cluster terminates at the next Cluster, not at EOF.
  const stack: { id: number; end: number }[] = [{ id: 0, end: bytes.length }];
  let pos = 0;
  while (stack.length) {
    const parent = stack[stack.length - 1];
    if (pos === parent.end) {
      if (parent.id === 0xae) {
        if (type === 1 && !video) video = number;
        if (type === 2 && !audio) audio = number;
      }
      stack.pop();
      continue;
    }
    const tag = readEbmlId(bytes, pos);
    if (!tag) return 0;
    const id = tag.id;
    if (id === 0x1f43b675 && parent.id === 0x1f43b675) {
      stack.pop();
      continue;
    }
    const size = readEbmlVintSize(bytes, pos + tag.len);
    if (!size || (size.unknown && id !== 0x18538067 && id !== 0x1f43b675)) return 0;
    const start = pos + tag.len + size.len;
    const end = size.unknown ? parent.end : start + size.size;
    if (start > end || end > parent.end) return 0;
    const master =
      (parent.id === 0 && id === 0x18538067) || // Segment
      (parent.id === 0x18538067 && (id === 0x1549a966 || id === 0x1654ae6b || id === 0x1f43b675)) ||
      (parent.id === 0x1654ae6b && id === 0xae) || // TrackEntry
      (parent.id === 0x1f43b675 && id === 0xa0); // BlockGroup
    if (master) {
      if (id === 0xae) number = type = 0;
      if (id === 0x1f43b675) {
        if (!audio || !video) return 0;
        clusterTime = undefined;
      }
      stack.push({ id, end });
      pos = start;
      continue;
    }
    if (size.size > 0 && size.size <= 8) {
      const value = readUintBE(bytes, start, size.size);
      if (parent.id === 0x1549a966 && id === 0x2ad7b1) scale = value;
      if (parent.id === 0xae && id === 0xd7) number = value;
      if (parent.id === 0xae && id === 0x83) type = value;
      if (parent.id === 0x1f43b675 && id === 0xe7) clusterTime = value;
    }
    if ((parent.id === 0x1f43b675 && id === 0xa3) || (parent.id === 0xa0 && id === 0xa1)) {
      const track = readEbmlVintSize(bytes, start);
      if (clusterTime === undefined || !track || size.size <= track.len + 3) return 0;
      const rel = readUintBE(bytes, start + track.len, 2);
      const ticks = clusterTime + (rel >= 0x8000 ? rel - 0x10000 : rel);
      if (track.size === video) firstVideo ??= ticks;
      if (track.size === audio) firstAudio ??= ticks;
      if (firstVideo !== undefined && firstAudio !== undefined) {
        // If audio is earlier, its first sample already belongs at time zero.
        // Do not trim it or count a nonzero common start twice.
        return Math.max(0, firstAudio - firstVideo) * scale / 1e9;
      }
    }
    pos = end;
  }
  return 0;
}
