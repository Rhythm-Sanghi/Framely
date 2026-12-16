import { ArrayBufferTarget, Muxer, StreamTarget } from 'mp4-muxer';
import type { ExportRangeSpec, Project } from '../../types/project';
import {
  projectExpectsAudio,
  renderDeterministicExportAudio,
  type RenderedDeterministicAudio,
} from '../audio/audioProcessor';
import { findSupportedMp4AudioCodec } from './audioCodecSupport';
import { createBackgroundClock } from './exportClock';
import {
  resolveExportRange,
  type ExportDiagnostics,
} from './exportConfig';
import { sanitizeExportFilename } from './filenameUtils';
import { validateCompletedOutput, type OutputValidationResult } from './outputValidator';
import { createDeferredOpfsBlobResult, pruneStaleOpfsTempFiles } from './webcodecsExporter';

export type AudioOnlyFormat = 'wav' | 'm4a' | 'webm-opus';

export interface AudioOnlyExportOptions {
  format: AudioOnlyFormat;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  range?: ExportRangeSpec;
  outputFilename?: string;
}

export interface AudioOnlyProgress {
  phase: 'preparing' | 'audio' | 'muxing' | 'validating';
  percent: number;
  elapsedMs: number;
  etaMs: number;
  processedChunks?: number;
  totalChunks?: number;
}

export interface AudioOnlyExportResult {
  blob: Blob;
  filename: string;
  format: AudioOnlyFormat;
  sampleRate: 44100 | 48000;
  channels: 1 | 2;
  durationMs: number;
  elapsedMs: number;
  cleanup?: () => Promise<void>;
  diagnostics: ExportDiagnostics;
  validation: OutputValidationResult;
}

export function buildWavHeaderBytes(
  totalSamplesPerChannel: number,
  sampleRate: number,
  channels: 1 | 2,
  bitsPerSample = 16
): Uint8Array {
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = totalSamplesPerChannel * blockAlign;
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM format chunk size
  view.setUint16(20, 1, true); // IEEE 1 = Linear PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  return new Uint8Array(buffer);
}

export function encodePcmChunkToInt16Bytes(
  left: Float32Array,
  right: Float32Array,
  startSample: number,
  sampleCount: number,
  channels: 1 | 2
): Uint8Array {
  const out = new Uint8Array(sampleCount * channels * 2);
  const view = new DataView(out.buffer);
  let byteOffset = 0;

  for (let i = 0; i < sampleCount; i++) {
    const idx = startSample + i;
    const lClamped = Math.max(-1, Math.min(1, left[idx]));
    const lInt = lClamped < 0 ? Math.round(lClamped * 32768) : Math.round(lClamped * 32767);
    view.setInt16(byteOffset, lInt, true);
    byteOffset += 2;

    if (channels === 2) {
      const rClamped = Math.max(-1, Math.min(1, right[idx]));
      const rInt = rClamped < 0 ? Math.round(rClamped * 32768) : Math.round(rClamped * 32767);
      view.setInt16(byteOffset, rInt, true);
      byteOffset += 2;
    }
  }

  return out;
}

/**
 * Exports deterministic studio audio mix (project source + voiceovers + music + click SFX + DSP)
 * as chunked WAV PCM (streaming to OPFS when huge), M4A (AAC/Opus via WebCodecs), or WebM Opus.
 */
export async function exportAudioOnly(
  project: Project,
  options: AudioOnlyExportOptions,
  onProgress: (p: AudioOnlyProgress) => void,
  signal: AbortSignal
): Promise<AudioOnlyExportResult> {
  const startWall = performance.now();
  const baseFps = project.fps === 60 ? 60 : 30;
  const resolvedRange = resolveExportRange(project, options.range, baseFps);
  const baseName = options.outputFilename?.trim() || project.title || 'framely-audio';
  const clock = createBackgroundClock();

  onProgress({
    phase: 'preparing',
    percent: 2,
    elapsedMs: 0,
    etaMs: 0,
  });

  if (signal.aborted) {
    clock.dispose();
    throw new DOMException('Export cancelled', 'AbortError');
  }

  if (!projectExpectsAudio(project)) {
    clock.dispose();
    throw new Error(
      'No active audio source in this project. Enable clip audio, a voiceover, background music, or click SFX before exporting audio.'
    );
  }

  let opfsRoot: FileSystemDirectoryHandle | null = null;
  let opfsTempName: string | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;

  try {
    const mix: RenderedDeterministicAudio | null = await renderDeterministicExportAudio(project, {
      range:
        resolvedRange.mode === 'full'
          ? undefined
          : { startMs: resolvedRange.startMs, endMs: resolvedRange.endMs },
      sampleRate: options.sampleRate,
      channels: options.channels,
    });

    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    if (!mix || mix.totalSamples <= 0) {
      throw new Error('Rendered audio mix is empty for the selected range.');
    }

    if (options.format === 'wav') {
      const header = buildWavHeaderBytes(mix.totalSamples, mix.sampleRate, mix.channels, 16);
      const chunkSamples = 262_144; // ~1 MB stereo / 512 KB mono per slice
      const totalChunks = Math.max(1, Math.ceil(mix.totalSamples / chunkSamples));
      const estimatedBytes = 44 + mix.totalSamples * mix.channels * 2;
      const useOpfs =
        estimatedBytes > 64 * 1024 * 1024 &&
        typeof navigator !== 'undefined' &&
        typeof navigator.storage?.getDirectory === 'function';

      if (useOpfs) {
        try {
          opfsRoot = await navigator.storage.getDirectory();
          await pruneStaleOpfsTempFiles(opfsRoot);
          opfsTempName = `framely_stream_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.wav`;
          const handle = await opfsRoot.getFileHandle(opfsTempName, { create: true });
          opfsWritable = await handle.createWritable();
          await opfsWritable.write(new Uint8Array(header));
        } catch {
          opfsRoot = null;
          opfsTempName = null;
          opfsWritable = null;
        }
      }

      const blobParts: BlobPart[] = opfsWritable ? [] : [new Blob([new Uint8Array(header)], { type: 'audio/wav' })];
      let chunkIdx = 0;

      for (let offset = 0; offset < mix.totalSamples; offset += chunkSamples) {
        if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
        const count = Math.min(chunkSamples, mix.totalSamples - offset);
        const pcmChunk = encodePcmChunkToInt16Bytes(
          mix.left,
          mix.right,
          offset,
          count,
          mix.channels
        );
        if (opfsWritable) {
          await opfsWritable.write(new Uint8Array(pcmChunk));
        } else {
          blobParts.push(new Blob([new Uint8Array(pcmChunk)]));
        }
        chunkIdx++;
        const elapsedMs = performance.now() - startWall;
        onProgress({
          phase: 'audio',
          percent: Math.min(92, Math.round(15 + (chunkIdx / totalChunks) * 77)),
          elapsedMs,
          etaMs: Math.max(0, (elapsedMs / chunkIdx) * (totalChunks - chunkIdx)),
          processedChunks: chunkIdx,
          totalChunks,
        });
        await clock.yieldTick();
      }

      onProgress({
        phase: 'muxing',
        percent: 96,
        elapsedMs: performance.now() - startWall,
        etaMs: 0,
      });

      let wavBlob: Blob;
      let cleanup: (() => Promise<void>) | undefined;
      if (opfsWritable && opfsRoot && opfsTempName) {
        await opfsWritable.close();
        opfsWritable = null;
        const rootRef = opfsRoot;
        const nameRef = opfsTempName;
        const deferred = await createDeferredOpfsBlobResult(rootRef, nameRef);
        wavBlob = deferred.blob.slice(0, deferred.blob.size, 'audio/wav');
        cleanup = deferred.cleanup;
        opfsTempName = null;
      } else {
        wavBlob = new Blob(blobParts, { type: 'audio/wav' });
      }

      onProgress({
        phase: 'validating',
        percent: 98,
        elapsedMs: performance.now() - startWall,
        etaMs: 0,
      });
      const validation = await validateCompletedOutput(wavBlob, 'wav');
      if (validation.status === 'invalid') {
        await cleanup?.();
        throw new Error(validation.note);
      }

      const filename = sanitizeExportFilename(baseName, 'wav');
      return {
        blob: wavBlob,
        filename,
        format: 'wav',
        sampleRate: mix.sampleRate,
        channels: mix.channels,
        durationMs: resolvedRange.durationMs,
        elapsedMs: performance.now() - startWall,
        cleanup,
        diagnostics: {
          encoderLabel: `16-bit Linear PCM WAV (${mix.sampleRate / 1000} kHz ${mix.channels === 1 ? 'Mono' : 'Stereo'})`,
          encoderPath: 'pcm-wav',
          audioCodec: 'pcm_s16le',
          hardwareAccelerationRequested: false,
          hardwareAccelerationConfirmed: false,
          softwareFallbackUsed: false,
          exportDurationMs: performance.now() - startWall,
          warningNotes: [],
        },
        validation,
      };
    }

    if (options.format === 'm4a') {
      const codecSpec = await findSupportedMp4AudioCodec(mix.sampleRate, mix.channels);
      if (!codecSpec) {
        throw new Error(
          `M4A (${mix.sampleRate / 1000} kHz ${mix.channels === 1 ? 'Mono' : 'Stereo'}) WebCodecs AudioEncoder is unavailable in this browser. Choose WAV PCM instead.`
        );
      }

      let opfsWriteChain: Promise<void> = Promise.resolve();
      let opfsWriteErr: Error | null = null;
      if (
        mix.totalSamples > mix.sampleRate * 300 &&
        typeof navigator !== 'undefined' &&
        typeof navigator.storage?.getDirectory === 'function'
      ) {
        try {
          opfsRoot = await navigator.storage.getDirectory();
          await pruneStaleOpfsTempFiles(opfsRoot);
          opfsTempName = `framely_stream_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp4`;
          const handle = await opfsRoot.getFileHandle(opfsTempName, { create: true });
          opfsWritable = await handle.createWritable();
        } catch {
          opfsRoot = null;
          opfsTempName = null;
          opfsWritable = null;
        }
      }

      const muxer = opfsWritable
        ? new Muxer({
            target: new StreamTarget({
              chunked: true,
              chunkSize: 1024 * 1024,
              onData: (data, position) => {
                const copy = new Uint8Array(data);
                opfsWriteChain = opfsWriteChain
                  .then(async () => {
                    if (!opfsWritable || opfsWriteErr) return;
                    await opfsWritable.seek(position);
                    await opfsWritable.write(copy);
                  })
                  .catch((e) => {
                    opfsWriteErr ??= e instanceof Error ? e : new Error('OPFS audio write failed');
                  });
              },
            }),
            audio: {
              codec: codecSpec.muxerCodec,
              numberOfChannels: mix.channels,
              sampleRate: mix.sampleRate,
            },
            fastStart: false,
            firstTimestampBehavior: 'offset',
          })
        : new Muxer({
            target: new ArrayBufferTarget(),
            audio: {
              codec: codecSpec.muxerCodec,
              numberOfChannels: mix.channels,
              sampleRate: mix.sampleRate,
            },
            fastStart: 'in-memory',
            firstTimestampBehavior: 'offset',
          });

      let encError: Error | null = null;
      const audioEnc = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (err) => {
          encError = err instanceof Error ? err : new Error(String(err));
        },
      });

      try {
        audioEnc.configure({
          codec: codecSpec.webCodecsCodec,
          sampleRate: mix.sampleRate,
          numberOfChannels: mix.channels,
          bitrate: codecSpec.bitrate,
        });

        const chunkSize = codecSpec.muxerCodec === 'opus' ? 960 : 1024;
        const totalChunks = Math.max(1, Math.ceil(mix.totalSamples / chunkSize));
        let doneChunks = 0;

        for (let offset = 0; offset < mix.totalSamples; offset += chunkSize) {
          if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
          if (encError) throw encError;
          if (opfsWriteErr) throw opfsWriteErr;

          while (audioEnc.encodeQueueSize > 16) {
            if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
            await clock.waitMs(4);
          }

          const count = Math.min(chunkSize, mix.totalSamples - offset);
          const planar = new Float32Array(count * mix.channels);
          planar.set(mix.left.subarray(offset, offset + count), 0);
          if (mix.channels === 2) {
            planar.set(mix.right.subarray(offset, offset + count), count);
          }

          const data = new AudioData({
            format: 'f32-planar',
            sampleRate: mix.sampleRate,
            numberOfFrames: count,
            numberOfChannels: mix.channels,
            timestamp: Math.round((offset / mix.sampleRate) * 1_000_000),
            data: planar,
          });
          try {
            audioEnc.encode(data);
          } finally {
            data.close();
          }

          doneChunks++;
          if (doneChunks % 24 === 0 || doneChunks === totalChunks) {
            const elapsedMs = performance.now() - startWall;
            onProgress({
              phase: 'audio',
              percent: Math.min(92, Math.round(15 + (doneChunks / totalChunks) * 77)),
              elapsedMs,
              etaMs: Math.max(0, (elapsedMs / doneChunks) * (totalChunks - doneChunks)),
              processedChunks: doneChunks,
              totalChunks,
            });
            await clock.yieldTick();
          }
        }

        await audioEnc.flush();
        if (encError) throw encError;
        if (opfsWriteErr) throw opfsWriteErr;
      } finally {
        if (audioEnc.state !== 'closed') {
          try {
            audioEnc.close();
          } catch {
            // Ignore
          }
        }
      }

      onProgress({
        phase: 'muxing',
        percent: 96,
        elapsedMs: performance.now() - startWall,
        etaMs: 0,
      });
      muxer.finalize();

      let outBlob: Blob;
      let cleanup: (() => Promise<void>) | undefined;
      if (opfsWritable && opfsRoot && opfsTempName) {
        await opfsWriteChain;
        if (opfsWriteErr) throw opfsWriteErr;
        await opfsWritable.close();
        opfsWritable = null;
        const deferred = await createDeferredOpfsBlobResult(opfsRoot, opfsTempName);
        outBlob = deferred.blob.slice(0, deferred.blob.size, 'audio/mp4');
        cleanup = deferred.cleanup;
        opfsTempName = null;
      } else {
        const buf = (muxer.target as ArrayBufferTarget).buffer;
        outBlob = new Blob([buf], { type: 'audio/mp4' });
      }

      onProgress({
        phase: 'validating',
        percent: 98,
        elapsedMs: performance.now() - startWall,
        etaMs: 0,
      });
      const validation = await validateCompletedOutput(outBlob, 'm4a');
      if (validation.status === 'invalid') {
        await cleanup?.();
        throw new Error(validation.note);
      }

      return {
        blob: outBlob,
        filename: sanitizeExportFilename(baseName, 'm4a'),
        format: 'm4a',
        sampleRate: mix.sampleRate,
        channels: mix.channels,
        durationMs: resolvedRange.durationMs,
        elapsedMs: performance.now() - startWall,
        cleanup,
        diagnostics: {
          encoderLabel: `WebCodecs MP4 Audio (${codecSpec.muxerCodec.toUpperCase()} · ${mix.sampleRate / 1000} kHz ${mix.channels === 1 ? 'Mono' : 'Stereo'})`,
          encoderPath: 'webcodecs-m4a',
          audioCodec: codecSpec.muxerCodec,
          hardwareAccelerationRequested: false,
          hardwareAccelerationConfirmed: false,
          softwareFallbackUsed: false,
          exportDurationMs: performance.now() - startWall,
          warningNotes:
            codecSpec.muxerCodec === 'opus'
              ? ['Using Opus inside MP4 audio container because AAC encoder is unavailable in this browser.']
              : [],
        },
        validation,
      };
    }

    // Real-time WebM Opus audio-only fallback via AudioContext + MediaRecorder
    if (typeof AudioContext === 'undefined' || typeof MediaRecorder === 'undefined') {
      throw new Error('Opus WebM audio recording is unavailable in this browser. Choose WAV PCM instead.');
    }

    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) {
      throw new Error('Browser MediaRecorder does not support audio/webm Opus encoding.');
    }

    const audioCtx = new AudioContext({ sampleRate: mix.sampleRate });
    try {
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const audioBuf = audioCtx.createBuffer(mix.channels, mix.totalSamples, mix.sampleRate);
      audioBuf.copyToChannel(new Float32Array(mix.left), 0);
      if (mix.channels === 2) {
        audioBuf.copyToChannel(new Float32Array(mix.right), 1);
      }

      const src = audioCtx.createBufferSource();
      src.buffer = audioBuf;
      const dest = audioCtx.createMediaStreamDestination();
      src.connect(dest);

      const chunks: Blob[] = [];
      let recError: Error | null = null;
      const recorder = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: 128_000 });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = () => {
        recError ??= new Error('Opus audio MediaRecorder failed.');
      };

      const donePromise = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start();
      src.start();

      const targetMs = resolvedRange.durationMs;
      const playStart = performance.now();
      while (true) {
        if (signal.aborted) {
          if (recorder.state !== 'inactive') recorder.stop();
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (recError) {
          if (recorder.state !== 'inactive') recorder.stop();
          throw recError;
        }
        const elapsed = performance.now() - playStart;
        const pct = Math.min(92, Math.round(15 + (elapsed / Math.max(250, targetMs)) * 77));
        onProgress({
          phase: 'audio',
          percent: pct,
          elapsedMs: performance.now() - startWall,
          etaMs: Math.max(0, targetMs - elapsed),
        });
        if (elapsed >= targetMs) {
          await clock.waitMs(60);
          if (recorder.state !== 'inactive') recorder.stop();
          break;
        }
        await clock.waitMs(80);
      }

      await donePromise;
      dest.stream.getTracks().forEach((t) => t.stop());

      onProgress({
        phase: 'validating',
        percent: 98,
        elapsedMs: performance.now() - startWall,
        etaMs: 0,
      });

      const webmAudioBlob = new Blob(chunks, { type: mimeType });
      const validation = await validateCompletedOutput(webmAudioBlob, 'webm');
      if (validation.status === 'invalid') {
        throw new Error(validation.note);
      }

      return {
        blob: webmAudioBlob,
        filename: sanitizeExportFilename(baseName, 'webm'),
        format: 'webm-opus',
        sampleRate: mix.sampleRate,
        channels: mix.channels,
        durationMs: resolvedRange.durationMs,
        elapsedMs: performance.now() - startWall,
        diagnostics: {
          encoderLabel: `MediaRecorder Opus Audio (${mix.sampleRate / 1000} kHz ${mix.channels === 1 ? 'Mono' : 'Stereo'})`,
          encoderPath: 'mediarecorder-opus',
          audioCodec: 'opus',
          hardwareAccelerationRequested: false,
          hardwareAccelerationConfirmed: false,
          softwareFallbackUsed: false,
          exportDurationMs: performance.now() - startWall,
          warningNotes: ['Runs in realtime (~1x duration) via MediaRecorder Opus.'],
        },
        validation,
      };
    } finally {
      await audioCtx.close().catch(() => {});
    }
  } finally {
    if (opfsWritable) {
      await opfsWritable.abort().catch(() => {});
    }
    if (opfsRoot && opfsTempName) {
      await opfsRoot.removeEntry(opfsTempName).catch(() => {});
    }
    clock.dispose();
  }
}
