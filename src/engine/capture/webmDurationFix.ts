import { readEbmlId, readEbmlVintSize, readUintBE } from './ebml';

/**
 * Non-destructive WebM EBML inspection, duration repair, and Cue seek-index derivation.
 * Ensures imported and recorded WebMs with missing Duration or Cues seek cleanly without
 * rewriting original user media destructively or requiring FFmpeg.
 */

export interface WebmInspection {
  isWebm: boolean;
  validStructure: boolean;
  hasDuration: boolean;
  hasCues: boolean;
  timecodeScaleNs: number;
  durationMs: number | null;
  videoTrackNumber: number;
  ebmlHeaderEnd: number;
  segmentPayloadStart: number;
  infoStart: number;
  infoEnd: number;
  tracksStart: number;
  tracksEnd: number;
  firstClusterOffset: number;
  clustersEndOffset: number;
  clusters: {
    fileOffset: number;
    timecodeTicks: number;
    sizeUnknown: boolean;
    declaredSize: number | null;
    headerLen: number;
    seekable: boolean;
  }[];
}

function writeUintBE(val: number, byteLen: number): Uint8Array {
  const out = new Uint8Array(byteLen);
  let v = Math.max(0, Math.floor(val));
  for (let i = byteLen - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return out;
}

function encodeEbmlVint8(size: number): Uint8Array {
  const out = writeUintBE(size, 8);
  out[0] |= 0x01;
  return out;
}

function encodeEbmlElement(idBytes: number[], payload: Uint8Array): Uint8Array {
  const sizeBytes = encodeEbmlVint8(payload.length);
  const out = new Uint8Array(idBytes.length + sizeBytes.length + payload.length);
  out.set(idBytes, 0);
  out.set(sizeBytes, idBytes.length);
  out.set(payload, idBytes.length + sizeBytes.length);
  return out;
}

function encodeShortVintElement(idBytes: number[], payload: Uint8Array): Uint8Array {
  const len = payload.length;
  let sizeBytes: Uint8Array;
  if (len < 0x7f) {
    sizeBytes = new Uint8Array([0x80 | len]);
  } else if (len < 0x3fff) {
    sizeBytes = new Uint8Array([0x40 | (len >> 8), len & 0xff]);
  } else {
    sizeBytes = encodeEbmlVint8(len);
  }
  const out = new Uint8Array(idBytes.length + sizeBytes.length + payload.length);
  out.set(idBytes, 0);
  out.set(sizeBytes, idBytes.length);
  out.set(payload, idBytes.length + sizeBytes.length);
  return out;
}

function minimalUintBytes(val: number): Uint8Array {
  if (val <= 0) return new Uint8Array([0]);
  const bytes: number[] = [];
  let v = Math.floor(val);
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return new Uint8Array(bytes);
}

// MediaRecorder can start a Cluster with audio followed by a dependent video
// frame. Only advertise a video seek point when its first video block is a key.
// If the prefix is inconclusive, the decoder can use the previous cue.
function startsWithVideoKeyframe(prefix: Uint8Array, pos: number, videoTrack: number): boolean {
  while (pos < prefix.length) {
    const id = readEbmlId(prefix, pos);
    if (!id || id.id === 0xa0 || id.id === 0x1f43b675) return false;
    const size = readEbmlVintSize(prefix, pos + id.len);
    if (!size || size.unknown) return false;
    const payload = pos + id.len + size.len;
    if (id.id === 0xa3) {
      const track = readEbmlVintSize(prefix, payload);
      if (!track || size.size < track.len + 3) return false;
      if (track.size === videoTrack) {
        const flags = payload + track.len + 2;
        return flags < prefix.length && (prefix[flags] & 0x80) !== 0;
      }
    }
    pos = payload + size.size;
  }
  return false;
}

/** Inspect metadata and seek points in bounded slices without loading the whole file. */
export async function inspectWebmMetadata(blob: Blob): Promise<WebmInspection> {
  const emptyResult: WebmInspection = {
    isWebm: false,
    validStructure: false,
    hasDuration: false,
    hasCues: false,
    timecodeScaleNs: 1_000_000,
    durationMs: null,
    videoTrackNumber: 1,
    ebmlHeaderEnd: 0,
    segmentPayloadStart: 0,
    infoStart: 0,
    infoEnd: 0,
    tracksStart: 0,
    tracksEnd: 0,
    firstClusterOffset: 0,
    clustersEndOffset: blob.size,
    clusters: [],
  };
  if (blob.size < 32) return emptyResult;

  const headSize = Math.min(blob.size, 262_144);
  const headBytes = new Uint8Array(await blob.slice(0, headSize).arrayBuffer());

  // 1. Verify EBML Header (0x1A45DFA3)
  const ebmlId = readEbmlId(headBytes, 0);
  if (!ebmlId || ebmlId.id !== 0x1a45dfa3) {
    return emptyResult;
  }
  const ebmlSize = readEbmlVintSize(headBytes, ebmlId.len);
  if (!ebmlSize || ebmlSize.unknown) {
    return { ...emptyResult, isWebm: true };
  }
  const ebmlHeaderEnd = ebmlId.len + ebmlSize.len + ebmlSize.size;

  // 2. Verify Segment (0x18538067)
  const segId = readEbmlId(headBytes, ebmlHeaderEnd);
  if (!segId || segId.id !== 0x18538067) {
    return { ...emptyResult, isWebm: true, ebmlHeaderEnd };
  }
  const segSize = readEbmlVintSize(headBytes, ebmlHeaderEnd + segId.len);
  if (!segSize) {
    return { ...emptyResult, isWebm: true, ebmlHeaderEnd };
  }
  const segmentPayloadStart = ebmlHeaderEnd + segId.len + segSize.len;
  const segmentEnd = segSize.unknown
    ? blob.size
    : Math.min(blob.size, segmentPayloadStart + segSize.size);

  let pos = segmentPayloadStart;
  let hasDuration = false;
  let hasCues = false;
  let timecodeScaleNs = 1_000_000;
  let durationMs: number | null = null;
  let videoTrackNumber = 1;
  let hasVideoTrackEntry = false;
  let firstAudioTrackNumber = 0;
  let infoStart = 0;
  let infoEnd = 0;
  let tracksStart = 0;
  let tracksEnd = 0;
  let firstClusterOffset = 0;

  while (pos + 2 < headBytes.length && pos < segmentEnd) {
    const elId = readEbmlId(headBytes, pos);
    if (!elId) break;
    const elSize = readEbmlVintSize(headBytes, pos + elId.len);
    if (!elSize) break;
    const payloadStart = pos + elId.len + elSize.len;

    if (elId.id === 0x1f43b675) {
      // Cluster reached
      firstClusterOffset = pos;
      break;
    }

    if (elSize.unknown) break;
    const elEnd = Math.min(segmentEnd, payloadStart + elSize.size);
    if (elEnd > headBytes.length) break;

    if (elId.id === 0x1549a966) {
      // Info
      infoStart = pos;
      infoEnd = elEnd;
      let p = payloadStart;
      while (p < elEnd) {
        const subId = readEbmlId(headBytes, p);
        if (!subId) break;
        const subSize = readEbmlVintSize(headBytes, p + subId.len);
        if (!subSize || subSize.unknown) break;
        const subPay = p + subId.len + subSize.len;
        const subEnd = Math.min(elEnd, subPay + subSize.size);
        if (subId.id === 0x2ad7b1 && subSize.size >= 1 && subSize.size <= 4) {
          const v = readUintBE(headBytes, subPay, subSize.size);
          if (v > 0) timecodeScaleNs = v;
        } else if (subId.id === 0x4489 && (subSize.size === 4 || subSize.size === 8)) {
          const dv = new DataView(headBytes.buffer, headBytes.byteOffset + subPay, subSize.size);
          const rawDur = subSize.size === 4 ? dv.getFloat32(0, false) : dv.getFloat64(0, false);
          if (Number.isFinite(rawDur) && rawDur > 0) {
            hasDuration = true;
            durationMs = Math.round((rawDur * timecodeScaleNs) / 1_000_000);
          }
        }
        p = subEnd;
      }
    } else if (elId.id === 0x1654ae6b) {
      // Tracks
      tracksStart = pos;
      tracksEnd = elEnd;
      let p = payloadStart;
      while (p < elEnd) {
        const subId = readEbmlId(headBytes, p);
        if (!subId) break;
        const subSize = readEbmlVintSize(headBytes, p + subId.len);
        if (!subSize || subSize.unknown) break;
        const subPay = p + subId.len + subSize.len;
        const subEnd = Math.min(elEnd, subPay + subSize.size);
        if (subId.id === 0xae) {
          // TrackEntry
          let tp = subPay;
          let trackNum = 0;
          let trackType = 0;
          while (tp < subEnd) {
            const tid = readEbmlId(headBytes, tp);
            if (!tid) break;
            const ts = readEbmlVintSize(headBytes, tp + tid.len);
            if (!ts || ts.unknown) break;
            const tpay = tp + tid.len + ts.len;
            const tend = Math.min(subEnd, tpay + ts.size);
            if (tid.id === 0xd7 && ts.size >= 1 && ts.size <= 4) {
              trackNum = readUintBE(headBytes, tpay, ts.size);
            } else if (tid.id === 0x83 && ts.size >= 1 && ts.size <= 2) {
              trackType = readUintBE(headBytes, tpay, ts.size);
            }
            tp = tend;
          }
          if (trackType === 1 && trackNum > 0 && !hasVideoTrackEntry) {
            videoTrackNumber = trackNum;
            hasVideoTrackEntry = true;
          } else if (trackType === 2 && trackNum > 0 && firstAudioTrackNumber === 0) {
            firstAudioTrackNumber = trackNum;
          }
        }
        p = subEnd;
      }
    } else if (elId.id === 0x1c53bb6b && elSize.size > 0) {
      hasCues = true;
    }

    pos = elEnd;
  }

  if (!hasVideoTrackEntry && firstAudioTrackNumber > 0) {
    videoTrackNumber = firstAudioTrackNumber;
  }

  // Bound memory even for large files and skip over compressed frame data.
  const clusters: WebmInspection['clusters'] = [];
  let clustersEndOffset = segmentEnd;
  if (firstClusterOffset > 0) {
    let cPos = firstClusterOffset;
    let guard = 0;
    while (cPos + 8 < segmentEnd && guard < 100_000) {
      guard++;
      const hdr = new Uint8Array(
        await blob.slice(cPos, Math.min(segmentEnd, cPos + (hasVideoTrackEntry ? 4096 : 32))).arrayBuffer()
      );
      const cid = readEbmlId(hdr, 0);
      if (!cid) break;
      const csize = readEbmlVintSize(hdr, cid.len);
      if (!csize) break;

      if (cid.id === 0x1c53bb6b && !csize.unknown) {
        if (csize.size > 0) hasCues = true;
        clustersEndOffset = Math.min(clustersEndOffset, cPos);
        break;
      }

      if (cid.id !== 0x1f43b675) {
        if (csize.unknown) break;
        cPos += cid.len + csize.len + csize.size;
        continue;
      }

      const payloadRel = cid.len + csize.len;
      let timecodeTicks = clusters.length > 0 ? clusters[clusters.length - 1].timecodeTicks : 0;
      const tcId = readEbmlId(hdr, payloadRel);
      if (tcId && tcId.id === 0xe7) {
        const tcSize = readEbmlVintSize(hdr, payloadRel + tcId.len);
        if (tcSize && !tcSize.unknown && payloadRel + tcId.len + tcSize.len + tcSize.size <= hdr.length) {
          timecodeTicks = readUintBE(hdr, payloadRel + tcId.len + tcSize.len, tcSize.size);
        }
      }
      clusters.push({
        fileOffset: cPos,
        timecodeTicks,
        sizeUnknown: csize.unknown,
        declaredSize: csize.unknown ? null : csize.size,
        headerLen: payloadRel,
        seekable: clusters.length === 0 || !hasVideoTrackEntry ||
          startsWithVideoKeyframe(
            csize.unknown ? hdr : hdr.subarray(0, payloadRel + csize.size),
            payloadRel,
            videoTrackNumber
          ),
      });

      if (csize.unknown) {
        // Scan forward in bounded slices for next Cluster (0x1F 0x43 0xB6 0x75) + Timecode (0xE7)
        let scanPos = cPos + payloadRel + 1;
        let foundNext = false;
        while (scanPos < segmentEnd) {
          const win = new Uint8Array(
            await blob.slice(scanPos, Math.min(segmentEnd, scanPos + 262_144)).arrayBuffer()
          );
          if (win.length < 8) break;
          for (let k = 0; k < win.length - 7; k++) {
            if (win[k] === 0x1f && win[k + 1] === 0x43 && win[k + 2] === 0xb6 && win[k + 3] === 0x75) {
              const nextSize = readEbmlVintSize(win, k + 4);
              if (nextSize && k + 4 + nextSize.len < win.length && win[k + 4 + nextSize.len] === 0xe7) {
                cPos = scanPos + k;
                foundNext = true;
                break;
              }
            }
          }
          if (foundNext) break;
          scanPos += Math.max(1, win.length - 16);
        }
        if (!foundNext) {
          // The final open-ended Cluster owns the remaining bytes. Advance the
          // cursor too, or the post-loop boundary check drops its entire payload.
          cPos = segmentEnd;
          break;
        }
      } else {
        cPos += payloadRel + csize.size;
      }
    }
    if (cPos <= segmentEnd && clustersEndOffset > cPos) {
      clustersEndOffset = cPos;
    }
  }

  // Estimate duration from Cluster timecodes if Info.Duration was absent
  if (durationMs === null && clusters.length > 0) {
    const firstTick = clusters[0].timecodeTicks;
    const lastTick = clusters[clusters.length - 1].timecodeTicks;
    const avgStepTicks =
      clusters.length >= 2
        ? Math.max(100, Math.min(4000, Math.round((lastTick - firstTick) / (clusters.length - 1))))
        : 500;
    const totalTicks = Math.max(100, lastTick - firstTick + avgStepTicks);
    durationMs = Math.round((totalTicks * timecodeScaleNs) / 1_000_000);
  }

  const validStructure = infoEnd > infoStart && tracksEnd > tracksStart && clusters.length > 0;
  return {
    isWebm: true,
    validStructure,
    hasDuration,
    hasCues,
    timecodeScaleNs,
    durationMs,
    videoTrackNumber,
    ebmlHeaderEnd,
    segmentPayloadStart,
    infoStart,
    infoEnd,
    tracksStart,
    tracksEnd,
    firstClusterOffset,
    clustersEndOffset,
    clusters,
  };
}

function buildInfoWithDuration(origInfoBytes: Uint8Array, durationTicks: number): Uint8Array {
  const id = readEbmlId(origInfoBytes, 0);
  const sz = id ? readEbmlVintSize(origInfoBytes, id.len) : null;
  if (!id || !sz) return origInfoBytes;

  const children: Uint8Array[] = [];
  let pos = id.len + sz.len;
  let replacedDuration = false;

  while (pos < origInfoBytes.length) {
    const subId = readEbmlId(origInfoBytes, pos);
    if (!subId) break;
    const subSize = readEbmlVintSize(origInfoBytes, pos + subId.len);
    if (!subSize || subSize.unknown) break;
    const subEnd = Math.min(origInfoBytes.length, pos + subId.len + subSize.len + subSize.size);
    if (subId.id === 0x4489) {
      const durBuf = new Uint8Array(8);
      new DataView(durBuf.buffer).setFloat64(0, durationTicks, false);
      children.push(encodeShortVintElement([0x44, 0x89], durBuf));
      replacedDuration = true;
    } else {
      children.push(origInfoBytes.subarray(pos, subEnd));
    }
    pos = subEnd;
  }

  if (!replacedDuration) {
    const durBuf = new Uint8Array(8);
    new DataView(durBuf.buffer).setFloat64(0, durationTicks, false);
    children.push(encodeShortVintElement([0x44, 0x89], durBuf));
  }

  const totalLen = children.reduce((s, c) => s + c.length, 0);
  const payload = new Uint8Array(totalLen);
  let off = 0;
  for (const c of children) {
    payload.set(c, off);
    off += c.length;
  }
  return encodeEbmlElement([0x15, 0x49, 0xa9, 0x66], payload);
}

function buildSeekHead(entries: { idBytes: number[]; positionInSegment: number }[]): Uint8Array {
  const seeks = entries.map(({ idBytes, positionInSegment }) => {
    const seekIdEl = encodeShortVintElement([0x53, 0xab], new Uint8Array(idBytes));
    const seekPosEl = encodeShortVintElement([0x53, 0xac], writeUintBE(positionInSegment, 8));
    const body = new Uint8Array(seekIdEl.length + seekPosEl.length);
    body.set(seekIdEl, 0);
    body.set(seekPosEl, seekIdEl.length);
    return encodeShortVintElement([0x4d, 0xbb], body);
  });
  const totalLen = seeks.reduce((s, x) => s + x.length, 0);
  const payload = new Uint8Array(totalLen);
  let off = 0;
  for (const s of seeks) {
    payload.set(s, off);
    off += s.length;
  }
  return encodeEbmlElement([0x11, 0x4d, 0x9b, 0x74], payload);
}

function buildCues(
  clusters: { newOffsetInSegment: number; timecodeTicks: number }[],
  trackNum: number
): Uint8Array {
  const trackEl = encodeShortVintElement([0xf7], minimalUintBytes(trackNum));
  const points = clusters.map((cl) => {
    const timeEl = encodeShortVintElement([0xb3], minimalUintBytes(cl.timecodeTicks));
    const posEl = encodeShortVintElement([0xf1], minimalUintBytes(cl.newOffsetInSegment));
    const trackPosBody = new Uint8Array(trackEl.length + posEl.length);
    trackPosBody.set(trackEl, 0);
    trackPosBody.set(posEl, trackEl.length);
    const trackPosEl = encodeShortVintElement([0xb7], trackPosBody);

    const pointBody = new Uint8Array(timeEl.length + trackPosEl.length);
    pointBody.set(timeEl, 0);
    pointBody.set(trackPosEl, timeEl.length);
    return encodeShortVintElement([0xbb], pointBody);
  });

  const totalLen = points.reduce((s, p) => s + p.length, 0);
  const payload = new Uint8Array(totalLen);
  let off = 0;
  for (const p of points) {
    payload.set(p, off);
    off += p.length;
  }
  return encodeEbmlElement([0x1c, 0x53, 0xbb, 0x6b], payload);
}

/**
 * Derives a non-destructive seekable WebM Blob with Duration, SeekHead, and Cues when missing.
 * Reuses original media cluster bytes via Blob slices without copying video frames in RAM.
 */
export async function ensureSeekableWebm(
  blob: Blob,
  knownDurationMs?: number
): Promise<{
  blob: Blob;
  durationMs: number;
  repaired: boolean;
  repairReason?: string;
}> {
  const inspection = await inspectWebmMetadata(blob);
  const resolvedDurationMs = Math.max(
    knownDurationMs ?? 0,
    inspection.durationMs ?? 0
  );

  if (!inspection.isWebm || !inspection.validStructure) {
    return {
      blob,
      durationMs: resolvedDurationMs,
      repaired: false,
    };
  }

  if (inspection.hasDuration && inspection.hasCues) {
    return {
      blob,
      durationMs: resolvedDurationMs,
      repaired: false,
    };
  }

  try {
    const ebmlHeader = new Uint8Array(await blob.slice(0, inspection.ebmlHeaderEnd).arrayBuffer());
    const origInfo = new Uint8Array(
      await blob.slice(inspection.infoStart, inspection.infoEnd).arrayBuffer()
    );
    const tracksBytes = new Uint8Array(
      await blob.slice(inspection.tracksStart, inspection.tracksEnd).arrayBuffer()
    );

    const durationTicks = Math.max(
      1,
      (resolvedDurationMs * 1_000_000) / Math.max(1, inspection.timecodeScaleNs)
    );
    const newInfo = buildInfoWithDuration(origInfo, durationTicks);

    // Build cluster slices, fixing unknown-size Cluster headers (01 FF..FF) to exact known sizes
    // so Chromium's Matroska demuxer cleanly separates the final Cluster from the appended Cues element.
    const clusterParts: BlobPart[] = [];
    const clusterNewOffsets: { timecodeTicks: number; relOffset: number }[] = [];
    let relCursor = 0;

    for (let i = 0; i < inspection.clusters.length; i++) {
      const cl = inspection.clusters[i];
      const nextBoundary =
        i + 1 < inspection.clusters.length
          ? inspection.clusters[i + 1].fileOffset
          : inspection.clustersEndOffset;
      if (cl.seekable) {
        clusterNewOffsets.push({ timecodeTicks: cl.timecodeTicks, relOffset: relCursor });
      }

      const payloadLen = Math.max(0, nextBoundary - (cl.fileOffset + cl.headerLen));
      const isTruncatedFinite =
        !cl.sizeUnknown && cl.declaredSize !== null && cl.declaredSize > payloadLen;

      if (cl.sizeUnknown || isTruncatedFinite) {
        const clusterHdr = new Uint8Array(12);
        clusterHdr.set([0x1f, 0x43, 0xb6, 0x75], 0);
        clusterHdr.set(encodeEbmlVint8(payloadLen), 4);
        clusterParts.push(clusterHdr.buffer as ArrayBuffer);
        clusterParts.push(blob.slice(cl.fileOffset + cl.headerLen, nextBoundary));
        relCursor += 12 + payloadLen;
      } else {
        const totalLen = Math.max(0, nextBoundary - cl.fileOffset);
        clusterParts.push(blob.slice(cl.fileOffset, nextBoundary));
        relCursor += totalLen;
      }
    }
    const clusterBytesLen = relCursor;

    // Placeholder SeekHead (fixed 8-byte positions so size is invariant)
    const dummySeekHead = buildSeekHead([
      { idBytes: [0x15, 0x49, 0xa9, 0x66], positionInSegment: 0 },
      { idBytes: [0x16, 0x54, 0xae, 0x6b], positionInSegment: 0 },
      { idBytes: [0x1c, 0x53, 0xbb, 0x6b], positionInSegment: 0 },
    ]);

    const infoOffsetInSeg = dummySeekHead.length;
    const tracksOffsetInSeg = infoOffsetInSeg + newInfo.length;
    const clustersOffsetInSeg = tracksOffsetInSeg + tracksBytes.length;
    const cuesOffsetInSeg = clustersOffsetInSeg + clusterBytesLen;

    const finalSeekHead = buildSeekHead([
      { idBytes: [0x15, 0x49, 0xa9, 0x66], positionInSegment: infoOffsetInSeg },
      { idBytes: [0x16, 0x54, 0xae, 0x6b], positionInSegment: tracksOffsetInSeg },
      { idBytes: [0x1c, 0x53, 0xbb, 0x6b], positionInSegment: cuesOffsetInSeg },
    ]);

    const cuesBytes = buildCues(
      clusterNewOffsets.map((cl) => ({
        timecodeTicks: cl.timecodeTicks,
        newOffsetInSegment: clustersOffsetInSeg + cl.relOffset,
      })),
      inspection.videoTrackNumber
    );

    const segmentPayloadLen =
      finalSeekHead.length + newInfo.length + tracksBytes.length + clusterBytesLen + cuesBytes.length;
    const segmentHeader = new Uint8Array(12);
    segmentHeader.set([0x18, 0x53, 0x80, 0x67], 0);
    segmentHeader.set(encodeEbmlVint8(segmentPayloadLen), 4);

    const derivedBlob = new Blob(
      [
        ebmlHeader.buffer as ArrayBuffer,
        segmentHeader.buffer as ArrayBuffer,
        finalSeekHead.buffer as ArrayBuffer,
        newInfo.buffer as ArrayBuffer,
        tracksBytes.buffer as ArrayBuffer,
        ...clusterParts,
        cuesBytes.buffer as ArrayBuffer,
      ],
      { type: blob.type || 'video/webm' }
    );

    const missingParts = [
      !inspection.hasDuration ? 'Duration' : null,
      !inspection.hasCues ? 'Cues' : null,
    ].filter(Boolean);

    return {
      blob: derivedBlob,
      durationMs: resolvedDurationMs,
      repaired: true,
      repairReason: `Derived non-destructive seekable WebM index (${missingParts.join(' & ')}) while preserving original source media.`,
    };
  } catch {
    return {
      blob,
      durationMs: resolvedDurationMs,
      repaired: false,
    };
  }
}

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

    // If Duration element (0x4489) was absent entirely, insert Duration + Cues non-destructively
    const repaired = await ensureSeekableWebm(blob, fallbackDurationMs);
    if (repaired.repaired) {
      const check = await probeVideoMetadata(repaired.blob).catch(() => null);
      if (check && check.hasVideoTrack && check.durationMs > 0) {
        return { blob: repaired.blob, durationMs: fallbackDurationMs };
      }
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
export async function probeVideoMetadata(blob: Blob, requireFrame = false): Promise<{
  width: number;
  height: number;
  durationMs: number;
  hasAudio: boolean;
  hasVideoTrack: boolean;
  pictureUnconfirmed: boolean;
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
      const onReady = () => {
        if (requireFrame && (!video.videoWidth || !video.videoHeight)) {
          done(new Error('No playable video frame was captured. Check the selected source and try again.'));
        } else {
          done();
        }
      };
      const onMeta = () => {
        if (requireFrame) return;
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
        if (requireFrame) {
          done(new Error('Cannot read a video frame. Check Projects for saved parts before recording again.'));
        } else if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
          done();
        } else {
          done(new Error('Timed out reading video metadata.'));
        }
      }, 6000);
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('error', onError);
    });

    // An encoder can emit a valid black frame when Stop precedes its first
    // picture. Check later samples only for dark openings, including fades.
    let pictureUnconfirmed = requireFrame && !hasVisiblePixels(video);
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

    let durationMs = Math.round(durationSec * 1000);
    if (durationMs <= 0 && (blob.type.includes('webm') || blob.size > 32)) {
      const ebml = await inspectWebmMetadata(blob).catch(() => null);
      if (ebml?.durationMs && ebml.durationMs > 0) {
        durationMs = ebml.durationMs;
      }
    }

    if (pictureUnconfirmed && durationMs > 0) {
      for (const fraction of [0.5, 0.9]) {
        const decoded = await new Promise<boolean>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            video.removeEventListener('seeked', done);
            resolve(!video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
          };
          const timer = setTimeout(done, 1000);
          video.addEventListener('seeked', done);
          video.currentTime = (durationMs / 1000) * fraction;
        });
        if (decoded && hasVisiblePixels(video)) {
          pictureUnconfirmed = false;
          break;
        }
      }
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
      durationMs,
      hasAudio,
      hasVideoTrack,
      pictureUnconfirmed,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

function hasVisiblePixels(video: HTMLVideoElement): boolean {
  const sample = document.createElement('canvas');
  sample.width = 64;
  sample.height = 36;
  const ctx = sample.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, sample.width, sample.height);
  const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
  return pixels.some((value, index) => index % 4 !== 3 && value > 4);
}
