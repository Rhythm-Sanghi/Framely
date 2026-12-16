import { Plus, RotateCcw, Edit3, Copy, Trash2, Eye } from 'lucide-react';
import type { AspectRatio, ExportFps, ExportResolution, Project } from '../../types/project';
import {
  clearCustomExportPresets,
  formatExportQualityLabel,
  persistCustomExportPresets,
  PUBLISHING_EXPORT_PRESETS,
  type CustomExportPreset,
  type ExportContainerSetting,
  type ExportQualitySetting,
} from '../../engine/presets/exportPresets';

interface ExportPresetPanelProps {
  project: Project;
  format: 'mp4' | 'webm' | 'gif' | 'batch';
  resolution: ExportResolution;
  fps: ExportFps;
  quality: ExportQualitySetting;
  customBitrateMbps: number;
  gifWidth: 480 | 720 | 1080;
  gifFps: 10 | 15 | 24;
  effectiveAspectRatio: AspectRatio;
  selectedExportPresetId: string | null;
  applyPresetRecommendedCam: boolean;
  customPresets: CustomExportPreset[];
  isSavingPreset: boolean;
  newPresetName: string;
  renamingPresetId: string | null;
  renameDraft: string;
  webCodecsReady: boolean | null;
  aspectPreviewUrl: string | null;
  isGeneratingAspectPreview: boolean;
  onGenerateAspectPreview: (aspect: AspectRatio) => void;
  onSelectBuiltInPreset: (presetId: string) => void;
  onSelectCustomPreset: (preset: CustomExportPreset) => void;
  onApplyOverrideToProject: (aspect: AspectRatio, includeRecommendedCam: boolean) => void;
  onSetApplyPresetRecommendedCam: (checked: boolean) => void;
  onSetCustomPresets: (next: CustomExportPreset[]) => void;
  onSetSelectedExportPresetId: (id: string | null) => void;
  onSetIsSavingPreset: (updater: (v: boolean) => boolean) => void;
  onSetNewPresetName: (val: string) => void;
  onSetRenamingPresetId: (id: string | null) => void;
  onSetRenameDraft: (val: string) => void;
  onToast: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export function ExportPresetPanel({
  project,
  format,
  resolution,
  fps,
  quality,
  customBitrateMbps,
  gifWidth,
  gifFps,
  effectiveAspectRatio,
  selectedExportPresetId,
  applyPresetRecommendedCam,
  customPresets,
  isSavingPreset,
  newPresetName,
  renamingPresetId,
  renameDraft,
  webCodecsReady,
  aspectPreviewUrl,
  isGeneratingAspectPreview,
  onGenerateAspectPreview,
  onSelectBuiltInPreset,
  onSelectCustomPreset,
  onApplyOverrideToProject,
  onSetApplyPresetRecommendedCam,
  onSetCustomPresets,
  onSetSelectedExportPresetId,
  onSetIsSavingPreset,
  onSetNewPresetName,
  onSetRenamingPresetId,
  onSetRenameDraft,
  onToast,
}: ExportPresetPanelProps) {
  const ratio = effectiveAspectRatio;
  const activePreset = selectedExportPresetId
    ? PUBLISHING_EXPORT_PRESETS.find((p) => p.id === selectedExportPresetId) ?? null
    : null;
  const differsFromSavedAspect =
    ratio !== 'auto' && ratio !== project.canvasStyle.aspectRatio;

  return (
    <div className="space-y-2.5">
      <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-primary)] font-medium">Destination &amp; Custom Presets</p>
        <div className="flex items-center gap-1.5">
          {format !== 'batch' && (
            <button
              type="button"
              data-testid="save-custom-export-preset-btn"
              onClick={() => {
                onSetIsSavingPreset((v) => !v);
                onSetNewPresetName(
                  `${ratio === 'auto' ? 'Auto' : ratio} ${resolution.toUpperCase()} ${format.toUpperCase()}`
                );
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-accent)] cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Save Current
            </button>
          )}
          {customPresets.length > 0 && (
            <button
              type="button"
              data-testid="restore-default-export-presets-btn"
              onClick={() => {
                const cleared = clearCustomExportPresets();
                onSetCustomPresets(cleared);
                if (selectedExportPresetId?.startsWith('custom_exp_')) {
                  onSetSelectedExportPresetId(null);
                }
                onToast('Custom export presets cleared; built-in defaults preserved.', 'info');
              }}
              title="Remove all custom export presets and keep built-in defaults"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {isSavingPreset && format !== 'batch' && (
        <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/40 flex flex-wrap sm:flex-nowrap items-center gap-2">
          <input
            type="text"
            data-testid="custom-export-preset-name-input"
            value={newPresetName}
            onChange={(e) => onSetNewPresetName(e.target.value)}
            placeholder="Preset name..."
            aria-label="Custom export preset name"
            className="flex-1 min-w-0 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-[var(--radius-xs)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          />
          <button
            type="button"
            data-testid="confirm-save-export-preset-btn"
            onClick={() => {
              const trimmed = newPresetName.trim();
              if (!trimmed) return;
              const now = Date.now();
              const preset: CustomExportPreset = {
                id: `custom_exp_${now.toString(36)}`,
                name: trimmed,
                aspectRatio: ratio,
                format: format as ExportContainerSetting,
                resolution,
                fps,
                gifWidth,
                gifFps,
                quality,
                ...(quality === 'custom' ? { customBitrateMbps } : {}),
                createdAt: now,
                updatedAt: now,
              };
              const next = [preset, ...customPresets];
              persistCustomExportPresets(next);
              onSetCustomPresets(next);
              onSetSelectedExportPresetId(preset.id);
              onSetIsSavingPreset(() => false);
              onSetNewPresetName('');
              onToast(`Saved export preset "${trimmed}".`, 'success');
            }}
            className="px-3 py-1.5 rounded-[var(--radius-xs)] bg-[var(--action-primary)] text-white text-xs font-medium cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => onSetIsSavingPreset(() => false)}
            className="px-2 py-1.5 rounded-[var(--radius-xs)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {customPresets.length > 0 && (
        <div className="space-y-1.5" data-testid="custom-export-presets-list">
          <p className="text-[11px] font-medium text-[var(--text-muted)]">Saved Custom Presets</p>
          {customPresets.map((cp) => {
            const active = selectedExportPresetId === cp.id;
            const mp4Unsupported = cp.format === 'mp4' && webCodecsReady === false;
            return (
              <div
                key={cp.id}
                data-testid={`custom-export-preset-${cp.id}`}
                className={`p-2 rounded-[var(--radius-sm)] border flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                }`}
              >
                {renamingPresetId === cp.id ? (
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => onSetRenameDraft(e.target.value)}
                      aria-label="Rename custom export preset"
                      className="flex-1 min-w-0 bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded px-2 py-1 text-xs text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextName = renameDraft.trim();
                        if (nextName) {
                          const next = customPresets.map((p) =>
                            p.id === cp.id ? { ...p, name: nextName, updatedAt: Date.now() } : p
                          );
                          persistCustomExportPresets(next);
                          onSetCustomPresets(next);
                        }
                        onSetRenamingPresetId(null);
                      }}
                      className="px-2.5 py-1 rounded bg-[var(--action-primary)] text-white text-[11px] cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectCustomPreset(cp)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {cp.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {cp.aspectRatio} · {cp.format.toUpperCase()} ·{' '}
                        {cp.format === 'gif'
                          ? `${cp.gifWidth ?? 720}px ${cp.gifFps ?? 15}fps`
                          : `${cp.resolution.toUpperCase()} ${cp.fps}fps`}{' '}
                        ({formatExportQualityLabel(cp.quality)}
                        {cp.quality === 'custom' && cp.customBitrateMbps
                          ? ` ${cp.customBitrateMbps} Mbps`
                          : ''}
                        )
                        {mp4Unsupported ? ' — MP4 WebCodecs unsupported in this browser' : ''}
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {active && format !== 'batch' && (
                        <button
                          type="button"
                          title="Update preset with current settings"
                          onClick={() => {
                            const next = customPresets.map((p) =>
                              p.id === cp.id
                                ? {
                                    ...p,
                                    aspectRatio: ratio,
                                    format: format as ExportContainerSetting,
                                    resolution,
                                    fps,
                                    gifWidth,
                                    gifFps,
                                    quality,
                                    ...(quality === 'custom' ? { customBitrateMbps } : {}),
                                    updatedAt: Date.now(),
                                  }
                                : p
                            );
                            persistCustomExportPresets(next);
                            onSetCustomPresets(next);
                            onToast(`Updated "${cp.name}".`, 'success');
                          }}
                          className="px-2 py-1 rounded text-[10px] font-medium text-[var(--text-accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          Update
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Rename ${cp.name}`}
                        title="Rename preset"
                        onClick={() => {
                          onSetRenamingPresetId(cp.id);
                          onSetRenameDraft(cp.name);
                        }}
                        className="size-8 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate ${cp.name}`}
                        title="Duplicate preset"
                        onClick={() => {
                          const now = Date.now();
                          const copy: CustomExportPreset = {
                            ...cp,
                            id: `custom_exp_${now.toString(36)}`,
                            name: `${cp.name} (Copy)`,
                            createdAt: now,
                            updatedAt: now,
                          };
                          const next = [copy, ...customPresets];
                          persistCustomExportPresets(next);
                          onSetCustomPresets(next);
                        }}
                        className="size-8 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${cp.name}`}
                        title="Delete preset"
                        onClick={() => {
                          const next = customPresets.filter((p) => p.id !== cp.id);
                          persistCustomExportPresets(next);
                          onSetCustomPresets(next);
                          if (selectedExportPresetId === cp.id) {
                            onSetSelectedExportPresetId(null);
                          }
                        }}
                        className="size-8 inline-grid place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--status-danger-text)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5" role="group" aria-label="Built-in export presets">
        {PUBLISHING_EXPORT_PRESETS.map((preset) => {
          const active = selectedExportPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`export-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => onSelectBuiltInPreset(preset.id)}
              className={`p-2.5 rounded-[var(--radius-sm)] border text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="text-xs font-medium text-[var(--text-primary)] leading-snug">
                {preset.name}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] leading-snug mt-0.5">
                {preset.destination}
              </div>
            </button>
          );
        })}
      </div>

      {(activePreset || differsFromSavedAspect) && (
        <div
          data-testid="export-preset-disclosure"
          className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-2"
        >
          {activePreset && <p>{activePreset.disclosure}</p>}
          {differsFromSavedAspect && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
              <p className="text-[var(--text-primary)] font-medium">
                Export output uses {ratio} (saved project stays {project.canvasStyle.aspectRatio})
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="preview-aspect-override-btn"
                  disabled={isGeneratingAspectPreview}
                  onClick={() => onGenerateAspectPreview(ratio)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-xs)] bg-[var(--action-primary)]/15 hover:bg-[var(--action-primary)]/25 border border-[var(--action-primary)]/40 text-[11px] font-medium text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  <Eye className="w-3 h-3 text-[var(--text-accent)]" />
                  {isGeneratingAspectPreview ? 'Rendering Preview...' : `Preview ${ratio} Frame`}
                </button>
                <button
                  type="button"
                  data-testid="apply-preset-aspect-to-project-btn"
                  onClick={() =>
                    onApplyOverrideToProject(
                      ratio,
                      Boolean(activePreset?.recommendedComposition && applyPresetRecommendedCam)
                    )
                  }
                  className="px-2.5 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Apply {ratio} to Saved Project
                </button>
                {activePreset?.recommendedComposition && project.media.webcamBlobId && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyPresetRecommendedCam}
                      onChange={(e) => onSetApplyPresetRecommendedCam(e.target.checked)}
                      className="accent-[var(--action-primary)] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Include Vertical Stack cam framing</span>
                  </label>
                )}
              </div>
              {aspectPreviewUrl && (
                <div className="pt-1.5" data-testid="aspect-override-preview-container">
                  <img
                    src={aspectPreviewUrl}
                    alt={`Non-destructive ${ratio} export framing preview`}
                    className="max-h-36 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-black object-contain"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
