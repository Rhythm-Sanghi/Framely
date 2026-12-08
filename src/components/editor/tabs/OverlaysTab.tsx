import { useState } from 'react';
import {
  ShieldAlert,
  Search,
  ZoomIn,
  Square,
  ArrowUpRight,
  Type,
  Sparkles,
  Trash2,
  Loader2,
  Grid,
  Flag,
  Copy,
  UserCheck,
  BarChart3,
  Plus,
} from 'lucide-react';
import { loadMediaBlob } from '../../../db/database';
import { scanFrameForSensitiveText } from '../../../engine/analysis/privacyScanner';
import { formatYouTubeChapters } from '../../../engine/compositor/retentionRenderer';
import { mapTimelineToSource } from '../../../engine/compositor/timelineMath';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_LOWER_THIRD,
  DEFAULT_RETENTION_BAR,
  type AnnotationType,
} from '../../../types/project';
import { SliderField, ToggleField } from '../InspectorControls';

const OVERLAY_BUTTONS: { type: AnnotationType; label: string; icon: typeof ShieldAlert }[] = [
  { type: 'privacy-blur', label: 'Privacy Blur', icon: ShieldAlert },
  { type: 'privacy-mosaic', label: 'Mosaic Box', icon: Grid },
  { type: 'loupe', label: 'Glass Loupe', icon: Search },
  { type: 'spotlight', label: 'Spotlight', icon: Sparkles },
  { type: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { type: 'box', label: 'Highlight Box', icon: Square },
  { type: 'text', label: 'Text Callout', icon: Type },
];

export function OverlaysTab() {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);

  const addAnnotation = useProjectStore((s) => s.addAnnotation);
  const updateAnnotation = useProjectStore((s) => s.updateAnnotation);
  const deleteAnnotation = useProjectStore((s) => s.deleteAnnotation);
  const setSelectedAnnotationId = useProjectStore((s) => s.setSelectedAnnotationId);
  const updateRetentionBar = useProjectStore((s) => s.updateRetentionBar);
  const updateLowerThird = useProjectStore((s) => s.updateLowerThird);
  const addChapter = useProjectStore((s) => s.addChapter);
  const updateChapter = useProjectStore((s) => s.updateChapter);
  const deleteChapter = useProjectStore((s) => s.deleteChapter);
  const addToast = useProjectStore((s) => s.addToast);

  const [section, setSection] = useState<'annotations' | 'retention'>('annotations');
  const [isScanning, setIsScanning] = useState(false);

  if (!project) return null;

  const annotations = project.annotations ?? [];
  const selected = annotations.find((a) => a.id === selectedAnnotationId) ?? null;
  const retentionBar = project.retentionBar ?? DEFAULT_RETENTION_BAR;
  const lowerThird = project.lowerThird ?? DEFAULT_LOWER_THIRD;
  const chapters = project.chapters ?? [];

  const handleAdd = (type: AnnotationType) => {
    const isSquare = type === 'loupe';
    addAnnotation({
      type,
      startTimeMs: currentTimeMs,
      endTimeMs: currentTimeMs + 3500,
      x: 0.35,
      y: 0.35,
      width: isSquare ? 0.22 : 0.26,
      height: isSquare ? 0.22 : 0.14,
      color: type === 'box' ? '#ef4444' : '#6366f1',
      text: type === 'text' ? 'Look here!' : undefined,
      magnification: type === 'loupe' ? 2.0 : undefined,
      blurStrength: type === 'privacy-blur' ? 16 : type === 'privacy-mosaic' ? 12 : undefined,
    });
  };

  const handleScanSensitive = async () => {
    setIsScanning(true);
    try {
      const rec = await loadMediaBlob(project.media.screenBlobId);
      if (!rec) return;

      const url = URL.createObjectURL(rec.blob);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.src = url;

      try {
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = () => reject(new Error('Failed to load frame'));
        });

        const mapping = mapTimelineToSource(project.clips, currentTimeMs);
        if (mapping) {
          video.currentTime = mapping.sourceTimeMs / 1000;
          await new Promise<void>((r) => {
            video.onseeked = () => r();
            setTimeout(r, 400);
          });
        }

        const proposals = await scanFrameForSensitiveText(video, currentTimeMs);
        if (proposals.length === 0) {
          addToast('No emails, API keys, or tokens detected in this frame.', 'info');
        } else {
          proposals.forEach((p) => addAnnotation(p));
          addToast(`Auto-placed ${proposals.length} privacy redaction box(es)!`, 'success');
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'OCR scan unavailable — add Privacy Blur or Mosaic boxes manually.',
        'error'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleCopyTimestamps = () => {
    if (chapters.length === 0) {
      addToast('Add chapter markers first (press M).', 'info');
      return;
    }
    const txt = formatYouTubeChapters(chapters);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(txt).catch(() => {});
    }
    addToast('Copied YouTube timestamps to clipboard!', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-900 border border-[#27272A]">
        <button
          onClick={() => setSection('annotations')}
          className={`py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
            section === 'annotations'
              ? 'bg-indigo-500 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Blur &amp; Loupe
        </button>
        <button
          onClick={() => setSection('retention')}
          className={`py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
            section === 'retention'
              ? 'bg-indigo-500 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Retention &amp; Chapters
        </button>
      </div>

      {section === 'annotations' ? (
        <>
          <button
            onClick={() => void handleScanSensitive()}
            disabled={isScanning}
            className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isScanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            {isScanning ? 'Scanning Frame (OCR)...' : 'Scan Frame for Emails / Keys'}
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            {OVERLAY_BUTTONS.map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.type}
                  onClick={() => handleAdd(btn.type)}
                  className="py-2 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center gap-1.5 text-left cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="truncate">{btn.label}</span>
                </button>
              );
            })}
          </div>

          {selected ? (
            <div className="p-3 rounded-xl bg-zinc-900/90 border border-indigo-500/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-indigo-300 capitalize">
                  {selected.type.replace('-', ' ')}
                </span>
                <button
                  onClick={() => deleteAnnotation(selected.id)}
                  className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-[11px] text-zinc-400">
                Drag directly on the video preview canvas to reposition this overlay.
              </p>

              {selected.type === 'text' && (
                <input
                  type="text"
                  value={selected.text ?? ''}
                  onChange={(e) => updateAnnotation(selected.id, { text: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                  placeholder="Callout text..."
                />
              )}

              {selected.type === 'loupe' && (
                <SliderField
                  label="Magnification"
                  value={selected.magnification ?? 2.0}
                  min={1.5}
                  max={3.0}
                  step={0.1}
                  unit="x"
                  onChange={(v) => updateAnnotation(selected.id, { magnification: v })}
                />
              )}

              {(selected.type === 'privacy-blur' || selected.type === 'privacy-mosaic') && (
                <SliderField
                  label={selected.type === 'privacy-blur' ? 'Blur Radius' : 'Mosaic Size'}
                  value={selected.blurStrength ?? 14}
                  min={6}
                  max={32}
                  unit="px"
                  onChange={(v) => updateAnnotation(selected.id, { blurStrength: v })}
                />
              )}

              <SliderField
                label="Width"
                value={Math.round(selected.width * 100)}
                min={5}
                max={80}
                unit="%"
                onChange={(v) => updateAnnotation(selected.id, { width: v / 100 })}
              />
              <SliderField
                label="Height"
                value={Math.round(selected.height * 100)}
                min={4}
                max={80}
                unit="%"
                onChange={(v) => updateAnnotation(selected.id, { height: v / 100 })}
              />

              {(selected.type === 'arrow' ||
                selected.type === 'box' ||
                selected.type === 'text' ||
                selected.type === 'spotlight') && (
                <label className="flex items-center justify-between">
                  <span className="text-zinc-400">Accent Color</span>
                  <input
                    type="color"
                    value={selected.color}
                    onChange={(e) => updateAnnotation(selected.id, { color: e.target.value })}
                    className="w-8 h-6 bg-transparent cursor-pointer"
                  />
                </label>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-zinc-800 text-center text-zinc-400">
              Add an overlay above or select one on the timeline to customize.
            </div>
          )}

          {annotations.length > 0 && (
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {annotations.map((ann) => (
                <button
                  key={ann.id}
                  onClick={() => setSelectedAnnotationId(ann.id)}
                  className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between cursor-pointer ${
                    ann.id === selectedAnnotationId
                      ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                  }`}
                >
                  <span className="capitalize flex items-center gap-1.5">
                    <ZoomIn className="w-3 h-3 text-indigo-400" />
                    {ann.type.replace('-', ' ')}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {(ann.startTimeMs / 1000).toFixed(1)}s–{(ann.endTimeMs / 1000).toFixed(1)}s
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          {/* Retention Progress Bar */}
          <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
            <div className="flex items-center gap-1.5 font-medium text-zinc-200">
              <BarChart3 className="w-3.5 h-3.5 text-indigo-400" />
              <span>Retention Progress Bar</span>
            </div>
            <ToggleField
              label="Show Progress Bar"
              checked={retentionBar.enabled}
              onChange={(v) => updateRetentionBar({ enabled: v })}
            />
            {retentionBar.enabled && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['top', 'bottom'] as const).map((pos) => (
                    <button
                      key={pos}
                      onClick={() => updateRetentionBar({ position: pos })}
                      className={`py-1.5 rounded-lg border capitalize cursor-pointer ${
                        retentionBar.position === pos
                          ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {pos} Edge
                    </button>
                  ))}
                </div>
                <SliderField
                  label="Bar Height"
                  value={retentionBar.heightPx}
                  min={3}
                  max={12}
                  unit="px"
                  onChange={(v) => updateRetentionBar({ heightPx: v })}
                />
                <ToggleField
                  label="Chapter Segments"
                  checked={retentionBar.segmentedByChapters}
                  onChange={(v) => updateRetentionBar({ segmentedByChapters: v })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between px-2 py-1 rounded bg-zinc-950 border border-zinc-800">
                    <span className="text-zinc-400">Start</span>
                    <input
                      type="color"
                      value={retentionBar.color}
                      onChange={(e) => updateRetentionBar({ color: e.target.value })}
                      className="w-6 h-5 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center justify-between px-2 py-1 rounded bg-zinc-950 border border-zinc-800">
                    <span className="text-zinc-400">End</span>
                    <input
                      type="color"
                      value={retentionBar.gradientColor}
                      onChange={(e) => updateRetentionBar({ gradientColor: e.target.value })}
                      className="w-6 h-5 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
              </>
            )}
          </div>

          {/* Speaker Lower-Third */}
          <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
            <div className="flex items-center gap-1.5 font-medium text-zinc-200">
              <UserCheck className="w-3.5 h-3.5 text-indigo-400" />
              <span>Speaker Lower-Third</span>
            </div>
            <ToggleField
              label="Show Intro Lower-Third"
              checked={lowerThird.enabled}
              onChange={(v) => updateLowerThird({ enabled: v })}
            />
            {lowerThird.enabled && (
              <>
                <input
                  type="text"
                  value={lowerThird.name}
                  onChange={(e) => updateLowerThird({ name: e.target.value })}
                  placeholder="Speaker Name"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
                <input
                  type="text"
                  value={lowerThird.role}
                  onChange={(e) => updateLowerThird({ role: e.target.value })}
                  placeholder="Role / @handle"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300"
                />
                <div className="grid grid-cols-3 gap-1">
                  {(['bottom-left', 'bottom-right', 'top-left'] as const).map((pos) => (
                    <button
                      key={pos}
                      onClick={() => updateLowerThird({ position: pos })}
                      className={`py-1 rounded border text-[10px] capitalize cursor-pointer ${
                        lowerThird.position === pos
                          ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                      }`}
                    >
                      {pos.replace('-', ' ')}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Chapter Markers */}
          <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-200 flex items-center gap-1.5">
                <Flag className="w-3.5 h-3.5 text-indigo-400" />
                Chapters ({chapters.length})
              </span>
              <button
                onClick={() => addChapter(currentTimeMs)}
                className="px-2 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                title="Mark Chapter (M)"
              >
                <Plus className="w-3 h-3" />
                Add (M)
              </button>
            </div>

            {chapters.length > 0 && (
              <>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {chapters.map((ch) => (
                    <div
                      key={ch.id}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800"
                    >
                      <span className="font-mono text-[10px] text-indigo-300 shrink-0">
                        {(ch.timeMs / 1000).toFixed(1)}s
                      </span>
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                        className="flex-1 bg-transparent text-xs text-zinc-200 focus:outline-none min-w-0"
                      />
                      <button
                        onClick={() => deleteChapter(ch.id)}
                        className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={handleCopyTimestamps}
                  className="w-full py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3 h-3 text-indigo-400" />
                  Copy YouTube Timestamps
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
