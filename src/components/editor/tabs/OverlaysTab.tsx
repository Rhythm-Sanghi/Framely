import { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Grid,
  MousePointer2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Type,
  ZoomIn,
} from 'lucide-react';
import { loadMediaBlob } from '../../../db/database';
import {
  proposeSensitiveTextMasks,
  scanRangeForSensitiveText,
  type PrivacyRedactionType,
  type SensitiveOcrProposal,
} from '../../../engine/analysis/privacyScanner';
import {
  extractLumaFrameFromRgba,
  sampleVideoFramesRgba,
  suggestChaptersFromProject,
  trackOverlayRegionAcrossFrames,
  type ChapterSuggestion,
  type TrackedMaskSegmentResult,
} from '../../../engine/ai/smartEditing';
import { formatYouTubeChapters } from '../../../engine/compositor/retentionRenderer';
import { mapTimelineToSource } from '../../../engine/compositor/timelineMath';
import { getEditedDurationMs, useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_LOWER_THIRD,
  DEFAULT_RETENTION_BAR,
  type AnnotationType,
} from '../../../types/project';
import {
  Button,
  ColorSwatchPicker,
  EmptyState,
  IconButton,
  InspectorSection,
  SegmentedControl,
  TextInput,
} from '../../ui';
import { SliderField, ToggleField } from '../InspectorControls';

const OVERLAY_BUTTONS: { type: AnnotationType; label: string; icon: typeof ShieldAlert }[] = [
  { type: 'privacy-solid', label: 'Solid Mask', icon: ShieldCheck },
  { type: 'privacy-blur', label: 'Privacy Blur', icon: ShieldAlert },
  { type: 'privacy-mosaic', label: 'Mosaic Box', icon: Grid },
  { type: 'loupe', label: 'Glass Loupe', icon: Search },
  { type: 'spotlight', label: 'Spotlight', icon: Sparkles },
  { type: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { type: 'box', label: 'Highlight Box', icon: Square },
  { type: 'text', label: 'Text Callout', icon: Type },
];

const OVERLAY_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#596FC9', '#ffffff'];

export function OverlaysTab() {
  const project = useProjectStore((s) => s.project);
  const selectedAnnotationId = useProjectStore((s) => s.selectedAnnotationId);

  const addAnnotation = useProjectStore((s) => s.addAnnotation);
  const updateAnnotation = useProjectStore((s) => s.updateAnnotation);
  const duplicateAnnotation = useProjectStore((s) => s.duplicateAnnotation);
  const deleteAnnotation = useProjectStore((s) => s.deleteAnnotation);
  const setSelectedAnnotationId = useProjectStore((s) => s.setSelectedAnnotationId);
  const updateRetentionBar = useProjectStore((s) => s.updateRetentionBar);
  const updateLowerThird = useProjectStore((s) => s.updateLowerThird);
  const addChapter = useProjectStore((s) => s.addChapter);
  const applyChapterSuggestions = useProjectStore((s) => s.applyChapterSuggestions);
  const updateChapter = useProjectStore((s) => s.updateChapter);
  const deleteChapter = useProjectStore((s) => s.deleteChapter);
  const addToast = useProjectStore((s) => s.addToast);

  const [section, setSection] = useState<'annotations' | 'retention'>('annotations');
  const [isScanning, setIsScanning] = useState(false);
  const [scanScope, setScanScope] = useState<'frame' | 'range'>('frame');
  const [scanMaskStyle, setScanMaskStyle] = useState<PrivacyRedactionType>('privacy-solid');
  const [ocrProposals, setOcrProposals] = useState<SensitiveOcrProposal[]>([]);
  const [selectedProposalIds, setSelectedProposalIds] = useState<Set<string>>(() => new Set());
  const [isTrackingMask, setIsTrackingMask] = useState(false);
  const [trackedMaskPreview, setTrackedMaskPreview] = useState<TrackedMaskSegmentResult | null>(null);
  const [chapterSuggestions, setChapterSuggestions] = useState<ChapterSuggestion[]>([]);

  if (!project) return null;

  const annotations = project.annotations ?? [];
  const selected = annotations.find((a) => a.id === selectedAnnotationId) ?? null;
  const retentionBar = project.retentionBar ?? DEFAULT_RETENTION_BAR;
  const lowerThird = project.lowerThird ?? DEFAULT_LOWER_THIRD;
  const chapters = project.chapters ?? [];

  const handleAdd = (type: AnnotationType) => {
    const isSquare = type === 'loupe';
    const nowMs = useProjectStore.getState().currentTimeMs;
    addAnnotation({
      type,
      startTimeMs: nowMs,
      endTimeMs: nowMs + 3500,
      x: 0.35,
      y: 0.35,
      width: isSquare ? 0.22 : 0.26,
      height: isSquare ? 0.22 : 0.14,
      color:
        type === 'privacy-solid'
          ? '#09090b'
          : type === 'box'
          ? '#ef4444'
          : '#596FC9',
      text: type === 'text' ? 'Look here' : undefined,
      magnification: type === 'loupe' ? 2.0 : undefined,
      blurStrength: type === 'privacy-blur' ? 16 : type === 'privacy-mosaic' ? 12 : undefined,
    });
  };

  const handleScanSensitive = async () => {
    setIsScanning(true);
    useProjectStore.getState().beginBusyOperation('ai');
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

        const nowMs = useProjectStore.getState().currentTimeMs;
        let proposals: SensitiveOcrProposal[] = [];
        if (scanScope === 'range') {
          const totalMs = getEditedDurationMs(project.clips);
          proposals = await scanRangeForSensitiveText({
            video,
            clips: project.clips,
            startMs: 0,
            endMs: totalMs,
            overlayType: scanMaskStyle,
          });
        } else {
          const mapping = mapTimelineToSource(project.clips, nowMs);
          if (mapping) {
            video.currentTime = mapping.sourceTimeMs / 1000;
            await new Promise<void>((r) => {
              video.onseeked = () => r();
              setTimeout(r, 400);
            });
          }
          proposals = await proposeSensitiveTextMasks(video, nowMs, scanMaskStyle);
        }
        if (proposals.length === 0) {
          setOcrProposals([]);
          setSelectedProposalIds(new Set());
          addToast('No emails, API keys, or tokens detected in this frame.', 'info');
        } else {
          setOcrProposals(proposals);
          setSelectedProposalIds(new Set(proposals.map((p) => p.id)));
          addToast(
            `Found ${proposals.length} candidate region(s) — review and confirm below.`,
            'info'
          );
        }
      } finally {
        video.removeAttribute('src');
        video.load();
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
      useProjectStore.getState().endBusyOperation('ai');
    }
  };

  const handleApplyOcrProposals = () => {
    const picked = ocrProposals.filter((p) => selectedProposalIds.has(p.id));
    if (picked.length === 0) {
      addToast('Select at least one detected region or click Dismiss.', 'info');
      return;
    }
    for (const p of picked) {
      addAnnotation({
        ...p.segment,
        type: scanMaskStyle,
        color: scanMaskStyle === 'privacy-solid' ? '#09090b' : '#596FC9',
        blurStrength:
          scanMaskStyle === 'privacy-blur' ? 16 : scanMaskStyle === 'privacy-mosaic' ? 12 : undefined,
      });
    }
    setOcrProposals([]);
    setSelectedProposalIds(new Set());
    addToast(`Applied ${picked.length} privacy mask(s); adjust position or timing anytime.`, 'success');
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
    addToast('Copied YouTube timestamps to clipboard.', 'success');
  };

  return (
    <div>
      <div className="px-4 pt-3 pb-2 border-b border-[var(--divider-subtle)]">
        <SegmentedControl
          ariaLabel="Overlays section"
          value={section}
          onChange={setSection}
          className="w-full grid grid-cols-2"
          options={[
            { value: 'annotations', label: 'Blur & Loupe' },
            { value: 'retention', label: 'Retention & Chapters' },
          ]}
        />
      </div>

      {section === 'annotations' ? (
        <>
          <InspectorSection
            title="Privacy & Callouts"
            noBorder
            action={
              <Button
                variant="secondary"
                size="sm"
                loading={isScanning}
                iconLeft={!isScanning ? <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-warning-text)]" strokeWidth={1.75} /> : undefined}
                onClick={() => void handleScanSensitive()}
                aria-label={isScanning ? 'Scanning Frame (OCR)' : 'Auto-Scan Frame for Emails / Keys'}
                title="Scan current frame for emails, keys, or tokens via local OCR"
              >
                {isScanning ? 'Scanning...' : 'Auto-Scan'}
              </Button>
            }
          >
            <div className="grid grid-cols-2 gap-1.5">
              {OVERLAY_BUTTONS.map((btn) => {
                const Icon = btn.icon;
                return (
                  <button
                    key={btn.type}
                    type="button"
                    data-testid={`add-overlay-${btn.type}`}
                    onClick={() => handleAdd(btn.type)}
                    className="h-8 px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5 text-left cursor-pointer transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{btn.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <label htmlFor="ocr-mask-style" className="text-[var(--text-secondary)]">
                  Auto-Scan Style
                </label>
                <select
                  id="ocr-mask-style"
                  value={scanMaskStyle}
                  onChange={(e) => setScanMaskStyle(e.target.value as PrivacyRedactionType)}
                  className="h-7 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2 text-[11px] text-[var(--text-primary)]"
                >
                  <option value="privacy-solid">Solid Mask (Opaque)</option>
                  <option value="privacy-blur">Privacy Blur</option>
                  <option value="privacy-mosaic">Mosaic Box</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[var(--text-secondary)]">Scan Scope</span>
                <div className="flex items-center gap-1" role="group" aria-label="OCR scan scope">
                  {(['frame', 'range'] as const).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      aria-pressed={scanScope === sc}
                      onClick={() => setScanScope(sc)}
                      className={`px-2 py-0.5 rounded-[var(--radius-xs)] border text-[10px] capitalize cursor-pointer ${
                        scanScope === sc
                          ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {sc === 'frame' ? 'Frame' : 'Clip Keyframes'}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => useProjectStore.getState().setAiModelsModalOpen(true)}
                    className="ml-1 text-[10px] text-[var(--text-accent)] hover:underline cursor-pointer"
                  >
                    Model
                  </button>
                </div>
              </div>

              {ocrProposals.length > 0 && (
                <div
                  data-testid="ocr-review-panel"
                  className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/45 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      Review Detected ({ocrProposals.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOcrProposals([]);
                        setSelectedProposalIds(new Set());
                      }}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {ocrProposals.map((p) => {
                      const checked = selectedProposalIds.has(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex items-center gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer py-0.5"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedProposalIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(p.id);
                                else next.delete(p.id);
                                return next;
                              });
                            }}
                          />
                          <span className="px-1 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--text-accent)] shrink-0">
                            {p.reason}
                          </span>
                          <span className="font-mono truncate text-[var(--text-secondary)]">
                            {p.matchedText}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid="apply-ocr-proposals-btn"
                    onClick={handleApplyOcrProposals}
                    className="w-full"
                  >
                    Apply {selectedProposalIds.size} Selected Mask(s)
                  </Button>
                </div>
              )}

              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                Solid Mask applies opaque concealment in exported video. Auto-Scan assists detection
                and may miss sensitive text — review frames carefully. Editable .framely archives
                always retain original unredacted media.
              </p>
            </div>
          </InspectorSection>

          <InspectorSection title="Selected Overlay">
            {selected ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--status-warning-text)] capitalize">
                    {selected.type.replace('-', ' ')}
                  </span>
                  <div className="flex items-center gap-1">
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Duplicate overlay"
                      title="Duplicate overlay"
                      onClick={() => duplicateAnnotation(selected.id)}
                    >
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label="Delete overlay"
                      title="Delete overlay"
                      onClick={() => deleteAnnotation(selected.id)}
                      className="hover:text-[var(--status-error-text)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </IconButton>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <MousePointer2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Drag or resize directly on the preview stage.</span>
                </p>

                {selected.type === 'text' && (
                  <TextInput
                    label="Callout Text"
                    value={selected.text ?? ''}
                    onChange={(e) => updateAnnotation(selected.id, { text: e.target.value })}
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
                    unit="×"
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

                {selected.trackingUncertain && (
                  <div
                    role="alert"
                    data-testid="uncertain-mask-alert"
                    className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/12 border border-[var(--status-warning)]/40 space-y-1.5 text-[11px]"
                  >
                    <p className="font-medium text-[var(--status-warning-text)]">
                      Uncertain moving-mask range
                    </p>
                    <p className="text-[var(--text-secondary)] leading-snug">
                      {selected.trackingNote || 'Automatic 2D tracking paused here and held the last known mask position. Verify coverage before exporting.'}
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="mark-mask-reviewed-btn"
                      onClick={() =>
                        updateAnnotation(selected.id, {
                          trackingUncertain: false,
                          trackingNote: undefined,
                        })
                      }
                    >
                      Mark Reviewed
                    </Button>
                  </div>
                )}

                {(selected.type.startsWith('privacy-') ||
                  selected.type === 'box' ||
                  selected.type === 'spotlight') && (
                  <div className="pt-1 space-y-2 border-t border-[var(--divider-subtle)]">
                    <Button
                      variant="subtle"
                      size="sm"
                      className="w-full"
                      loading={isTrackingMask}
                      data-testid="track-mask-btn"
                      onClick={() => {
                        void (async () => {
                          setIsTrackingMask(true);
                          setTrackedMaskPreview(null);
                          try {
                            const rec = await loadMediaBlob(project.media.screenBlobId);
                            if (!rec) return;
                            const start = Math.max(0, selected.startTimeMs);
                            const end = Math.min(
                              getEditedDurationMs(project.clips),
                              Math.max(start + 500, Math.min(selected.endTimeMs, start + 4000))
                            );
                            const timesMs: number[] = [];
                            for (let t = start; t <= end; t += 250) timesMs.push(t);
                            const sampled = await sampleVideoFramesRgba({
                              videoBlob: rec.blob,
                              clips: project.clips,
                              timesMs,
                            });
                            const lumaFrames = sampled.map((s) =>
                              extractLumaFrameFromRgba(s.rgba, s.width, s.height, s.timeMs)
                            );
                            const result = trackOverlayRegionAcrossFrames({
                              frames: lumaFrames,
                              initialSegment: selected,
                            });
                            setTrackedMaskPreview(result);
                          } finally {
                            setIsTrackingMask(false);
                          }
                        })();
                      }}
                    >
                      Assist Motion Tracking (2D Patch)
                    </Button>
                    {trackedMaskPreview && (
                      <div
                        data-testid="track-mask-review"
                        className="p-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5 text-[11px]"
                      >
                        <p className="text-[var(--text-primary)]">
                          Generated {trackedMaskPreview.segments.length} step(s) to{' '}
                          {(trackedMaskPreview.trackedUntilMs / 1000).toFixed(1)}s.
                        </p>
                        {trackedMaskPreview.stopReason && (
                          <p className="text-[var(--status-warning-text)] leading-snug">
                            {trackedMaskPreview.stopReason}
                          </p>
                        )}
                        {trackedMaskPreview.segments.length > 0 && (
                          <div className="flex gap-1.5">
                            <Button
                              variant="primary"
                              size="sm"
                              data-testid="apply-tracked-mask-btn"
                              onClick={() => {
                                if (project.trackSettings?.overlays?.locked) {
                                  addToast('Overlays track is locked.', 'info');
                                  return;
                                }
                                deleteAnnotation(selected.id);
                                for (const seg of trackedMaskPreview.segments) {
                                  addAnnotation(seg);
                                }
                                setTrackedMaskPreview(null);
                                addToast('Applied tracked mask segments (Ctrl+Z to undo).', 'success');
                              }}
                            >
                              Apply
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setTrackedMaskPreview(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(selected.type === 'arrow' ||
                  selected.type === 'box' ||
                  selected.type === 'text' ||
                  selected.type === 'spotlight' ||
                  selected.type === 'privacy-solid') && (
                  <div className="space-y-1.5">
                    <span className="block text-xs text-[var(--text-secondary)]">Accent Color</span>
                    <ColorSwatchPicker
                      label="Overlay accent color"
                      value={selected.color}
                      presets={OVERLAY_COLORS}
                      onChange={(c) => updateAnnotation(selected.id, { color: c })}
                    />
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                icon={<ZoomIn className="w-4 h-4" strokeWidth={1.75} />}
                title="No Overlay Selected"
                description="Add an overlay above or select an existing block on the Overlays track."
              />
            )}

            {annotations.length > 0 && (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                {annotations.map((ann) => (
                  <button
                    key={ann.id}
                    type="button"
                    aria-pressed={ann.id === selectedAnnotationId}
                    onClick={() => setSelectedAnnotationId(ann.id)}
                    className={`w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-left text-xs flex items-center justify-between cursor-pointer transition-colors ${
                      ann.id === selectedAnnotationId
                        ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="capitalize font-medium inline-flex items-center gap-1.5">
                      <span>{ann.type.replace('-', ' ')}</span>
                      {ann.trackingUncertain && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--status-warning)]/15 text-[10px] text-[var(--status-warning-text)]">
                          Review
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                      {(ann.startTimeMs / 1000).toFixed(1)}s–{(ann.endTimeMs / 1000).toFixed(1)}s
                    </span>
                  </button>
                ))}
              </div>
            )}
          </InspectorSection>
        </>
      ) : (
        <>
          <InspectorSection title="Retention Progress Bar" noBorder>
            <ToggleField
              label="Show Progress Bar"
              checked={retentionBar.enabled}
              onChange={(v) => updateRetentionBar({ enabled: v })}
            />
            {retentionBar.enabled && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-1.5">
                  {(['top', 'bottom'] as const).map((pos) => {
                    const active = retentionBar.position === pos;
                    return (
                      <button
                        key={pos}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateRetentionBar({ position: pos })}
                        className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium capitalize cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {pos} Edge
                      </button>
                    );
                  })}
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
                <div className="space-y-1.5">
                  <span className="block text-xs text-[var(--text-secondary)]">Bar Accent</span>
                  <ColorSwatchPicker
                    label="Retention bar color"
                    value={retentionBar.color}
                    presets={['#596FC9', '#22C55E', '#F59E0B', '#EC4899', '#FFFFFF']}
                    onChange={(c) => updateRetentionBar({ color: c })}
                  />
                </div>
              </div>
            )}
          </InspectorSection>

          <InspectorSection title="Speaker Lower-Third">
            <ToggleField
              label="Show Intro Lower-Third"
              checked={lowerThird.enabled}
              onChange={(v) => updateLowerThird({ enabled: v })}
            />
            {lowerThird.enabled && (
              <div className="space-y-2.5 pt-1">
                <TextInput
                  label="Speaker Name"
                  value={lowerThird.name}
                  onChange={(e) => updateLowerThird({ name: e.target.value })}
                  placeholder="Speaker Name"
                />
                <TextInput
                  label="Role / Handle"
                  value={lowerThird.role}
                  onChange={(e) => updateLowerThird({ role: e.target.value })}
                  placeholder="Role / @handle"
                />
                <div className="grid grid-cols-3 gap-1">
                  {(['bottom-left', 'bottom-right', 'top-left'] as const).map((pos) => {
                    const active = lowerThird.position === pos;
                    return (
                      <button
                        key={pos}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateLowerThird({ position: pos })}
                        className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {pos.replace('-', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </InspectorSection>

          <InspectorSection
            title={`Chapters (${chapters.length})`}
            action={
              <div className="flex items-center gap-1">
                <Button
                  variant="subtle"
                  size="sm"
                  data-testid="suggest-chapters-btn"
                  onClick={() => {
                    const list = suggestChaptersFromProject(project);
                    if (list.length === 0) {
                      addToast('No distinct speech pauses, cuts, or action peaks found yet.', 'info');
                      return;
                    }
                    setChapterSuggestions(list);
                  }}
                >
                  Suggest
                </Button>
                <Button
                  variant="subtle"
                  size="sm"
                  iconLeft={<Plus className="w-3 h-3" strokeWidth={1.75} />}
                  onClick={() => addChapter(useProjectStore.getState().currentTimeMs)}
                  title="Mark Chapter (M)"
                >
                  Add (M)
                </Button>
              </div>
            }
          >
            {chapterSuggestions.length > 0 && (
              <div
                data-testid="chapter-suggestions-panel"
                className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/40 space-y-2 text-[11px] mb-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-primary)]">
                    Suggested Chapters ({chapterSuggestions.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setChapterSuggestions([])}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {chapterSuggestions.map((cs) => (
                    <div key={cs.id} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={cs.selected}
                        onChange={(e) =>
                          setChapterSuggestions((prev) =>
                            prev.map((item) =>
                              item.id === cs.id ? { ...item, selected: e.target.checked } : item
                            )
                          )
                        }
                      />
                      <span className="font-mono text-[10px] text-[var(--text-accent)] shrink-0">
                        {(cs.timeMs / 1000).toFixed(1)}s
                      </span>
                      <input
                        type="text"
                        value={cs.title}
                        onChange={(e) =>
                          setChapterSuggestions((prev) =>
                            prev.map((item) =>
                              item.id === cs.id ? { ...item, title: e.target.value } : item
                            )
                          )
                        }
                        className="flex-1 bg-[var(--bg-elevated)] rounded px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] min-w-0"
                      />
                    </div>
                  ))}
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  data-testid="apply-suggested-chapters-btn"
                  iconLeft={<Check className="w-3 h-3" />}
                  onClick={() => {
                    const chosen = chapterSuggestions.filter((c) => c.selected);
                    if (chosen.length === 0) return;
                    applyChapterSuggestions(
                      chosen.map((c) => ({ timeMs: c.timeMs, title: c.title }))
                    );
                    setChapterSuggestions([]);
                    addToast(`Added ${chosen.length} chapter(s) (Ctrl+Z to undo).`, 'success');
                  }}
                >
                  Apply Selected Chapters
                </Button>
              </div>
            )}
            {chapters.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Press <kbd className="font-mono text-[var(--text-secondary)]">M</kbd> on the timeline to drop a chapter marker.
              </p>
            ) : (
              <>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {chapters.map((ch) => (
                    <div
                      key={ch.id}
                      data-testid={`chapter-row-${ch.id}`}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    >
                      <button
                        type="button"
                        onClick={() => useProjectStore.getState().setCurrentTimeMs(ch.timeMs)}
                        title="Jump playhead to chapter"
                        className="font-mono tabular-nums text-[11px] text-[var(--status-success-text)] hover:underline shrink-0 cursor-pointer"
                      >
                        {(ch.timeMs / 1000).toFixed(1)}s
                      </button>
                      <input
                        type="text"
                        value={ch.title}
                        aria-label="Chapter title"
                        onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                        className="flex-1 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none min-w-0"
                      />
                      <button
                        type="button"
                        aria-label={`Move ${ch.title} to playhead`}
                        title="Move chapter to current playhead"
                        onClick={() =>
                          updateChapter(ch.id, {
                            timeMs: Math.round(useProjectStore.getState().currentTimeMs),
                          })
                        }
                        className="px-1.5 py-0.5 rounded text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
                      >
                        Set
                      </button>
                      <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label="Delete chapter"
                        title="Delete chapter"
                        onClick={() => deleteChapter(ch.id)}
                        className="hover:text-[var(--status-error-text)] shrink-0"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                      </IconButton>
                    </div>
                  ))}
                </div>
                <Button
                  variant="subtle"
                  size="sm"
                  className="w-full"
                  iconLeft={<Copy className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
                  onClick={handleCopyTimestamps}
                >
                  Copy YouTube Timestamps
                </Button>
              </>
            )}
          </InspectorSection>
        </>
      )}
    </div>
  );
}
