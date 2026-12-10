import { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Loader2,
  Trash2,
  Download,
  Upload,
  Cpu,
  Captions,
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
    <div className="space-y-4">
      {/* Whisper AI Controls */}
      <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-indigo-400" />
            On-Device Whisper AI
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
            WebGPU / WASM
          </span>
        </div>

        <select
          aria-label="Whisper transcription model"
          value={modelId}
          onChange={(e) =>
            setModelId(
              e.target.value as 'onnx-community/whisper-tiny.en' | 'onnx-community/whisper-base'
            )
          }
          disabled={isTranscribing}
          className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
        >
          <option value="onnx-community/whisper-tiny.en">Whisper Tiny EN (~40MB Fast)</option>
          <option value="onnx-community/whisper-base">Whisper Base Multilingual (~75MB)</option>
        </select>

        {modelId === 'onnx-community/whisper-base' && (
          <select
            aria-label="Transcription language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="en">English</option>
            <option value="hi">Hindi / Hinglish</option>
            <option value="es">Spanish</option>
            <option value="fr">French</option>
            <option value="de">German</option>
          </select>
        )}

        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span data-testid="whisper-cache-status">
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
              className="text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer"
            >
              Clear AI cache
            </button>
          )}
        </div>

        <button
          onClick={() => void handleTranscribe()}
          disabled={isTranscribing}
          className="w-full py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-medium flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
        >
          {isTranscribing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          {isTranscribing ? 'Transcribing...' : 'Generate AI Captions'}
        </button>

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
        <button
          data-testid="import-srt-btn"
          onClick={() => srtInputRef.current?.click()}
          className="w-full py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Upload className="w-3 h-3 text-zinc-400" />
          Import .SRT / .VTT Subtitles
        </button>

        {isTranscribing && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] text-zinc-400">
              <span className="truncate">{statusText}</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <button
              type="button"
              onClick={handleCancelTranscription}
              className="w-full py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] text-rose-200 cursor-pointer"
            >
              Cancel Transcription
            </button>
          </div>
        )}
      </div>

      {/* Doc-Style Video Editor */}
      {activeWords.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium">
              Edit Like a Doc ({activeWords.length} words)
            </span>
            {fillerCount > 0 && (
              <button
                onClick={handleRemoveFillers}
                className="px-2 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] text-rose-200 cursor-pointer"
              >
                Cut {fillerCount} Filler{fillerCount === 1 ? '' : 's'}
              </button>
            )}
          </div>

          <div className="max-h-44 overflow-y-auto p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-wrap gap-1 leading-relaxed">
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
                    className="w-20 px-1.5 py-0.5 rounded bg-zinc-900 border border-indigo-500 text-xs text-white"
                  />
                );
              }
              return (
                <span
                  key={w.id}
                  onClick={() => setCurrentTimeMs(w.startMs)}
                  onDoubleClick={() => setEditingWordId(w.id)}
                  className={`group inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-indigo-500 text-white font-semibold'
                      : w.isFiller
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                      : 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                  }`}
                  title="Click to seek • Double-click to edit"
                >
                  <span>{w.word}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteTranscriptWordsAndCut([w.id]);
                    }}
                    className="hidden group-hover:inline text-rose-300 hover:text-rose-100"
                    title="Delete word & cut from video"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </span>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => downloadText(exportTranscriptToSrt(transcript, project.clips), 'srt')}
              className="py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Export .SRT
            </button>
            <button
              onClick={() => downloadText(exportTranscriptToVtt(transcript, project.clips), 'vtt')}
              className="py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Export .VTT
            </button>
          </div>
        </div>
      )}

      {/* Caption Styling */}
      <div className="pt-3 border-t border-zinc-800 space-y-3">
        <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
          <Captions className="w-3.5 h-3.5 text-indigo-400" />
          <span>Caption Styling</span>
        </div>

        <ToggleField
          label="Show Burned-In Captions"
          checked={captionConfig.enabled}
          onChange={(v) => updateCaptionConfig({ enabled: v })}
        />

        <div className="grid grid-cols-2 gap-1.5">
          {CAPTION_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => updateCaptionConfig({ preset: p.id })}
              className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                captionConfig.preset === p.id
                  ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="space-y-1">
          <span className="text-[11px] text-zinc-400">Caption Font</span>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ['sans', 'Sans'],
                ['geometric', 'Geom'],
                ['mono', 'Mono'],
                ['serif', 'Serif'],
              ] as [CaptionFontFamily, string][]
            ).map(([fontId, label]) => (
              <button
                key={fontId}
                onClick={() => updateCaptionConfig({ fontFamily: fontId })}
                className={`py-1 rounded border text-[10px] font-medium cursor-pointer ${
                  (captionConfig.fontFamily ?? 'sans') === fontId
                    ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                }`}
              >
                {label}
              </button>
            ))}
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

        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800">
            <span className="text-zinc-400">Text</span>
            <input
              type="color"
              value={captionConfig.textColor}
              onChange={(e) => updateCaptionConfig({ textColor: e.target.value })}
              className="w-6 h-5 bg-transparent cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800">
            <span className="text-zinc-400">Accent</span>
            <input
              type="color"
              value={captionConfig.highlightColor}
              onChange={(e) => updateCaptionConfig({ highlightColor: e.target.value })}
              className="w-6 h-5 bg-transparent cursor-pointer"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
