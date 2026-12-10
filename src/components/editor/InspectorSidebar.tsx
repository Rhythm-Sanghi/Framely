import { useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { saveMediaBlob } from '../../db/database';
import { GRADIENT_PRESETS } from '../../engine/compositor/backgrounds';
import { applyLookRecipe, LOOK_RECIPES } from '../../engine/presets/lookRecipes';
import { LookRecipePreview, SpringCurvePreview } from './InspectorVisuals';
import { buildShareablePresetUrl } from '../../engine/presets/presetUrlCodec';
import { useProjectStore } from '../../store/useProjectStore';
import {
  DEFAULT_SOURCE_CROP,
  DEFAULT_SPRING_PHYSICS,
  type DeviceFrameType,
  type SpringPreset,
} from '../../types/project';
import {
  Button,
  ColorSwatchPicker,
  EmptyState,
  IconButton,
  InspectorSection,
  Popover,
  PresetThumbnail,
  PropertyRow,
  ScrubNumberField,
  SegmentedControl,
  Select,
  TextInput,
} from '../ui';
import { AdvancedSection, SliderField, ToggleField } from './InspectorControls';
import { EDITOR_TOOLS } from './ToolRail';
import { CursorTab } from './tabs/CursorTab';
import { CameraLayoutTab } from './tabs/CameraLayoutTab';
import { OverlaysTab } from './tabs/OverlaysTab';
import { AudioTab } from './tabs/AudioTab';
import { BrandTab } from './tabs/BrandTab';
import { TranscriptPanel } from './TranscriptPanel';

const SOLID_COLOR_PRESETS = ['#0C0C0E', '#18181D', '#242429', '#596FC9', '#F7F7F5'];

export function InspectorSidebar({ widthPx = 304 }: { widthPx?: number }) {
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
  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const setIsCroppingSource = useProjectStore((s) => s.setIsCroppingSource);
  const replaceProjectAtomic = useProjectStore((s) => s.replaceProjectAtomic);
  const addToast = useProjectStore((s) => s.addToast);

  const bgInputRef = useRef<HTMLInputElement>(null);

  if (!project) return null;
  const { canvasStyle, zoomSegments } = project;
  const selectedZoom = zoomSegments.find((z) => z.id === selectedZoomId) ?? null;
  const activeTool = EDITOR_TOOLS.find((t) => t.id === activeTab) ?? EDITOR_TOOLS[0];
  const ActiveToolIcon = activeTool.icon;

  const handleUploadBg = async (file: File) => {
    const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file, file.type);
    updateCanvasStyle({ backgroundType: 'image', customImageId: id });
    addToast('Custom wallpaper applied', 'success');
  };

  const handleSharePreset = () => {
    try {
      const url = buildShareablePresetUrl(project, project.title);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(url).catch(() => {});
      }
      addToast('Copied shareable preset link.', 'success');
    } catch {
      addToast('Preset exceeds URL length cap', 'error');
    }
  };

  const renderLooksGrid = (withHeader = true) => (
    <div className="space-y-2.5">
      {withHeader && (
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[var(--text-primary)]">Studio Looks</span>
          <button
            type="button"
            onClick={handleSharePreset}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Copy shareable preset URL for current look"
          >
            <Share2 className="w-3 h-3" strokeWidth={1.75} />
            <span>Share</span>
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {LOOK_RECIPES.map((recipe) => (
          <PresetThumbnail
            key={recipe.id}
            name={recipe.shortName}
            swatchStyle={{ backgroundImage: recipe.swatchCss }}
            preview={<LookRecipePreview recipeId={recipe.id} swatchCss={recipe.swatchCss} />}
            onClick={() => {
              replaceProjectAtomic(applyLookRecipe(project, recipe));
              addToast(`Applied look: ${recipe.name}`, 'success');
            }}
          />
        ))}
      </div>
    </div>
  );

  return (
    <aside
      data-testid="inspector-sidebar"
      aria-label="Editing Inspector"
      style={{ '--inspector-w': `${widthPx}px` } as React.CSSProperties}
      className="w-full md:w-[var(--inspector-w)] border-t md:border-t-0 md:border-l border-[var(--divider-subtle)] bg-[var(--bg-panel)] flex flex-col shrink-0 min-h-0"
    >
      {/* Contextual Inspector Header (44px) */}
      <div className="h-11 px-4 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)]/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ActiveToolIcon className="w-4 h-4 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
            {activeTool.panelTitle}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Popover
            trigger={({ toggle, open }) => (
              <Button
                variant="subtle"
                size="sm"
                selected={open}
                className="h-7 px-2.5"
                onClick={toggle}
                iconLeft={<Sparkles className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
                title="Quick-apply Studio Looks & share preset URL"
              >
                Looks
              </Button>
            )}
            content={<div className="w-72">{renderLooksGrid(true)}</div>}
          />
        </div>
      </div>

      {/* Contextual Active Zoom Quick Banner (when editing another tool) */}
      {selectedZoom && activeTab !== 'zoom' && (
        <div className="px-4 py-2 border-b border-[var(--divider-subtle)] bg-[var(--bg-selected)] flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-primary)] font-medium tabular-nums truncate">
            Zoom selected ({selectedZoom.scale.toFixed(1)}×)
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('zoom')}
            className="text-[var(--text-accent)] hover:text-[var(--text-primary)] font-medium underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Edit zoom
          </button>
        </div>
      )}

      {/* Inspector Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 text-[13px]">
        {activeTab === 'background' && (
          <div className="space-y-5">
            <InspectorSection
              title="Studio Looks"
              noBorder
              action={
                <button
                  type="button"
                  onClick={handleSharePreset}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Copy shareable preset URL for current look"
                >
                  <Share2 className="w-3 h-3" strokeWidth={1.75} />
                  <span>Share</span>
                </button>
              }
            >
              {renderLooksGrid(false)}
            </InspectorSection>

            <InspectorSection title="Canvas Backdrop">
              <SegmentedControl
                ariaLabel="Background fill type"
                className="w-full grid grid-cols-3"
                value={canvasStyle.backgroundType}
                onChange={(type) => updateCanvasStyle({ backgroundType: type })}
                options={[
                  { value: 'gradient', label: 'Gradient' },
                  { value: 'solid', label: 'Solid' },
                  { value: 'image', label: 'Image' },
                ]}
              />

              {canvasStyle.backgroundType === 'gradient' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-2">
                    {GRADIENT_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        aria-label={preset.name}
                        aria-pressed={canvasStyle.gradientId === preset.id}
                        onClick={() => updateCanvasStyle({ gradientId: preset.id })}
                        title={preset.name}
                        className={`h-9 rounded-[var(--radius-sm)] border transition-all cursor-pointer ${
                          canvasStyle.gradientId === preset.id
                            ? 'border-[var(--brand-porcelain)] ring-2 ring-[var(--action-primary)]'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-default)]'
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
                      unit="×"
                      onChange={(v) => updateCanvasStyle({ animationSpeed: v })}
                    />
                  )}
                </div>
              )}

              {canvasStyle.backgroundType === 'solid' && (
                <ColorSwatchPicker
                  label="Solid Color"
                  value={canvasStyle.solidColor}
                  presets={SOLID_COLOR_PRESETS}
                  onChange={(hex) => updateCanvasStyle({ solidColor: hex })}
                />
              )}

              {canvasStyle.backgroundType === 'image' && (
                <div className="space-y-3">
                  <Button
                    variant="secondary"
                    size="md"
                    className="w-full border-dashed"
                    iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
                    onClick={() => bgInputRef.current?.click()}
                  >
                    Upload Custom Wallpaper
                  </Button>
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
            </InspectorSection>
          </div>
        )}

        {activeTab === 'frame' && (
          <div className="space-y-5">
            <InspectorSection title="Stage Geometry" noBorder>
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
              <Select
                label="Device Frame Mockup"
                aria-label="Device Frame Mockup"
                value={canvasStyle.deviceFrame ?? 'macos-sonoma'}
                onChange={(e) => {
                  const df = e.target.value as DeviceFrameType;
                  updateCanvasStyle({
                    deviceFrame: df,
                    macWindowChrome: df === 'macos-sonoma',
                  });
                }}
              >
                <option value="none">None (Clean Screen)</option>
                <option value="macos-sonoma">macOS Sonoma Window</option>
                <option value="minimal-browser">Minimal Browser</option>
                <option value="macbook-pro">MacBook Pro Mockup</option>
                <option value="iphone-16-pro">iPhone 16 Pro Frame</option>
                <option value="glass-bezel">Glassmorphism Bezel</option>
              </Select>
              <SliderField
                label="3D Perspective Tilt"
                value={Math.round((canvasStyle.tiltIntensity ?? 0) * 100)}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => updateCanvasStyle({ tiltIntensity: v / 100 })}
              />
            </InspectorSection>

            <InspectorSection
              title="Source Crop"
              action={
                <Button
                  variant={isCroppingSource ? 'primary' : 'subtle'}
                  size="sm"
                  iconLeft={<Crop className="w-3.5 h-3.5" strokeWidth={1.75} />}
                  onClick={() => setIsCroppingSource(!isCroppingSource)}
                >
                  {isCroppingSource ? 'Done Cropping' : 'Crop on Canvas'}
                </Button>
              }
            >
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() => updateCanvasStyle({ sourceCrop: { ...DEFAULT_SOURCE_CROP } })}
                >
                  Reset Crop
                </Button>
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0, right: 0, bottom: 0.055, left: 0 },
                    })
                  }
                >
                  Hide Windows Taskbar
                </Button>
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0.09, right: 0, bottom: 0, left: 0 },
                    })
                  }
                >
                  Hide Browser Bar
                </Button>
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={() =>
                    updateCanvasStyle({
                      sourceCrop: { top: 0.06, right: 0, bottom: 0.055, left: 0 },
                    })
                  }
                >
                  16:9 Clean
                </Button>
              </div>
            </InspectorSection>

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
                <TextInput
                  label="Window Title"
                  value={canvasStyle.macWindowTitle}
                  onChange={(e) => updateCanvasStyle({ macWindowTitle: e.target.value })}
                />
              )}
              {canvasStyle.deviceFrame === 'minimal-browser' && (
                <TextInput
                  label="Browser Address Bar"
                  value={canvasStyle.browserUrl ?? 'app.framely.studio'}
                  onChange={(e) => updateCanvasStyle({ browserUrl: e.target.value })}
                />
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
          <div className="space-y-5">
            <Button
              variant="primary"
              size="md"
              className="w-full"
              iconLeft={<Plus className="w-3.5 h-3.5" strokeWidth={1.75} />}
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
            >
              Add Zoom at Playhead
            </Button>
            {selectedZoom ? (() => {
              const orderedZooms = [...zoomSegments].sort((a, b) => a.startTimeMs - b.startTimeMs);
              const curIdx = orderedZooms.findIndex((z) => z.id === selectedZoom.id);
              const prevZoom = curIdx > 0 ? orderedZooms[curIdx - 1] : orderedZooms[orderedZooms.length - 1];
              const nextZoom =
                curIdx >= 0 && curIdx < orderedZooms.length - 1
                  ? orderedZooms[curIdx + 1]
                  : orderedZooms[0];
              const startSec = Number((selectedZoom.startTimeMs / 1000).toFixed(1));
              const durationSec = Number(
                Math.max(0.4, (selectedZoom.endTimeMs - selectedZoom.startTimeMs) / 1000).toFixed(1)
              );

              return (
                <>
                  <InspectorSection
                    title="Active Zoom Keyframe"
                    noBorder
                    action={
                      <div className="flex items-center gap-0.5">
                        {orderedZooms.length > 1 && (
                          <>
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-label="Previous zoom keyframe"
                              title="Previous zoom keyframe"
                              onClick={() => {
                                if (!prevZoom) return;
                                setSelectedZoomId(prevZoom.id);
                                setCurrentTimeMs(prevZoom.startTimeMs + 150);
                              }}
                            >
                              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </IconButton>
                            <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] px-1">
                              {curIdx + 1}/{orderedZooms.length}
                            </span>
                            <IconButton
                              variant="ghost"
                              size="sm"
                              aria-label="Next zoom keyframe"
                              title="Next zoom keyframe"
                              onClick={() => {
                                if (!nextZoom) return;
                                setSelectedZoomId(nextZoom.id);
                                setCurrentTimeMs(nextZoom.startTimeMs + 150);
                              }}
                            >
                              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </IconButton>
                          </>
                        )}
                        <IconButton
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteZoomSegment(selectedZoom.id)}
                          aria-label="Delete zoom keyframe"
                          title="Delete Zoom"
                          className="hover:text-[var(--status-error-text)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </IconButton>
                      </div>
                    }
                  >
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      Drag the target reticle on the preview stage to reposition the focal point.
                    </p>
                    <SliderField
                      label="Magnification"
                      value={selectedZoom.scale}
                      min={1.2}
                      max={3.0}
                      step={0.1}
                      unit="×"
                      onChange={(v) => updateZoomSegment(selectedZoom.id, { scale: v })}
                    />
                    <PropertyRow label="Timing">
                      <ScrubNumberField
                        label="Start"
                        value={startSec}
                        min={0}
                        max={3600}
                        step={0.1}
                        precision={1}
                        unit="s"
                        onChange={(sVal) => {
                          const nextStart = Math.max(0, Math.round(sVal * 1000));
                          const len = Math.max(400, selectedZoom.endTimeMs - selectedZoom.startTimeMs);
                          updateZoomSegment(selectedZoom.id, {
                            startTimeMs: nextStart,
                            endTimeMs: nextStart + len,
                          });
                        }}
                      />
                      <ScrubNumberField
                        label="Hold"
                        value={durationSec}
                        min={0.4}
                        max={120}
                        step={0.1}
                        precision={1}
                        unit="s"
                        onChange={(dVal) => {
                          const nextDur = Math.max(400, Math.round(dVal * 1000));
                          updateZoomSegment(selectedZoom.id, {
                            endTimeMs: selectedZoom.startTimeMs + nextDur,
                          });
                        }}
                      />
                    </PropertyRow>
                    <PropertyRow
                      label="Focal Point"
                    >
                      <ScrubNumberField
                        label="X"
                        value={Math.round(selectedZoom.targetX * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(pct) =>
                          updateZoomSegment(selectedZoom.id, { targetX: pct / 100 })
                        }
                      />
                      <ScrubNumberField
                        label="Y"
                        value={Math.round(selectedZoom.targetY * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(pct) =>
                          updateZoomSegment(selectedZoom.id, { targetY: pct / 100 })
                        }
                      />
                      <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label="Reset focal point to center"
                        title="Reset focal point (50%, 50%)"
                        onClick={() =>
                          updateZoomSegment(selectedZoom.id, { targetX: 0.5, targetY: 0.5 })
                        }
                      >
                        <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                      </IconButton>
                    </PropertyRow>
                  </InspectorSection>

                  <InspectorSection title="Spring Physics">
                    <div className="grid grid-cols-4 gap-1">
                      {(['snappy', 'smooth', 'bouncy', 'custom'] as SpringPreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={selectedZoom.preset === preset}
                          onClick={() => updateZoomSegment(selectedZoom.id, { preset })}
                          className={`h-7 rounded-[var(--radius-xs)] capitalize text-xs font-medium border transition-colors cursor-pointer ${
                            selectedZoom.preset === preset
                              ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <SpringCurvePreview
                      preset={selectedZoom.preset}
                      customPhysics={canvasStyle.springPhysics}
                    />
                  </InspectorSection>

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
                </>
              );
            })() : (
              <EmptyState
                icon={<ZoomIn className="w-4 h-4" strokeWidth={1.75} />}
                title="No Zoom Selected"
                description="Select a zoom block on the timeline or add one at the playhead."
                actionLabel="Add Zoom at Playhead"
                onAction={() =>
                  addZoomSegment({
                    startTimeMs: currentTimeMs,
                    endTimeMs: currentTimeMs + 2200,
                    scale: 1.8,
                    targetX: 0.5,
                    targetY: 0.5,
                    preset: 'snappy',
                  })
                }
              />
            )}

            {zoomSegments.length > 0 && (
              <InspectorSection title={`All Zoom Keyframes (${zoomSegments.length})`}>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {zoomSegments.map((z, i) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => setSelectedZoomId(z.id)}
                      aria-pressed={z.id === selectedZoomId}
                      className={`w-full px-3 py-2 rounded-[var(--radius-sm)] border text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                        z.id === selectedZoomId
                          ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-canvas)]/70 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="tabular-nums">
                        #{i + 1} · {(z.startTimeMs / 1000).toFixed(1)}s–{(z.endTimeMs / 1000).toFixed(1)}s
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-accent)]">
                        {z.scale.toFixed(1)}×
                      </span>
                    </button>
                  ))}
                </div>
              </InspectorSection>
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
