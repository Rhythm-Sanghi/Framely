import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Download,
  Upload,
  Trash2,
  Check,
  Image as ImageIcon,
  Plus,
  Share2,
} from 'lucide-react';
import { saveMediaBlob } from '../../../db/database';
import { buildShareablePresetUrl } from '../../../engine/presets/presetUrlCodec';
import { usePresetsStore } from '../../../store/usePresetsStore';
import { useProjectStore } from '../../../store/useProjectStore';
import { DEFAULT_BRAND_WATERMARK, type BrandPreset } from '../../../types/project';
import { SliderField, ToggleField } from '../InspectorControls';

export function BrandTab() {
  const project = useProjectStore((s) => s.project);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const updateWebcamConfig = useProjectStore((s) => s.updateWebcamConfig);
  const updateCaptionConfig = useProjectStore((s) => s.updateCaptionConfig);
  const updateCursorConfig = useProjectStore((s) => s.updateCursorConfig);
  const updateBrandWatermark = useProjectStore((s) => s.updateBrandWatermark);
  const addToast = useProjectStore((s) => s.addToast);

  const presets = usePresetsStore((s) => s.presets);
  const loaded = usePresetsStore((s) => s.loaded);
  const loadPresets = usePresetsStore((s) => s.loadPresets);
  const saveFromProject = usePresetsStore((s) => s.saveFromProject);
  const removePreset = usePresetsStore((s) => s.removePreset);
  const importPresetJson = usePresetsStore((s) => s.importPresetJson);

  const [presetName, setPresetName] = useState('');
  const [lastShareUrl, setLastShareUrl] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loaded) void loadPresets();
  }, [loaded, loadPresets]);

  if (!project) return null;
  const watermark = project.brandWatermark ?? DEFAULT_BRAND_WATERMARK;

  const handleSaveKit = async () => {
    const saved = await saveFromProject(presetName || `${project.title} Kit`, project);
    setPresetName('');
    addToast(`Saved brand kit "${saved.name}"`, 'success');
  };

  const handleApplyKit = (preset: BrandPreset) => {
    updateCanvasStyle(preset.canvasStyle);
    updateWebcamConfig(preset.webcamConfig);
    updateCaptionConfig(preset.captionConfig);
    updateCursorConfig(preset.cursorConfig);
    if (preset.brandWatermark) updateBrandWatermark(preset.brandWatermark);
    addToast(`Applied "${preset.name}"`, 'success');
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
    <div className="space-y-4">
      {/* Save Current Style as Brand Kit */}
      <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <Bookmark className="w-3.5 h-3.5 text-[var(--text-accent)]" />
          <span>Save Current Brand Kit</span>
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="e.g. Acme Dark SaaS"
            className="flex-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={() => void handleSaveKit()}
            className="px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-medium flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Save
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopyShareUrl}
          className="w-full py-1.5 rounded-[var(--radius-sm)] bg-[var(--action-primary)]/18 hover:bg-[var(--action-primary)]/28 border border-[var(--action-primary)]/40 text-[var(--text-primary)] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Share2 className="w-3.5 h-3.5 text-[var(--text-accent)]" />
          Copy Shareable Preset Link
        </button>

        {lastShareUrl && (
          <input
            type="text"
            readOnly
            value={lastShareUrl}
            aria-label="Shareable preset URL"
            onClick={(e) => e.currentTarget.select()}
            className="w-full px-2 py-1 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-secondary)]"
          />
        )}

        <button
          type="button"
          onClick={() => jsonInputRef.current?.click()}
          className="w-full py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Upload className="w-3 h-3" />
          Import Team Preset (.json)
        </button>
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
              addToast(`Imported preset "${p.name}"`, 'success');
            } catch {
              addToast('Invalid brand kit JSON', 'error');
            }
            e.target.value = '';
          }}
        />
      </div>

      {/* Saved Brand Kits */}
      {presets.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-[var(--text-secondary)] block">Saved Brand Kits ({presets.length})</label>
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {presets.map((p) => (
              <div
                key={p.id}
                className="px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
              >
                <span className="truncate text-[var(--text-primary)] font-medium">{p.name}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApplyKit(p)}
                    className="p-1 rounded-[var(--radius-xs)] hover:bg-[var(--action-primary)]/20 text-[var(--text-accent)] cursor-pointer"
                    title="Apply Brand Kit"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportJson(p)}
                    className="p-1 rounded-[var(--radius-xs)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                    title="Export JSON"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void removePreset(p.id)}
                    className="p-1 rounded-[var(--radius-xs)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--status-danger-text)] cursor-pointer"
                    title="Delete Kit"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Corner Logo / Watermark */}
      <div className="pt-3 border-t border-[var(--divider-subtle)] space-y-3">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <ImageIcon className="w-3.5 h-3.5 text-[var(--text-accent)]" />
          <span>Corner Brand Logo</span>
        </div>

        <ToggleField
          label="Show Brand Logo"
          checked={watermark.enabled}
          onChange={(v) => updateBrandWatermark({ enabled: v })}
        />

        <button
          type="button"
          onClick={() => logoInputRef.current?.click()}
          className="w-full py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Upload className="w-3 h-3" />
          Upload PNG / SVG Logo
        </button>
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
          <>
            <div className="grid grid-cols-2 gap-1.5">
              {(['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => updateBrandWatermark({ corner: c })}
                  className={`py-1.5 rounded-[var(--radius-sm)] border text-[11px] capitalize cursor-pointer transition-colors ${
                    watermark.corner === c
                      ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {c.replace('-', ' ')}
                </button>
              ))}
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
          </>
        )}
      </div>
    </div>
  );
}
