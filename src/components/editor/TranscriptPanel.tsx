import { useEffect, useRef, useState } from 'react';
import {
  Download,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { loadMediaBlob } from '../../db/database';
import { decodeAudioFromBlob } from '../../engine/analysis/audioAnalyzer';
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

  const [modelId, setModelId] = useState<
    'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base'
  >('onnx-community/whisper-tiny.en');
  const [language, setLanguage] = useState('en');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [aiCache, setAiCache] = useState<AiModelCacheSummary | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const workerRef = useRef<Worker | null>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);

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
  const fillerCount = activeWords.filter((w) => w.isFiller).length;
  const captionConfig = project.captionConfig ?? DEFAULT_CAPTION_CONFIG;

  const handleTranscribe = async () => {
    setIsTranscribing(true);
    useProjectStore.getState().beginBusyOperation('ai');
    setProgressPct(0);
    setStatusText('Extracting audio for Whisper...');

    try {
      const rec = await loadMediaBlob(project.media.screenBlobId);
      if (!rec) throw new Error('Source media not found.');
      const decoded = await decodeAudioFromBlob(rec.blob);
      if (!decoded || decoded.length === 0) {
        throw new Error('No audio track detected in this video.');
      }

      const audio16k = await resampleTo16kMono(decoded);
      const worker = new Worker(
        new URL('../../workers/whisperWorker.ts', import.meta.url),
        { type: 'module' }
      );
      workerRef.current = worker;

      const words = await new Promise<TranscriptWord[]>((resolve, reject) => {
        worker.onmessage = (ev) => {
          const d = ev.data;
          if (d.type === 'STATUS') {
            setStatusText(d.status);
          } else if (d.type === 'PROGRESS') {
            setProgressPct(d.percent);
          } else if (d.type === 'DONE') {
            resolve(d.words as TranscriptWord[]);
          } else if (d.type === 'ERROR') {
            reject(new Error(d.error));
          }
        };
        worker.onerror = (err) => reject(new Error(err.message || 'Worker error'));
        worker.postMessage(
          { type: 'TRANSCRIBE', audio16k, modelId, language },
          [audio16k.buffer]
        );
      });

      if (useProjectStore.getState().project?.id !== project.id) return;
      void refreshAiCache();
      if (words.length === 0) {
        addToast('Whisper did not detect speech in this recording.', 'info');
        return;
      }
      setEditingWordId(null);
      setTranscript(words);
      const unit = words.some((word) => word.timing === 'phrase') ? 'phrase' : 'word';
      addToast(`Transcribed ${words.length} ${unit}${words.length === 1 ? '' : 's'} locally.`, 'success');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Transcription failed';
      const offlineHint = !navigator.onLine;
      addToast(
        offlineHint
          ? 'Whisper AI weights unavailable offline — connect once to cache the model, or import an .srt/.vtt subtitle file.'
          : rawMsg,
        'error'
      );
    } finally {
      workerRef.current?.terminate();
      workerRef.current = null;
      setIsTranscribing(false);
      useProjectStore.getState().endBusyOperation('ai');
    }
  };

  const handleCancelTranscription = () => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setIsTranscribing(false);
    setProgressPct(0);
    setStatusText('');
    addToast('Transcription cancelled.', 'info');
  };

  const handleRemoveFillers = () => {
    const fillerIds = activeWords.filter((w) => w.isFiller).map((w) => w.id);
    if (fillerIds.length === 0) {
      addToast('No filler words found.', 'info');
      return;
    }
    deleteTranscriptWordsAndCut(fillerIds);
    addToast(`Removed ${fillerIds.length} filler word(s) & cut video cleanly!`, 'success');
  };

  const downloadText = (content: string, ext: 'srt' | 'vtt') => {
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
            fillerCount > 0 ? (
              <Button
                variant="danger"
                size="sm"
                onClick={handleRemoveFillers}
              >
                Cut {fillerCount} Filler{fillerCount === 1 ? '' : 's'}
              </Button>
            ) : undefined
          }
        >
          {phraseTiming && (
            <p data-testid="caption-phrase-timing" className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Phrase timing is editable. Automatic word highlighting is unavailable for this result.
            </p>
          )}
          <div className="max-h-44 overflow-y-auto p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-wrap gap-1 leading-relaxed">
            {activeWords.map((w) => {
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
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <Button
              variant="subtle"
              size="sm"
              iconLeft={<Download className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => downloadText(exportTranscriptToSrt(transcript, project.clips), 'srt')}
            >
              Export .SRT
            </Button>
            <Button
              variant="subtle"
              size="sm"
              iconLeft={<Download className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => downloadText(exportTranscriptToVtt(transcript, project.clips), 'vtt')}
            >
              Export .VTT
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
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2 cursor-pointer shrink-0"
            >
              Clear cache
            </button>
          )}
        </div>

        <Button
          variant="primary"
          size="sm"
          className="w-full"
          loading={isTranscribing}
          iconLeft={!isTranscribing ? <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} /> : undefined}
          onClick={() => void handleTranscribe()}
        >
          {isTranscribing ? 'Transcribing...' : 'Generate AI Captions'}
        </Button>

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
