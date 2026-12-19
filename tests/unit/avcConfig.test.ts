import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAvcConfig } from '../../src/engine/export/avcConfig.ts';

test('Windows AVC metadata matches the in-band SPS and PPS after repair', () => {
  const input = Buffer.from('0142c01f0301001a676742c01f95b014016e84000003000400000300f03682211b800100056868ca8f20', 'hex');
  const expected = '0142c01fffe100196742c01f95b014016e84000003000400000300f03682211b8001000468ca8f20';
  const output = normalizeAvcConfig(input);
  assert.equal(Buffer.from(output).toString('hex'), expected);
  assert.equal(normalizeAvcConfig(output), output);
  for (let end = 0; end < input.length; end++) {
    const partial = input.subarray(0, end);
    assert.equal(normalizeAvcConfig(partial), partial);
  }
  for (const offset of [1, 4, 5, 9, 35, 38]) {
    const other = Buffer.from(input);
    other[offset] ^= 1;
    assert.equal(normalizeAvcConfig(other), other);
  }
});
