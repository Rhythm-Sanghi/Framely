/**
 * Firefox with the Windows H.264 encoder can supply an avcC record with
 * duplicated SPS/PPS NAL headers. The in-band keyframe is intact. Restrict
 * repair to this exact one-SPS, one-PPS layout, including matching profile,
 * constraints and level. Never rewrite the encoded samples themselves.
 */
export function normalizeAvcConfig(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 18 || bytes[0] !== 1 || bytes[4] !== 3 || bytes[5] !== 1) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const spsSize = view.getUint16(6);
  const countOffset = 8 + spsSize;
  if (
    spsSize < 6 || countOffset + 6 > bytes.length ||
    bytes[8] !== 0x67 || bytes[9] !== 0x67 ||
    bytes[10] !== bytes[1] || bytes[11] !== bytes[2] || bytes[12] !== bytes[3] ||
    bytes[countOffset] !== 1
  ) return bytes;

  const ppsSize = view.getUint16(countOffset + 1);
  const ppsOffset = countOffset + 3;
  if (
    ppsOffset + ppsSize !== bytes.length ||
    bytes[ppsOffset] !== 0x68 || bytes[ppsOffset + 1] !== 0x68
  ) return bytes;

  const repaired = new Uint8Array(bytes.length - 2);
  repaired.set(bytes.subarray(0, 8));
  repaired.set(bytes.subarray(9, ppsOffset), 8);
  repaired.set(bytes.subarray(ppsOffset + 1), ppsOffset - 1);
  // Restore the reserved bits required by AVCDecoderConfigurationRecord.
  repaired[4] = 0xff;
  repaired[5] = 0xe1;
  const out = new DataView(repaired.buffer);
  out.setUint16(6, spsSize - 1);
  out.setUint16(countOffset, ppsSize - 1);
  return repaired;
}
