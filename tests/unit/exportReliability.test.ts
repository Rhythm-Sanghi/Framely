import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDeferredOpfsBlobResult,
  pruneStaleOpfsTempFiles,
} from '../../src/engine/export/webcodecsExporter.ts';
import {
  buildWebmFallbackDisclosure,
  classifyExportError,
} from '../../src/engine/export/exportErrorClassifier.ts';

test('OPFS deferred export blob avoids full-file arrayBuffer duplication and cleans up only on disposal', async () => {
  const removed: string[] = [];
  let arrayBufferCalls = 0;

  const backingBlob = new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], {
    type: 'application/octet-stream',
  });

  // Spy on arrayBuffer() on a Blob subclass/mock to ensure full-file heap copy is never triggered
  const fakeFile = new Proxy(backingBlob, {
    get(target, prop, receiver) {
      if (prop === 'arrayBuffer') {
        return () => {
          arrayBufferCalls += 1;
          throw new Error('OPFS export must not call file.arrayBuffer()');
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as File;

  const oldName = `framely_stream_${Date.now() - 2 * 60 * 60 * 1000}_old.mp4`;
  const freshName = `framely_stream_${Date.now()}_active.mp4`;
  const store = new Map<string, File>([
    [oldName, fakeFile],
    [oldName + '.crswap', fakeFile],
    [freshName, fakeFile],
  ]);

  const fakeOpfsRoot = {
    async *entries(): AsyncIterable<[string, FileSystemHandle]> {
      for (const name of store.keys()) {
        yield [name, { kind: 'file', name } as FileSystemHandle];
      }
    },
    async getFileHandle(name: string) {
      const f = store.get(name);
      if (!f) throw new Error('File not found');
      return {
        kind: 'file',
        name,
        async getFile() {
          return f;
        },
      } as unknown as FileSystemFileHandle;
    },
    async removeEntry(name: string) {
      removed.push(name);
      store.delete(name);
    },
  } as unknown as FileSystemDirectoryHandle;

  await pruneStaleOpfsTempFiles(fakeOpfsRoot, undefined, async () => false);
  assert.deepEqual(removed, [oldName]);
  assert.equal(store.has(freshName), true);

  const res = await createDeferredOpfsBlobResult(fakeOpfsRoot, freshName);
  assert.equal(arrayBufferCalls, 0);
  assert.equal(res.blob.size, 8);
  assert.equal(res.blob.type, 'video/mp4');
  // Backing OPFS file remains alive until download consumers invoke cleanup()
  assert.equal(store.has(freshName), true);

  const headerBytes = new Uint8Array(await res.blob.slice(4, 8).arrayBuffer());
  assert.equal(new TextDecoder().decode(headerBytes), 'ftyp');

  await res.cleanup();
  assert.equal(store.has(freshName), false);
});

test('OPFS deferred export rejects empty 0-byte output files', async () => {
  const emptyFile = new Blob([], { type: 'video/mp4' }) as unknown as File;
  const fakeOpfsRoot = {
    async getFileHandle() {
      return { async getFile() { return emptyFile; } } as unknown as FileSystemFileHandle;
    },
    async removeEntry() {},
  } as unknown as FileSystemDirectoryHandle;

  await assert.rejects(
    () => createDeferredOpfsBlobResult(fakeOpfsRoot, 'framely_stream_empty.mp4'),
    /empty MP4 file/i
  );
});

test('exportErrorClassifier separates abort, storage, permission, source, runtime bugs, and codec failures', () => {
  assert.deepEqual(
    {
      kind: classifyExportError(new DOMException('Aborted', 'AbortError')).kind,
      fallback: classifyExportError(new DOMException('Aborted', 'AbortError')).canOfferWebmFallback,
    },
    { kind: 'abort', fallback: false }
  );

  assert.equal(
    classifyExportError(new DOMException('Quota exceeded', 'QuotaExceededError')).canOfferWebmFallback,
    false
  );
  assert.equal(
    classifyExportError(new Error('Failed writing streamed MP4 data to origin-private storage.')).kind,
    'storage'
  );
  assert.equal(
    classifyExportError(new DOMException('Permission denied', 'NotAllowedError')).kind,
    'permission'
  );
  assert.equal(
    classifyExportError(new Error('Source screen recording not found in IndexedDB.')).canOfferWebmFallback,
    false
  );
  assert.equal(
    classifyExportError(new TypeError("Cannot read properties of undefined (reading 'foo')")).canOfferWebmFallback,
    false
  );

  const unsupported = classifyExportError(
    new Error('WebCodecs H.264 configuration is not supported in this browser.')
  );
  assert.equal(unsupported.kind, 'unsupported');
  assert.equal(unsupported.canOfferWebmFallback, true);

  const audio = classifyExportError(new Error('Cannot encode MP4 audio in this browser'));
  assert.equal(audio.kind, 'audio');
  assert.equal(audio.canOfferWebmFallback, true);

  const encoder = classifyExportError(new Error('Hardware VideoEncoder failed during flush'));
  assert.equal(encoder.kind, 'encoder');
  assert.equal(encoder.canOfferWebmFallback, true);

  const disclosure = buildWebmFallbackDisclosure('encoder', 'Encoder crash', '1080p 60fps');
  assert.match(disclosure.title, /switch to WebM fallback/i);
  assert.ok(disclosure.differences.some((d) => d.includes('.webm')));
  assert.ok(disclosure.differences.some((d) => d.includes('real time')));
});

test('pruneStaleOpfsTempFiles preserves files held under cross-tab Web Locks regardless of age', async () => {
  const removed: string[] = [];
  const oldLocked = `framely_stream_${Date.now() - 3 * 60 * 60 * 1000}_tabB.mp4`;
  const oldOrphan = `framely_stream_${Date.now() - 3 * 60 * 60 * 1000}_dead.wav`;
  const store = new Set([oldLocked, oldOrphan]);

  const fakeOpfsRoot = {
    async *entries(): AsyncIterable<[string, FileSystemHandle]> {
      for (const name of store) {
        yield [name, { kind: 'file', name } as FileSystemHandle];
      }
    },
    async removeEntry(name: string) {
      removed.push(name);
      store.delete(name);
    },
  } as unknown as FileSystemDirectoryHandle;

  await pruneStaleOpfsTempFiles(fakeOpfsRoot, 30 * 60 * 1000, async (name) => name === oldLocked);
  assert.deepEqual(removed, [oldOrphan]);
  assert.equal(store.has(oldLocked), true);
  assert.equal(store.has(oldOrphan), false);
});
