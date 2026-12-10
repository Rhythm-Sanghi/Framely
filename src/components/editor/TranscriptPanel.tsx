import { useEffect, useRef, useState } from 'react';
import {
  Download,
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
import { Button, ColorSwatchPicker, InspectorSection, Progress, Select } from '../ui';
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
  { id: 'creator-pop', label: 'Creator Pop' },
  { id: 'apple-minimal', label: 'Apple Minimal' },
  { id: 'highlighter', label: 'Highlighter' },
  { id: 'subtitle-classic', label: 'Subtitle Classic' },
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
    };
  }, []);

  if (!project) return null;
  const transcript = project.transcript ?? [];
  const activeWords = transcript.filter((w) => !w.deleted);
  const fillerCount = activeWords.filter((w) => w.isFiller).length;
  const captionConfig = project.captionConfig ?? DEFAULT_CAPTION_CONFIG;

  const handleTranscribe = async () => {
    setIsTranscribing(true);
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

      setTranscript(words);
      void refreshAiCache();
      addToast(`Transcribed ${words.length} words locally!`, 'success');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Transcription failed';
      const offlineHint =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        /fetch|network|offline|download|failed to load/i.test(rawMsg);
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

  return (
    <div>
      {/* On-Device Whisper AI & Subtitles */}
      <InspectorSection
        title="On-Device Whisper AI"
        noBorder
        action={
          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--status-success)]/15 text-[var(--status-success-text)]">
            WebGPU / WASM
          </span>
        }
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

      {/* Doc-Style Video Editor */}
      {activeWords.length > 0 && (
        <InspectorSection
          title={`Transcript (${activeWords.length} words)`}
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
          <div className="max-h-44 overflow-y-auto p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-wrap gap-1 leading-relaxed">
            {activeWords.map((w) => {
              const isActive = currentTimeMs >= w.startMs && currentTimeMs <= w.endMs;
              if (editingWordId === w.id) {
                return (
                  <input
                    key={w.id}
                    autoFocus
                    defaultValue={w.word}
                    onBlur={(e) => {
                      updateTranscriptWord(w.id, { word: e.target.value.trim() || w.word });
                      setEditingWordId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        updateTranscriptWord(w.id, {
                          word: e.currentTarget.value.trim() || w.word,
                        });
                        setEditingWordId(null);
                      }
                    }}
                    className="w-20 px-1.5 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-input)] border border-[var(--border-focus)] text-xs text-[var(--text-primary)] outline-none"
                  />
                );
              }
              return (
                <span
                  key={w.id}
                  onClick={() => setCurrentTimeMs(w.startMs)}
                  onDoubleClick={() => setEditingWordId(w.id)}
                  className={`group inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-xs)] text-xs cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[var(--action-primary)] text-white font-medium'
                      : w.isFiller
                      ? 'bg-[var(--status-warning)]/18 text-[var(--status-warning-text)] border border-[var(--status-warning)]/35'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
                  }`}
                  title="Click to seek • Double-click to edit"
                >
                  <span>{w.word}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteTranscriptWordsAndCut([w.id]);
                    }}
                    aria-label={`Delete word ${w.word}`}
                    className="hidden group-hover:inline text-[var(--status-error-text)] hover:text-white cursor-pointer"
                    title="Delete word & cut from video"
                  >
                    <Trash2 className="w-2.5 h-2.5" strokeWidth={1.75} />
                  </button>
                </span>
              );
            })}
          </div>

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

      {/* Caption Styling */}
      <InspectorSection title="Caption Styling">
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
