import { useRef } from 'react';
import {
  Palette,
  Frame,
  ZoomIn,
  MousePointer2,
  Camera,
  Captions,
  Layers,
  Volume2,
  Bookmark,
  Upload,
  Trash2,
  Plus,
  Share2,
  Crop,
} from 'lucide-react';
import { saveMediaBlob } from '../../db/database';
import { GRADIENT_PRESETS } from '../../engine/compositor/backgrounds';
import { applyLookRecipe, LOOK_RECIPES } from '../../engine/presets/lookRecipes';
import { buildShareablePresetUrl } from '../../engine/presets/presetUrlCodec';
import { useProjectStore } from '../../store/useProjectStore';
import {
  DEFAULT_SOURCE_CROP,
  DEFAULT_SPRING_PHYSICS,
  type DeviceFrameType,
  type InspectorTab,
  type SpringPreset,
} from '../../types/project';
import { AdvancedSection, SliderField, ToggleField } from './InspectorControls';
import { CursorTab } from './tabs/CursorTab';
import { CameraLayoutTab } from './tabs/CameraLayoutTab';
import { OverlaysTab } from './tabs/OverlaysTab';
import { AudioTab } from './tabs/AudioTab';
import { BrandTab } from './tabs/BrandTab';
import { TranscriptPanel } from './TranscriptPanel';

const TABS: { id: InspectorTab; label: string; icon: typeof Palette }[] = [
  { id: 'background', label: 'Bg', icon: Palette },
  { id: 'frame', label: 'Frame', icon: Frame },
  { id: 'zoom', label: 'Zoom', icon: ZoomIn },
  { id: 'cursor', label: 'Cursor', icon: MousePointer2 },
  { id: 'camera', label: 'Cam', icon: Camera },
  { id: 'captions', label: 'Script', icon: Captions },
  { id: 'overlays', label: 'Mask', icon: Layers },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'brand', label: 'Brand', icon: Bookmark },
];

export function InspectorSidebar() {
  const project = useProjectStore((s) => s.project);
  const activeTab = useProjectStore((s) => s.activeInspectorTab);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);

  const setActiveTab = useProjectStore((s) => s.setActiveInspectorTab);
  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const addZoomSegment = useProjectStore((s) => s.addZoomSegment);
  const updateZoomSegment = useProjectStore((s) => s.updateZoomSegment);
  const deleteZoomSegment = useProjectStore((s) => s.deleteZoomSegment);
  const setSelectedZoomId = useProjectStore((s) => s.setSelectedZoomId);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const setIsCroppingSource = useProjectStore((s) => s.setIsCroppingSource);
  const replaceProjectAtomic = useProjectStore((s) => s.replaceProjectAtomic);
  const addToast = useProjectStore((s) => s.addToast);

  const bgInputRef = useRef<HTMLInputElement>(null);

  if (!project) return null;
  const { canvasStyle, zoomSegments } = project;
  const selectedZoom = zoomSegments.find((z) => z.id === selectedZoomId) ?? null;

  const handleUploadBg = async (file: File) => {
    const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file, file.type);
    updateCanvasStyle({ backgroundType: 'image', customImageId: id });
    addToast('Custom wallpaper applied', 'success');
  };

  return (
    <aside
      aria-label="Editing Inspector"
      className="w-80 border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col shrink-0 min-h-0"
    >
      {/* Section Switcher */}
      <nav
        aria-label="Inspector sections"
        className="flex overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 shrink-0"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-[52px] flex-1 py-2.5 px-1.5 flex flex-col items-center gap-1 text-[11px] font-medium border-b-2 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] ${
                active
                  ? 'border-[var(--action-primary)] text-[var(--text-primary)] bg-[var(--bg-panel)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--text-accent)]' : ''}`} />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Studio Look Presets Strip */}
      <div className="px-3.5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] shrink-0 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-secondary)]">Studio looks</span>
          <button
            type="button"
            onClick={() => {
              try {
                const url = buildShareablePresetUrl(project, project.title);
                if (navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(url).catch(() => {});
                }
                addToast('Copied shareable preset link.', 'success');
              } catch {
                addToast('Preset exceeds URL length cap', 'error');
              }
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Copy shareable preset URL for current look"
          >
            <Share2 className="w-3 h-3" />
            <span>Share</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {LOOK_RECIPES.map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              onClick={() => {
                replaceProjectAtomic(applyLookRecipe(project, recipe));
                addToast(`Applied look: ${recipe.name}`, 'success');
              }}
              title={recipe.tagline}
              className="px-2 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] hover:border-[var(--border-control)] text-left flex items-center gap-1.5 transition-colors cursor-pointer group"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                style={{ backgroundImage: recipe.swatchCss }}
              />
              <span className="text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate">
                {recipe.shortName}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Contextual Active Selection Hint (if zoom selected outside Zoom tab) */}
      {selectedZoom && activeTab !== 'zoom' && (
        <div className="px-3.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--action-primary)]/10 flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-primary)] font-medium truncate">
            Zoom selected ({selectedZoom.scale.toFixed(1)}×)
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('zoom')}
            className="text-[var(--text-accent)] hover:text-[var(--text-primary)] underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Edit zoom
          </button>
        </div>
      )}

      {/* Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
        {activeTab === 'background' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              {(['gradient', 'solid', 'image'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => updateCanvasStyle({ backgroundType: type })}
                  className={`py-1.5 rounded-[var(--radius-xs)] capitalize font-medium transition-colors cursor-pointer ${
                    canvasStyle.backgroundType === type
                      ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>

            {canvasStyle.backgroundType === 'gradient' && (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  {GRADIENT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={preset.name}
                      onClick={() => updateCanvasStyle({ gradientId: preset.id })}
                      title={preset.name}
                      className={`h-10 rounded-[var(--radius-sm)] border transition-all cursor-pointer ${
                        canvasStyle.gradientId === preset.id
                          ? 'border-[var(--brand-porcelain)] ring-2 ring-[var(--action-primary)]'
                          : 'border-[var(--border-subtle)] hover:border-[var(--border-control)]'
                      }`}
                      style={{ background: preset.css }}
                    />
                  ))}
                </div>
                <ToggleField
                  label="Animate Background"
                  checked={Boolean(canvasStyle.animatedBackground)}
                  onChange={(v) => updateCanvasStyle({ animatedBackground: v })}
                />
                {canvasStyle.animatedBackground && (
                  <SliderField
                    label="Motion Speed"
                    value={canvasStyle.animationSpeed ?? 1.0}
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    unit="x"
                    onChange={(v) => updateCanvasStyle({ animationSpeed: v })}
                  />
                )}
              </div>
            )}

            {canvasStyle.backgroundType === 'solid' && (
              <div className="space-y-2">
                <label className="text-zinc-400 block">Solid Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={canvasStyle.solidColor}
                    onChange={(e) => updateCanvasStyle({ solidColor: e.target.value })}
                    className="w-10 h-9 rounded-lg bg-transparent border border-zinc-700 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={canvasStyle.solidColor}
                    onChange={(e) => updateCanvasStyle({ solidColor: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-lg bg-zinc-900 border border-[#27272A] text-zinc-200 font-mono"
                  />
                </div>
              </div>
            )}

            {canvasStyle.backgroundType === 'image' && (
              <div className="space-y-3">
                <button
                  onClick={() => bgInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-dashed border-zinc-700 text-zinc-300 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Custom Wallpaper
                </button>
                <input
                  ref={bgInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadBg(f);
                  }}
                />
                <SliderField
                  label="Wallpaper Blur"
                  value={canvasStyle.customImageBlur}
                  min={0}
                  max={40}
                  unit="px"
                  onChange={(v) => updateCanvasStyle({ customImageBlur: v })}
                />
              </div>
            )}

            <ToggleField
              label="Subtle Film Grain Noise"
              checked={canvasStyle.noiseEnabled}
              onChange={(v) => updateCanvasStyle({ noiseEnabled: v })}
            />
          </div>
        )}

        {activeTab === 'frame' && (
          <div className="space-y-4">
            <SliderField
              label="Canvas Padding"
              value={canvasStyle.paddingPercent}
              min={0}
              max={20}
              unit="%"
              onChange={(v) => updateCanvasStyle({ paddingPercent: v })}
            />
            <SliderField
              label="Corner Radius"
              value={canvasStyle.borderRadius}
              min={0}
              max={32}
              unit="px"
              onChange={(v) => updateCanvasStyle({ borderRadius: v })}
            />
            <div className="space-y-1.5">
              <label className="text-zinc-400 block">Device Frame Mockup</label>
              <select
                aria-label="Device Frame Mockup"
                value={canvasStyle.deviceFrame ?? 'macos-sonoma'}
                onChange={(e) => {
                  const df = e.target.value as DeviceFrameType;
                  updateCanvasStyle({
                    deviceFrame: df,
                    macWindowChrome: df === 'macos-sonoma',
                  });
                }}
                className="w-full rounded-lg bg-zinc-900 border border-[#27272A] px-2.5 py-1.5 text-xs text-zinc-200"
              >
                <option value="none">None (Clean Screen)</option>
                <option value="macos-sonoma">macOS Sonoma Window</option>
                <option value="minimal-browser">Minimal Browser</option>
                <option value="macbook-pro">MacBook Pro Mockup</option>
                <option value="iphone-16-pro">iPhone 16 Pro Frame</option>
                <option value="glass-bezel">Glassmorphism Bezel</option>
              </select>
            </div>

            <SliderField
              label="3D Perspective Tilt"
              value={Math.round((canvasStyle.tiltIntensity ?? 0) * 100)}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateCanvasStyle({ tiltIntensity: v / 100 })}
            />

            {/* Non-Destructive Source Crop */}
            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                  <Crop className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  <span>Source Crop</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsCroppingSource(!isCroppingSource)}
                  className={`px-2 py-1 rounded-[var(--radius-xs)] text-[10px] font-medium border cursor-pointer transition-colors ${
                    isCroppingSource
                      ? 'bg-[var(--action-primary)] text-white border-[var(--action-primary)]'
                      : 'bg-[var(--bg-panel)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--action-primary)]/60 hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isCroppingSource ? 'Done Cropping' : 'Crop on Canvas'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateCanvasStyle({ sourceCrop: { ...DEFAULT_SOURCE_CROP } })}
                  className="py-1.5 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  Reset Crop
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0, right: 0, bottom: 0.055, left: 0 },
                    })
                  }
                  className="py-1.5 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  Hide Windows Taskbar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0.09, right: 0, bottom: 0, left: 0 },
                    })
                  }
                  className="py-1.5 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  Hide Browser Bar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0.06, right: 0, bottom: 0.055, left: 0 },
                    })
                  }
                  className="py-1.5 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  16:9 Clean
                </button>
              </div>
            </div>

            <AdvancedSection title="Advanced Frame & Shadow">
              <SliderField
                label="Drop Shadow"
                value={Math.round(canvasStyle.shadowIntensity * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateCanvasStyle({ shadowIntensity: v / 100 })}
              />

              <ToggleField
                label="1px Inset Glass Border"
                checked={canvasStyle.insetBorder}
                onChange={(v) => updateCanvasStyle({ insetBorder: v })}
              />

              {canvasStyle.deviceFrame === 'macos-sonoma' && (
                <div className="space-y-1.5">
                  <label className="text-zinc-400 block">Window Title</label>
                  <input
                    type="text"
                    value={canvasStyle.macWindowTitle}
                    onChange={(e) => updateCanvasStyle({ macWindowTitle: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-[#27272A] text-zinc-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {canvasStyle.deviceFrame === 'minimal-browser' && (
                <div className="space-y-1.5">
                  <label className="text-zinc-400 block">Browser Address Bar</label>
                  <input
                    type="text"
                    value={canvasStyle.browserUrl ?? 'app.framely.studio'}
                    onChange={(e) => updateCanvasStyle({ browserUrl: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-[#27272A] text-zinc-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <ToggleField
                label="Smart 9:16 Vertical Follow-Crop"
                checked={canvasStyle.smartFollowCrop ?? true}
                onChange={(v) => updateCanvasStyle({ smartFollowCrop: v })}
              />

              <ToggleField
                label="Zoom Motion Blur"
                checked={canvasStyle.motionBlurEnabled}
                onChange={(v) => updateCanvasStyle({ motionBlurEnabled: v })}
              />
            </AdvancedSection>
          </div>
        )}

        {activeTab === 'zoom' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() =>
                addZoomSegment({
                  startTimeMs: currentTimeMs,
                  endTimeMs: currentTimeMs + 2200,
                  scale: 1.8,
                  targetX: 0.5,
                  targetY: 0.5,
                  preset: 'snappy',
                })
              }
              className="w-full py-2 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Zoom at Playhead
            </button>

            {selectedZoom ? (
              <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--action-primary)]/45 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-accent)]">Selected Zoom Keyframe</span>
                  <button
                    type="button"
                    onClick={() => deleteZoomSegment(selectedZoom.id)}
                    aria-label="Delete zoom keyframe"
                    className="p-1 rounded-[var(--radius-xs)] text-[var(--text-secondary)] hover:text-[var(--status-error-text)] hover:bg-[var(--bg-interactive)] cursor-pointer"
                    title="Delete Zoom"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-xs text-[var(--text-muted)]">
                  Drag the crosshair on the preview canvas to move the zoom focal point.
                </p>

                <SliderField
                  label="Zoom Scale"
                  value={selectedZoom.scale}
                  min={1.2}
                  max={3.0}
                  step={0.1}
                  unit="x"
                  onChange={(v) => updateZoomSegment(selectedZoom.id, { scale: v })}
                />

                <div className="space-y-1.5">
                  <label className="text-[var(--text-secondary)] block">Spring Physics Preset</label>
                  <div className="grid grid-cols-4 gap-1">
                    {(['snappy', 'smooth', 'bouncy', 'custom'] as SpringPreset[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateZoomSegment(selectedZoom.id, { preset })}
                        className={`py-1.5 rounded-[var(--radius-xs)] capitalize text-xs font-medium border transition-colors cursor-pointer ${
                          selectedZoom.preset === preset
                            ? 'bg-[var(--action-primary)]/20 border-[var(--action-primary)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <AdvancedSection
                  title="Advanced Spring Physics"
                  defaultOpen={selectedZoom.preset === 'custom'}
                >
                  <SliderField
                    label="Tension"
                    value={canvasStyle.springPhysics?.tension ?? DEFAULT_SPRING_PHYSICS.tension}
                    min={80}
                    max={450}
                    unit=""
                    onChange={(v) => {
                      updateZoomSegment(selectedZoom.id, { preset: 'custom' });
                      updateCanvasStyle({
                        springPhysics: {
                          ...(canvasStyle.springPhysics ?? DEFAULT_SPRING_PHYSICS),
                          tension: v,
                        },
                      });
                    }}
                  />
                  <SliderField
                    label="Friction"
                    value={canvasStyle.springPhysics?.friction ?? DEFAULT_SPRING_PHYSICS.friction}
                    min={10}
                    max={45}
                    unit=""
                    onChange={(v) => {
                      updateZoomSegment(selectedZoom.id, { preset: 'custom' });
                      updateCanvasStyle({
                        springPhysics: {
                          ...(canvasStyle.springPhysics ?? DEFAULT_SPRING_PHYSICS),
                          friction: v,
                        },
                      });
                    }}
                  />
                  <SliderField
                    label="Mass"
                    value={canvasStyle.springPhysics?.mass ?? DEFAULT_SPRING_PHYSICS.mass}
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    unit=""
                    onChange={(v) => {
                      updateZoomSegment(selectedZoom.id, { preset: 'custom' });
                      updateCanvasStyle({
                        springPhysics: {
                          ...(canvasStyle.springPhysics ?? DEFAULT_SPRING_PHYSICS),
                          mass: v,
                        },
                      });
                    }}
                  />
                </AdvancedSection>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-zinc-400">
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                    X: {(selectedZoom.targetX * 100).toFixed(0)}%
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                    Y: {(selectedZoom.targetY * 100).toFixed(0)}%
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800 text-center text-zinc-400">
                Select a zoom pill on the timeline or add one above to customize scale &amp; target.
              </div>
            )}

            {zoomSegments.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-zinc-400 block">All Zoom Keyframes ({zoomSegments.length})</label>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {zoomSegments.map((z, i) => (
                    <button
                      key={z.id}
                      onClick={() => setSelectedZoomId(z.id)}
                      className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                        z.id === selectedZoomId
                          ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <span>
                        #{i + 1} • {(z.startTimeMs / 1000).toFixed(1)}s–{(z.endTimeMs / 1000).toFixed(1)}s
                      </span>
                      <span className="font-mono text-zinc-400">{z.scale.toFixed(1)}x</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'cursor' && <CursorTab />}

        {activeTab === 'captions' && <TranscriptPanel />}

        {activeTab === 'overlays' && <OverlaysTab />}

        {activeTab === 'camera' && <CameraLayoutTab />}

        {activeTab === 'audio' && <AudioTab />}

        {activeTab === 'brand' && <BrandTab />}
      </div>
    </aside>
  );
}
