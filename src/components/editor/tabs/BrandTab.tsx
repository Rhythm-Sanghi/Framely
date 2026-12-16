import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  History,
  Palette,
  Pencil,
  RotateCcw,
  Save,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { saveMediaBlob } from '../../../db/database';
import { buildShareablePresetUrl } from '../../../engine/presets/presetUrlCodec';
import { usePresetsStore } from '../../../store/usePresetsStore';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_BRAND_WATERMARK,
  DEFAULT_CANVAS_STYLE,
  MAX_PROJECT_SNAPSHOTS,
  type BrandPreset,
} from '../../../types/project';
import { Button, IconButton, InspectorSection, TextInput } from '../../ui';
import { SliderField, ToggleField } from '../InspectorControls';

export function BrandTab() {
  const project = useProjectStore((s) => s.project);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const updateWebcamConfig = useProjectStore((s) => s.updateWebcamConfig);
  const updateCaptionConfig = useProjectStore((s) => s.updateCaptionConfig);
  const updateCursorConfig = useProjectStore((s) => s.updateCursorConfig);
  const updateBrandWatermark = useProjectStore((s) => s.updateBrandWatermark);
  const createProjectSnapshot = useProjectStore((s) => s.createProjectSnapshot);
  const restoreProjectSnapshot = useProjectStore((s) => s.restoreProjectSnapshot);
  const deleteProjectSnapshot = useProjectStore((s) => s.deleteProjectSnapshot);
  const addToast = useProjectStore((s) => s.addToast);

  const presets = usePresetsStore((s) => s.presets);
  const loaded = usePresetsStore((s) => s.loaded);
  const loadPresets = usePresetsStore((s) => s.loadPresets);
  const saveFromProject = usePresetsStore((s) => s.saveFromProject);
  const renamePreset = usePresetsStore((s) => s.renamePreset);
  const duplicatePreset = usePresetsStore((s) => s.duplicatePreset);
  const removePreset = usePresetsStore((s) => s.removePreset);
  const importPresetJson = usePresetsStore((s) => s.importPresetJson);

  const [presetName, setPresetName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [previewPreset, setPreviewPreset] = useState<BrandPreset | null>(null);
  const [snapshotName, setSnapshotName] = useState('');
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loaded) void loadPresets();
  }, [loaded, loadPresets]);

  if (!project) return null;
  const watermark = project.brandWatermark ?? DEFAULT_BRAND_WATERMARK;
  const snapshots = project.snapshots ?? [];

  const handleSaveKit = async () => {
    const saved = await saveFromProject(presetName || `${project.title} Style`, project);
    setPresetName('');
    addToast(`Saved style "${saved.name}"`, 'success');
  };

  const handleApplyKit = (preset: BrandPreset) => {
    // Apply visual style without resetting aspectRatio or unrelated per-aspect compositions / timeline edits
    const { aspectRatio: _ignoredAspect, compositionByAspect: _ignoredComp, ...safeCanvas } =
      preset.canvasStyle;
    const { aspectPlacements: _ignoredPlace, ...safeWebcam } = preset.webcamConfig;
    updateCanvasStyle(safeCanvas);
    updateWebcamConfig(safeWebcam);
    updateCaptionConfig(preset.captionConfig);
    updateCursorConfig(preset.cursorConfig);
    if (preset.brandWatermark) updateBrandWatermark(preset.brandWatermark);
    setPreviewPreset(null);
    addToast(`Applied style "${preset.name}"`, 'success');
  };

  const handleResetAllVisualStyle = () => {
    updateCanvasStyle({
      backgroundType: DEFAULT_CANVAS_STYLE.backgroundType,
      gradientId: DEFAULT_CANVAS_STYLE.gradientId,
      solidColor: DEFAULT_CANVAS_STYLE.solidColor,
      customImageId: undefined,
      paddingPercent: DEFAULT_CANVAS_STYLE.paddingPercent,
      borderRadius: DEFAULT_CANVAS_STYLE.borderRadius,
      shadowIntensity: DEFAULT_CANVAS_STYLE.shadowIntensity,
      insetBorder: DEFAULT_CANVAS_STYLE.insetBorder,
      deviceFrame: DEFAULT_CANVAS_STYLE.deviceFrame,
      macWindowChrome: DEFAULT_CANVAS_STYLE.macWindowChrome,
      tiltIntensity: 0,
      noiseEnabled: false,
      animatedBackground: false,
    });
    addToast('Reset canvas visual styling (timeline edits and captions preserved)', 'info');
  };

  const handleExportJson = (preset: BrandPreset) => {
    const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.brandkit.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadLogo = async (file: File) => {
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      addToast('Please choose a valid logo image under 10 MB.', 'error');
      return;
    }
    const id = `logo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file, file.type);
    updateBrandWatermark({ enabled: true, logoBlobId: id });
    addToast('Corner brand logo uploaded.', 'success');
  };

  const handleCopyShareUrl = () => {
    try {
      const url = buildShareablePresetUrl(project, presetName || `${project.title} Look`);
      setLastShareUrl(url);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(url).catch(() => {});
      }
      addToast('Copied shareable preset link to clipboard.', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Could not encode preset link', 'error');
    }
  };

  return (
    <div>
      {/* Shareable Look URL */}
      <InspectorSection title="Share Look" noBorder>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Copy a portable URL capturing your current backdrop, corner radius, typography, and cursor styling.
        </p>

        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={handleCopyShareUrl}
          iconLeft={<Share2 className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
        >
          Copy Shareable Preset Link
        </Button>

        {lastShareUrl && (
          <div className="flex items-center gap-1.5">
            <TextInput
              readOnly
              value={lastShareUrl}
              aria-label="Shareable preset URL"
              onClick={(e) => e.currentTarget.select()}
              className="font-mono text-[11px]"
            />
            <IconButton
              variant="subtle"
              size="sm"
              aria-label="Copy URL"
              title="Copy URL"
              onClick={handleCopyShareUrl}
            >
              <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
            </IconButton>
          </div>
        )}
      </InspectorSection>

      {/* Saved Local Reusable Styles */}
      <InspectorSection
        title={`Saved Styles${presets.length > 0 ? ` (${presets.length})` : ''}`}
        action={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              data-testid="reset-visual-style-btn"
              onClick={handleResetAllVisualStyle}
              title="Reset background, padding, border radius, and device frame without deleting timeline edits"
            >
              <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
            </Button>
            <Button
              variant="subtle"
              size="sm"
              iconLeft={<Upload className="w-3 h-3" strokeWidth={1.75} />}
              onClick={() => jsonInputRef.current?.click()}
              title="Import style preset JSON"
            >
              Import
            </Button>
          </div>
        }
      >
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const p = await importPresetJson(await f.text());
              addToast(`Imported style "${p.name}"`, 'success');
              setPreviewPreset(p);
            } catch (err) {
              addToast(err instanceof Error ? err.message : 'Invalid style JSON', 'error');
            }
            e.target.value = '';
          }}
        />

        <div className="flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <TextInput
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Style name (e.g. Acme Dark)"
              aria-label="Reusable style name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveKit();
              }}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            data-testid="save-style-btn"
            iconLeft={<Save className="w-3.5 h-3.5" strokeWidth={1.75} />}
            onClick={() => void handleSaveKit()}
          >
            Save Style
          </Button>
        </div>

        {previewPreset && (
          <div
            data-testid="style-preview-card"
            className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/50 space-y-2 text-[11px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text-primary)] truncate">
                Preview: {previewPreset.name}
              </span>
              <button
                type="button"
                onClick={() => setPreviewPreset(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-[var(--text-secondary)] leading-snug">
              Backdrop: {previewPreset.canvasStyle.gradientId || previewPreset.canvasStyle.solidColor || 'default'} · Frame: {previewPreset.canvasStyle.deviceFrame ?? 'none'} · Pad: {previewPreset.canvasStyle.paddingPercent ?? 0}% · Captions: {previewPreset.captionConfig.preset ?? 'unchanged'}. Timeline clips and captions text stay intact.
            </p>
            <Button
              variant="primary"
              size="sm"
              className="w-full"
              onClick={() => handleApplyKit(previewPreset)}
            >
              Confirm &amp; Apply Style
            </Button>
          </div>
        )}

        {!loaded ? (
          <p className="text-xs text-[var(--text-muted)]">Loading saved styles...</p>
        ) : presets.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Save your current backdrop, frame, camera border, and caption look to reuse across projects without touching clips or text.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
            {presets.map((p) => (
              <div
                key={p.id}
                data-testid={`saved-style-row-${p.id}`}
                className="px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-1.5"
              >
                {renamingId === p.id ? (
                  <input
                    autoFocus
                    aria-label="Rename saved style"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={async () => {
                      const trimmed = renameDraft.trim();
                      setRenamingId(null);
                      if (trimmed && trimmed !== p.name) {
                        await renamePreset(p.id, trimmed);
                        addToast(`Renamed style to "${trimmed}"`, 'info');
                      }
                    }}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="flex-1 min-w-0 h-7 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-input)] border border-[var(--border-focus)] text-xs text-[var(--text-primary)]"
                  />
                ) : (
                  <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
                    <Palette className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
                    <span className="truncate text-xs text-[var(--text-primary)] font-medium">{p.name}</span>
                  </span>
                )}
                <div className="flex items-center gap-0.5 shrink-0">
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setPreviewPreset(p)}
                    aria-label={`Preview ${p.name}`}
                    title="Preview style details before applying"
                  >
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleApplyKit(p)}
                    aria-label={`Apply ${p.name}`}
                    title="Apply style"
                  >
                    <Check className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRenamingId(p.id);
                      setRenameDraft(p.name);
                    }}
                    aria-label={`Rename ${p.name}`}
                    title="Rename style"
                  >
                    <Pencil className="w-3 h-3" strokeWidth={1.75} />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const copy = await duplicatePreset(p.id);
                      if (copy) addToast(`Duplicated "${copy.name}"`, 'success');
                    }}
                    aria-label={`Duplicate ${p.name}`}
                    title="Duplicate style"
                  >
                    <Copy className="w-3 h-3" strokeWidth={1.75} />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleExportJson(p)}
                    aria-label={`Export ${p.name} JSON`}
                    title="Export JSON"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </IconButton>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => void removePreset(p.id)}
                    aria-label={`Delete ${p.name}`}
                    title="Delete style"
                    className="hover:text-[var(--status-error-text)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>

      {/* Bounded Project Snapshots */}
      <InspectorSection title={`Project Snapshots (${snapshots.length}/${MAX_PROJECT_SNAPSHOTS})`}>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Save lightweight editing checkpoints (cuts, zooms, layouts, styling — up to {MAX_PROJECT_SNAPSHOTS} per project without copying video files).
        </p>
        <div className="flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <TextInput
              value={snapshotName}
              onChange={(e) => setSnapshotName(e.target.value)}
              placeholder="Checkpoint name..."
              aria-label="Snapshot checkpoint name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  createProjectSnapshot(snapshotName);
                  setSnapshotName('');
                  addToast('Saved project snapshot', 'success');
                }
              }}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            data-testid="create-snapshot-btn"
            iconLeft={<History className="w-3.5 h-3.5" strokeWidth={1.75} />}
            onClick={() => {
              createProjectSnapshot(snapshotName);
              setSnapshotName('');
              addToast('Saved project snapshot', 'success');
            }}
          >
            Snapshot
          </Button>
        </div>

        {snapshots.length > 0 && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                data-testid={`snapshot-row-${snap.id}`}
                className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--text-primary)]">{snap.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {new Date(snap.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => {
                      restoreProjectSnapshot(snap.id);
                      addToast(`Restored snapshot "${snap.name}"`, 'success');
                    }}
                  >
                    Restore
                  </Button>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete snapshot ${snap.name}`}
                    title="Delete snapshot"
                    onClick={() => deleteProjectSnapshot(snap.id)}
                    className="hover:text-[var(--status-error-text)]"
                  >
                    <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>

      {/* Corner Watermark */}
      <InspectorSection
        title="Corner Brand Logo"
        action={
          watermark.logoBlobId || watermark.enabled ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="remove-brand-logo-btn"
              onClick={() => {
                updateBrandWatermark({ ...DEFAULT_BRAND_WATERMARK, enabled: false, logoBlobId: undefined });
                addToast('Removed brand watermark', 'info');
              }}
              title="Remove brand watermark logo"
            >
              Remove Logo
            </Button>
          ) : undefined
        }
      >
        <ToggleField
          label="Show Brand Logo"
          checked={watermark.enabled}
          onChange={(v) => updateBrandWatermark({ enabled: v })}
        />

        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
          onClick={() => logoInputRef.current?.click()}
        >
          {watermark.logoBlobId ? 'Replace Logo Image' : 'Upload PNG / SVG Logo'}
        </Button>

        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleUploadLogo(f);
            e.target.value = '';
          }}
        />

        {watermark.enabled && (
          <div className="space-y-3 pt-1">
            <div>
              <span className="block text-xs text-[var(--text-secondary)] mb-1.5">Corner</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).map((c) => {
                  const active = watermark.corner === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateBrandWatermark({ corner: c })}
                      className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium capitalize transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {c.replace('-', ' ')}
                    </button>
                  );
                })}
              </div>
            </div>
            <SliderField
              label="Logo Size"
              value={watermark.sizePx}
              min={24}
              max={110}
              unit="px"
              onChange={(v) => updateBrandWatermark({ sizePx: v })}
            />
            <SliderField
              label="Opacity"
              value={Math.round(watermark.opacity * 100)}
              min={15}
              max={100}
              unit="%"
              onChange={(v) => updateBrandWatermark({ opacity: v / 100 })}
            />
          </div>
        )}
      </InspectorSection>
    </div>
  );
}
