import { useEffect, useRef, useState } from 'react';
import {
  Download,
  GitMerge,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Split,
  Trash2,
  Upload,
} from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import { decodeAudioFromBlob } from '../../engine/analysis/audioAnalyzer';
import {
  detectContextualFillers,
  exportTranscriptToPlainText,
  mergeTranscriptChunks,
  mergeTranscriptEntryWithNext,
  splitAudioIntoChunks,
  splitTranscriptEntry,
  type FillerCandidate,
} from '../../engine/ai/captionSegmentation';
import { classifyLocalAiError, startLocalAiTask, type LocalAiTaskHandle } from '../../engine/ai/taskRunner';
import {
  clearAiModelCache,
  getAiModelCacheSummary,
  type AiModelCacheSummary,
} from '../../engine/storage/aiModelCache';
import {
  exportTranscriptToSrt,
  exportTranscriptToVtt,
  parseSrtOrVtt,
} from '../../engine/compositor/captionRenderer';
import { sanitizeExportFilename } from '../../engine/export/filenameUtils';
import { useProjectStore } from '../../store/useProjectStore';
import {
  DEFAULT_CAPTION_CONFIG,
  type CaptionFontFamily,
  type CaptionPreset,
  type TranscriptWord,
} from '../../types/project';
import { getClipDurationMs, mapTimelineToSource } from '../../engine/compositor/timelineMath';
import { Button, ColorSwatchPicker, InspectorSection, Progress, ScrubNumberField, Select } from '../ui';
import { SliderField, ToggleField } from './InspectorControls';

async function resampleTo16kMono(audioBuffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;
  const targetLen = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
  const offline = new OfflineAudioContext(1, targetLen, targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

const CAPTION_PRESETS: { id: CaptionPreset; label: string }[] = [
  { id: 'editorial-clean', label: 'Editorial Clean' },
  { id: 'apple-minimal', label: 'Apple Minimal' },
  { id: 'subtitle-classic', label: 'Subtitle Classic' },
  { id: 'highlighter', label: 'Highlighter' },
  { id: 'creator-pop', label: 'Creator Pop' },
  { id: 'karaoke-glow', label: 'Karaoke Glow' },
];

export function TranscriptPanel() {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const setTranscript = useProjectStore((s) => s.setTranscript);
  const updateTranscriptWord = useProjectStore((s) => s.updateTranscriptWord);
  const deleteTranscriptWordsAndCut = useProjectStore((s) => s.deleteTranscriptWordsAndCut);
  const updateCaptionConfig = useProjectStore((s) => s.updateCaptionConfig);
  const resetCaptionStyling = useProjectStore((s) => s.resetCaptionStyling);
  const addToast = useProjectStore((s) => s.addToast);

  const setEditingWordIdRef = useRef<((id: string | null) => void) | null>(null);
  const [modelId, setModelId] = useState<
    'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base'
  >('onnx-community/whisper-tiny.en');
  const [language, setLanguage] = useState('en');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [fillerReviewOpen, setFillerReviewOpen] = useState(false);
  const [selectedFillerIds, setSelectedFillerIds] = useState<string[]>([]);
  const [aiCache, setAiCache] = useState<AiModelCacheSummary | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const workerRef = useRef<Worker | null>(null);
  const activeTaskRef = useRef<LocalAiTaskHandle<TranscriptWord[]> | null>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  setEditingWordIdRef.current = setEditingWordId;

  const refreshAiCache = async () => {
    const summary = await getAiModelCacheSummary();
    setAiCache(summary);
  };

  useEffect(() => {
    void refreshAiCache();
    const syncOnline = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  if (!project) return null;
  const transcript = project.transcript ?? [];
  const activeWords = transcript.filter((w) => !w.deleted);
  const editingWord = activeWords.find((word) => word.id === editingWordId);
  const phraseTiming = activeWords.some((word) => word.timing === 'phrase');
  const timingLabel = phraseTiming ? 'phrase' : 'word';
  const sourceTimeMs = mapTimelineToSource(project.clips, currentTimeMs)?.sourceTimeMs ?? 0;
  const transcriptEndMs = Math.max(project.media.durationMs, activeWords.at(-1)?.endMs ?? 0);
  const fillerCandidates: FillerCandidate[] = detectContextualFillers(activeWords);
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleWords = normalizedSearch
    ? activeWords.filter((w) => w.word.toLowerCase().includes(normalizedSearch))
    : activeWords;
  const captionConfig = project.captionConfig ?? DEFAULT_CAPTION_CONFIG;

  const executeTranscribe = async () => {
    setConfirmOverwriteOpen(false);
    setIsTranscribing(true);
    setProgressPct(0);
    setStatusText('Extracting audio for Whisper...');

    let accumulatedWords: TranscriptWord[] = [];
    const targetProjectId = project.id;

    const handle = startLocalAiTask<TranscriptWord[]>({
      label: 'On-device transcription',
      projectId: targetProjectId,
      onProgress: (pct, msg) => {
        if (typeof pct === 'number') setProgressPct(pct);
        if (msg) setStatusText(msg);
      },
      run: async (ctx) => {
        let decoded: AudioBuffer | null = null;
        if (project.media.hasAudio !== false) {
          const rec = await loadMediaBlob(project.media.screenBlobId);
          if (rec) decoded = await decodeAudioFromBlob(rec.blob);
        }
        // Fallback to primary voiceover track when screen recording contains no audio
        if ((!decoded || decoded.length === 0) && project.voiceoverClips?.length) {
          const voRec = await loadMediaBlob(project.voiceoverClips[0].blobId);
          if (voRec) decoded = await decodeAudioFromBlob(voRec.blob);
        }
        if (!decoded || decoded.length === 0) {
          throw new Error('No decodable audio track detected in video or voiceover.');
        }

        const audio16k = await resampleTo16kMono(decoded);
        const slices = splitAudioIntoChunks(audio16k, 16000, 30, 4);

        const worker = new Worker(
          new URL('../../workers/whisperWorker.ts', import.meta.url),
          { type: 'module' }
        );
        workerRef.current = worker;

        const runSlice = (sliceSamples: Float32Array, chunkIdx: number, totalChunks: number) =>
          new Promise<TranscriptWord[]>((resolve, reject) => {
            if (ctx.signal.aborted) {
              reject(new DOMException('Transcription cancelled', 'AbortError'));
              return;
            }
            const onAbort = () => {
              worker.terminate();
              reject(new DOMException('Transcription cancelled', 'AbortError'));
            };
            ctx.signal.addEventListener('abort', onAbort, { once: true });

            worker.onmessage = (ev) => {
              const d = ev.data;
              if (d.type === 'STATUS') {
                const prefix = totalChunks > 1 ? `Chunk ${chunkIdx + 1}/${totalChunks}: ` : '';
                ctx.setProgress(null, `${prefix}${d.status}`);
              } else if (d.type === 'PROGRESS') {
                const chunkWeight = 100 / Math.max(1, totalChunks);
                const pct = Math.round(chunkIdx * chunkWeight + ((d.percent ?? 0) * chunkWeight) / 100);
                ctx.setProgress(pct);
              } else if (d.type === 'DONE') {
                ctx.signal.removeEventListener('abort', onAbort);
                resolve(d.words as TranscriptWord[]);
              } else if (d.type === 'ERROR') {
                ctx.signal.removeEventListener('abort', onAbort);
                reject(new Error(d.error));
              }
            };
            worker.onerror = (err) => {
              ctx.signal.removeEventListener('abort', onAbort);
              reject(new Error(err.message || 'Worker error'));
            };
            worker.postMessage(
              { type: 'TRANSCRIBE', audio16k: sliceSamples, modelId, language },
              [sliceSamples.buffer]
            );
          });

        try {
          for (const slice of slices) {
            if (ctx.signal.aborted || ctx.isStale()) break;
            if (slices.length > 1) {
              ctx.setProgress(
                Math.round((slice.index / slices.length) * 100),
                `Transcribing segment ${slice.index + 1} of ${slices.length}...`
              );
            }
            const sliceWords = await runSlice(slice.samples, slice.index, slices.length);
            accumulatedWords = mergeTranscriptChunks(accumulatedWords, sliceWords, slice.offsetMs, 4000);
            ctx.setProgress(Math.round(((slice.index + 1) / slices.length) * 100));
          }
        } finally {
          worker.terminate();
          if (workerRef.current === worker) workerRef.current = null;
        }

        return accumulatedWords;
      },
    });

    activeTaskRef.current = handle;

    try {
      const words = await handle.promise;
      if (useProjectStore.getState().project?.id !== targetProjectId) return;
      void refreshAiCache();
      if (words.length === 0) {
        addToast('Whisper did not detect speech in this recording.', 'info');
        return;
      }
      setEditingWordIdRef.current?.(null);
      setTranscript(words);
      const unit = words.some((word) => word.timing === 'phrase') ? 'phrase' : 'word';
      addToast(`Transcribed ${words.length} ${unit}${words.length === 1 ? '' : 's'} locally.`, 'success');
    } catch (err) {
      const classified = classifyLocalAiError(err);
      if (classified.kind === 'cancelled') {
        if (accumulatedWords.length > 0 && useProjectStore.getState().project?.id === targetProjectId) {
          setTranscript(accumulatedWords);
          addToast(
            `Cancelled remaining chunks; preserved ${accumulatedWords.length} transcribed cues.`,
            'info'
          );
        } else {
          addToast('Transcription cancelled.', 'info');
        }
      } else if (classified.kind !== 'stale') {
        const offlineHint = !navigator.onLine;
        addToast(
          offlineHint
            ? 'Whisper AI weights unavailable offline — connect once to cache the model, or import an .srt/.vtt subtitle file.'
            : classified.message,
          'error'
        );
      }
    } finally {
      activeTaskRef.current = null;
      workerRef.current?.terminate();
      workerRef.current = null;
      setIsTranscribing(false);
    }
  };

  const handleTranscribe = () => {
    if (activeWords.length > 0) {
      setConfirmOverwriteOpen(true);
      return;
    }
    void executeTranscribe();
  };

  const handleCancelTranscription = () => {
    activeTaskRef.current?.cancel();
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setIsTranscribing(false);
    setProgressPct(0);
    setStatusText('');
  };

  const handleRemoveFillers = () => {
    const ids =
      selectedFillerIds.length > 0
        ? selectedFillerIds
        : fillerCandidates.filter((f) => f.kind === 'hesitation').map((f) => f.wordId);
    if (ids.length === 0) {
      addToast('Select at least one filler candidate to cut.', 'info');
      return;
    }
    deleteTranscriptWordsAndCut(ids);
    setSelectedFillerIds([]);
    setFillerReviewOpen(false);
    addToast(`Removed ${ids.length} filler cue(s) & updated timeline cleanly!`, 'success');
  };

  const downloadText = (content: string, ext: 'srt' | 'vtt' | 'txt') => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeExportFilename(project.title || 'captions', ext, 'captions');
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSubtitleFile = async (file: File) => {
    try {
      if (file.size > 5 * 1024 * 1024) {
        addToast('Subtitle file exceeds 5 MB limit.', 'error');
        return;
      }
      const text = await file.text();
      const parsed = parseSrtOrVtt(text);
      if (parsed.length === 0) {
        addToast('No valid subtitle cues found in file.', 'error');
        return;
      }
      setTranscript(parsed);
      updateCaptionConfig({ enabled: true });
      addToast(`Imported ${parsed.length} words from ${file.name}`, 'success');
    } catch {
      addToast('Failed to parse subtitle file.', 'error');
    }
  };

  const seekToWord = (startMs: number, endMs: number) => {
    let timelineStartMs = 0;
    for (const clip of project.clips) {
      if (clip.isFreeze && clip.sourceStartMs >= startMs && clip.sourceStartMs < endMs) {
        setCurrentTimeMs(timelineStartMs);
        return;
      }
      const visibleStart = Math.max(startMs, clip.sourceStartMs);
      if (!clip.isFreeze && visibleStart < Math.min(endMs, clip.sourceEndMs)) {
        setCurrentTimeMs(timelineStartMs + (visibleStart - clip.sourceStartMs) / clip.speed);
        return;
      }
      timelineStartMs += getClipDurationMs(clip);
    }
  };

  return (
    <div>
      {/* Doc-Style Video Editor */}
      {activeWords.length > 0 && (
        <InspectorSection
          title={`Transcript (${activeWords.length} ${timingLabel}${activeWords.length === 1 ? '' : 's'})`}
          noBorder
          action={
            fillerCandidates.length > 0 ? (
              <Button
                variant="danger"
                size="sm"
                data-testid="review-fillers-btn"
                onClick={() => {
                  if (!fillerReviewOpen) {
                    setSelectedFillerIds(
                      fillerCandidates.filter((f) => f.kind === 'hesitation').map((f) => f.wordId)
                    );
                  }
                  setFillerReviewOpen((v) => !v);
                }}
              >
                {fillerReviewOpen
                  ? 'Close Fillers'
                  : `Find Fillers (${fillerCandidates.length})`}
              </Button>
            ) : undefined
          }
        >
          {phraseTiming && (
            <p data-testid="caption-phrase-timing" className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Phrase timing is editable. Automatic word highlighting is unavailable for this result.
            </p>
          )}
          <div className="relative">
            <Search className="w-3 h-3 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="transcript-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search transcript words..."
              aria-label="Search transcript"
              className="h-7 w-full rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-7 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            />
          </div>
          {fillerReviewOpen && fillerCandidates.length > 0 && (
            <div
              data-testid="filler-review-panel"
              className="p-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Review Filler Candidates</span>
                <button
                  type="button"
                  onClick={() => setSelectedFillerIds(fillerCandidates.map((c) => c.wordId))}
                  className="text-[var(--text-accent)] hover:underline cursor-pointer"
                >
                  Select all
                </button>
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1">
                {fillerCandidates.map((fc) => {
                  const checked = selectedFillerIds.includes(fc.wordId);
                  return (
                    <label
                      key={fc.wordId}
                      className="flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 rounded bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedFillerIds((prev) =>
                              e.target.checked
                                ? [...prev, fc.wordId]
                                : prev.filter((id) => id !== fc.wordId)
                            )
                          }
                        />
                        <span className="font-medium text-[var(--text-primary)] truncate">
                          &ldquo;{fc.word}&rdquo;
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                          {fc.kind === 'contextual' ? 'Review' : 'Filler'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.preventDefault();
                          seekToWord(fc.startMs, fc.endMs);
                        }}
                        className="font-mono text-[10px] text-[var(--text-accent)] hover:underline shrink-0 cursor-pointer"
                      >
                        {(fc.startMs / 1000).toFixed(1)}s
                      </button>
                    </label>
                  );
                })}
              </div>
              <Button
                variant="danger"
                size="sm"
                className="w-full"
                data-testid="cut-selected-fillers-btn"
                iconLeft={<Scissors className="w-3 h-3" strokeWidth={1.75} />}
                onClick={handleRemoveFillers}
              >
                Cut Selected ({selectedFillerIds.length})
              </Button>
            </div>
          )}
          <div className="max-h-44 overflow-y-auto p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-wrap gap-1 leading-relaxed">
            {visibleWords.map((w) => {
              const isActive = sourceTimeMs >= w.startMs && sourceTimeMs < w.endMs;
              return (
                <span key={w.id} className="group inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--bg-elevated)]">
                  <button
                    type="button"
                    data-testid="transcript-word"
                    aria-pressed={editingWordId === w.id}
                    onClick={() => {
                      seekToWord(w.startMs, w.endMs);
                      setEditingWordId(w.id);
                    }}
                    onDoubleClick={() => document.getElementById('caption-word-text')?.focus()}
                    className={`px-2 py-1 rounded-[var(--radius-xs)] text-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                      editingWordId === w.id
                        ? 'bg-[var(--bg-selected)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-focus)]'
                        : isActive
                        ? 'text-[var(--text-accent)] font-medium'
                        : w.isFiller
                        ? 'text-[var(--status-warning-text)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
                    }`}
                  >
                    {w.word}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTranscriptWordsAndCut([w.id])}
                    aria-label={`Delete word ${w.word}`}
                    className={`px-1.5 text-[var(--status-error-text)] hover:text-white cursor-pointer ${editingWordId === w.id ? 'inline-flex' : 'hidden group-hover:inline-flex'}`}
                    title="Delete word & cut from video"
                  >
                    <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                  </button>
                </span>
              );
            })}
          </div>

          {editingWord && (
            <div key={editingWord.id} className="space-y-2 border-l-2 border-[var(--border-focus)] pl-2.5">
              <label className="block text-xs text-[var(--text-secondary)]" htmlFor="caption-word-text">
                {editingWord.timing === 'phrase' ? 'Selected phrase' : 'Selected word'}
              </label>
              <input
                id="caption-word-text"
                defaultValue={editingWord.word}
                onBlur={(event) => {
                  const word = event.currentTarget.value.trim() || editingWord.word;
                  event.currentTarget.value = word;
                  if (word !== editingWord.word) updateTranscriptWord(editingWord.id, { word });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') event.currentTarget.value = editingWord.word;
                  if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
                }}
                className="h-8 w-full rounded-[var(--radius-xs)] border border-[var(--border-default)] bg-[var(--bg-input)] px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
              />
              <div aria-label="Caption timing in the source" role="group" className="flex flex-wrap gap-2">
                <ScrubNumberField label="Start" ariaLabel="Caption start" value={editingWord.startMs / 1000} min={0} max={Math.max(0, (editingWord.endMs - 10) / 1000)} unit="s" step={0.01} precision={2}
                  onChange={(seconds) => updateTranscriptWord(editingWord.id, { startMs: Math.round(seconds * 1000) })}
                />
                <ScrubNumberField label="End" ariaLabel="Caption end" value={editingWord.endMs / 1000} min={(editingWord.startMs + 10) / 1000} max={transcriptEndMs / 1000} unit="s" step={0.01} precision={2}
                  onChange={(seconds) => updateTranscriptWord(editingWord.id, { endMs: Math.round(seconds * 1000) })}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {editingWord.word.trim().includes(' ') && (
                  <Button
                    variant="subtle"
                    size="sm"
                    data-testid="split-caption-cue-btn"
                    iconLeft={<Split className="w-3 h-3" strokeWidth={1.75} />}
                    onClick={() => {
                      const next = splitTranscriptEntry(transcript, editingWord.id);
                      setTranscript(next);
                      setEditingWordId(`${editingWord.id}_a`);
                    }}
                  >
                    Split Cue
                  </Button>
                )}
                <Button
                  variant="subtle"
                  size="sm"
                  data-testid="merge-caption-cue-btn"
                  iconLeft={<GitMerge className="w-3 h-3" strokeWidth={1.75} />}
                  onClick={() => {
                    const next = mergeTranscriptEntryWithNext(transcript, editingWord.id);
                    if (next !== transcript) {
                      setTranscript(next);
                    }
                  }}
                >
                  Merge Next
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <Button
              variant="subtle"
              size="sm"
              iconLeft={<Download className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => downloadText(exportTranscriptToSrt(transcript, project.clips), 'srt')}
            >
              .SRT
            </Button>
            <Button
              variant="subtle"
              size="sm"
              iconLeft={<Download className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => downloadText(exportTranscriptToVtt(transcript, project.clips), 'vtt')}
            >
              .VTT
            </Button>
            <Button
              variant="subtle"
              size="sm"
              data-testid="export-txt-transcript-btn"
              iconLeft={<Download className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => downloadText(exportTranscriptToPlainText(transcript, project.clips), 'txt')}
            >
              .TXT
            </Button>
          </div>
        </InspectorSection>
      )}

      {/* On-Device Whisper AI & Subtitles */}
      <InspectorSection
        title="Generate or import captions"
        noBorder={activeWords.length === 0}
      >
        <Select
          aria-label="Whisper transcription model"
          value={modelId}
          onChange={(e) =>
            setModelId(
              e.target.value as 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base'
            )
          }
          disabled={isTranscribing}
        >
          <option value="onnx-community/whisper-tiny.en">Whisper Tiny EN (~40MB Fast)</option>
          <option value="onnx-community/whisper-base">Whisper Base Multilingual (~75MB)</option>
        </Select>

        {modelId === 'onnx-community/whisper-base' && (
          <Select
            aria-label="Transcription language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="en">English</option>
            <option value="hi">Hindi / Hinglish</option>
            <option value="es">Spanish</option>
            <option value="fr">French</option>
            <option value="de">German</option>
          </Select>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span data-testid="whisper-cache-status" className="truncate">
            {aiCache?.whisperCached
              ? `Cached locally (${aiCache.entryCount} file${aiCache.entryCount === 1 ? '' : 's'}) · Ready offline`
              : isOnline
              ? 'First run downloads weights once (~40–75 MB)'
              : 'Offline · Connect once or import .SRT/.VTT'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-ai-models-btn"
              onClick={() => useProjectStore.getState().setAiModelsModalOpen(true)}
              className="text-[var(--text-accent)] hover:underline underline-offset-2 cursor-pointer"
            >
              AI Models
            </button>
            {aiCache && aiCache.entryCount > 0 && (
              <button
                type="button"
                data-testid="clear-ai-cache-btn"
                onClick={async () => {
                  const removed = await clearAiModelCache();
                  await refreshAiCache();
                  addToast(
                    removed > 0
                      ? `Cleared ${removed} cached AI model file(s). Recordings are untouched.`
                      : 'No cached AI model files to clear.',
                    'info'
                  );
                }}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {confirmOverwriteOpen ? (
          <div
            data-testid="confirm-overwrite-captions"
            className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--status-warning)]/40 space-y-2 text-[11px]"
          >
            <p className="text-[var(--text-primary)] leading-snug">
              Replace existing transcript edits? (Undoable with Ctrl+Z)
            </p>
            <div className="flex items-center gap-1.5">
              <Button variant="primary" size="sm" onClick={() => void executeTranscribe()}>
                Replace Captions
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmOverwriteOpen(false)}>
                Keep Current
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="primary"
            size="sm"
            className="w-full"
            loading={isTranscribing}
            iconLeft={!isTranscribing ? <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} /> : undefined}
            onClick={handleTranscribe}
          >
            {isTranscribing ? 'Transcribing...' : 'Generate AI Captions'}
          </Button>
        )}

        <input
          ref={srtInputRef}
          data-testid="srt-file-input"
          type="file"
          accept=".srt,.vtt,text/vtt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportSubtitleFile(f);
            e.target.value = '';
          }}
        />
        <Button
          variant="subtle"
          size="sm"
          className="w-full"
          data-testid="import-srt-btn"
          iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
          onClick={() => srtInputRef.current?.click()}
        >
          Import .SRT / .VTT Subtitles
        </Button>

        {isTranscribing && (
          <div className="space-y-2 pt-1">
            <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
              <span className="truncate">{statusText}</span>
              <span className="font-mono">{progressPct}%</span>
            </div>
            <Progress value={progressPct} />
            <Button
              variant="danger"
              size="sm"
              className="w-full"
              onClick={handleCancelTranscription}
            >
              Cancel Transcription
            </Button>
          </div>
        )}
      </InspectorSection>

      {/* Caption Styling */}
      <InspectorSection
        title="Caption Styling"
        action={
          <Button
            variant="ghost"
            size="sm"
            data-testid="reset-caption-styling-btn"
            iconLeft={<RotateCcw className="w-3 h-3" strokeWidth={1.75} />}
            onClick={() => {
              resetCaptionStyling();
              addToast('Reset caption styling (transcript preserved)', 'info');
            }}
            title="Remove custom caption styling without deleting transcript text"
          >
            Reset Style
          </Button>
        }
      >
        <ToggleField
          label="Show Burned-In Captions"
          checked={captionConfig.enabled}
          onChange={(v) => updateCaptionConfig({ enabled: v })}
        />

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Caption preset style">
          {CAPTION_PRESETS.map((p) => {
            const active = captionConfig.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => updateCaptionConfig({ preset: p.id })}
                className={`h-8 px-2 rounded-[var(--radius-sm)] border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs text-[var(--text-secondary)]">Caption Font</span>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="Caption font family">
            {(
              [
                ['sans', 'Sans'],
                ['geometric', 'Geom'],
                ['mono', 'Mono'],
                ['serif', 'Serif'],
              ] as [CaptionFontFamily, string][]
            ).map(([fontId, label]) => {
              const active = (captionConfig.fontFamily ?? 'sans') === fontId;
              return (
                <button
                  key={fontId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateCaptionConfig({ fontFamily: fontId })}
                  className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <SliderField
          label="Font Size"
          value={captionConfig.fontSize}
          min={18}
          max={54}
          unit="px"
          onChange={(v) => updateCaptionConfig({ fontSize: v })}
        />
        <SliderField
          label="Vertical Position"
          value={captionConfig.verticalPosition}
          min={12}
          max={90}
          unit="%"
          onChange={(v) => updateCaptionConfig({ verticalPosition: v })}
        />
        <ToggleField
          label="Keep Inside Portrait Safe Zone"
          description="Keeps default/enabled captions above social UI margins on 9:16 and 4:5."
          checked={captionConfig.safeAreaAware !== false}
          onChange={(v) => updateCaptionConfig({ safeAreaAware: v })}
        />
        <SliderField
          label="Words Per Line"
          value={captionConfig.maxWordsPerLine}
          min={2}
          max={8}
          unit=""
          onChange={(v) => updateCaptionConfig({ maxWordsPerLine: v })}
        />
        <div className="space-y-1">
          <span className="block text-xs text-[var(--text-secondary)]">Max Lines per Caption</span>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Max lines per caption">
            {([1, 2] as const).map((lineCap) => {
              const active = (captionConfig.maxLines ?? 2) === lineCap;
              return (
                <button
                  key={lineCap}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateCaptionConfig({ maxLines: lineCap })}
                  className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {lineCap} {lineCap === 1 ? 'Line' : 'Lines'}
                </button>
              );
            })}
          </div>
        </div>
        <SliderField
          label="Max Chars Per Line"
          value={captionConfig.maxCharsPerLine ?? 42}
          min={22}
          max={64}
          unit=""
          onChange={(v) => updateCaptionConfig({ maxCharsPerLine: v })}
        />

        <div className="space-y-2 pt-1">
          <div className="space-y-1">
            <span className="block text-xs text-[var(--text-secondary)]">Text Color</span>
            <ColorSwatchPicker
              label="Caption text color"
              value={captionConfig.textColor}
              presets={['#FFFFFF', '#F7F7F5', '#E4E4E7', '#0C0C0E']}
              onChange={(c) => updateCaptionConfig({ textColor: c })}
            />
          </div>
          <div className="space-y-1">
            <span className="block text-xs text-[var(--text-secondary)]">Highlight Accent</span>
            <ColorSwatchPicker
              label="Caption highlight accent color"
              value={captionConfig.highlightColor}
              presets={['#596FC9', '#F59E0B', '#22C55E', '#EC4899', '#FFFFFF']}
              onChange={(c) => updateCaptionConfig({ highlightColor: c })}
            />
          </div>
        </div>
      </InspectorSection>
    </div>
  );
}
