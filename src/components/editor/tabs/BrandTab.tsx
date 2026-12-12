import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Palette,
  Save,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { saveMediaBlob } from '../../../db/database';
import { buildShareablePresetUrl } from '../../../engine/presets/presetUrlCodec';
import { usePresetsStore } from '../../../store/usePresetsStore';
import { useProjectStore } from '../../../store/useProjectStore';
import { DEFAULT_BRAND_WATERMARK, type BrandPreset } from '../../../types/project';
import { Button, IconButton, InspectorSection, TextInput } from '../../ui';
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

      {/* Saved Local Brand Kits */}
      <InspectorSection
        title={`Brand Kits${presets.length > 0 ? ` (${presets.length})` : ''}`}
        action={
          <Button
            variant="subtle"
            size="sm"
            iconLeft={<Upload className="w-3 h-3" strokeWidth={1.75} />}
            onClick={() => jsonInputRef.current?.click()}
            title="Import team preset JSON"
          >
            Import
          </Button>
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
              addToast(`Imported preset "${p.name}"`, 'success');
            } catch {
              addToast('Invalid brand kit JSON', 'error');
            }
            e.target.value = '';
          }}
        />

        <div className="flex items-center gap-1.5">
          <div className="flex-1 min-w-0">
            <TextInput
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Kit name (e.g. Acme Dark)"
              aria-label="Brand kit name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveKit();
              }}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            iconLeft={<Save className="w-3.5 h-3.5" strokeWidth={1.75} />}
            onClick={() => void handleSaveKit()}
          >
            Save
          </Button>
        </div>

        {!loaded ? (
          <p className="text-xs text-[var(--text-muted)]">Loading saved kits...</p>
        ) : presets.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Save your current frame, colors, and typography locally to reuse across projects.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pt-1">
            {presets.map((p) => (
              <div
                key={p.id}
                className="px-2.5 py-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Palette className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
                  <span className="truncate text-xs text-[var(--text-primary)] font-medium">{p.name}</span>
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleApplyKit(p)}
                    aria-label={`Apply ${p.name}`}
                    title="Apply Brand Kit"
                  >
                    <Check className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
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
                    title="Delete Kit"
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
