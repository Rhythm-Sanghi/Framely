import { lazy, Suspense, useRef, useState } from 'react';
import type { FramingSuggestion } from '../../engine/ai/smartEditing';
import {
  ChevronLeft,
  X,
  ChevronRight,
  Crop,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import { saveMediaBlob } from '../../db/database';
import { GRADIENT_PRESETS } from '../../engine/compositor/backgrounds';
import { SpringCurvePreview } from './InspectorVisuals';
import { LookBrowser } from './LookBrowser';
import { useProjectStore } from '../../store/useProjectStore';
import {
  DEFAULT_CANVAS_STYLE,
  DEFAULT_CUSTOM_ASPECT_RATIO,
  DEFAULT_SOURCE_CROP,
  DEFAULT_SPRING_PHYSICS,
  DEFAULT_STAGE_TRANSFORM,
  type DeviceFrameType,
  type SpringPreset,
  type WindowChromeTone,
} from '../../types/project';
import {
  Button,
  ColorSwatchPicker,
  EmptyState,
  IconButton,
  InspectorSection,
  PropertyRow,
  ScrubNumberField,
  SegmentedControl,
  Select,
  TextInput,
} from '../ui';
import { AdvancedSection, SliderField, ToggleField } from './InspectorControls';
import { EDITOR_TOOLS } from './ToolRail';

const CursorTab = lazy(() =>
  import('./tabs/CursorTab').then((m) => ({ default: m.CursorTab }))
);
const CameraLayoutTab = lazy(() =>
  import('./tabs/CameraLayoutTab').then((m) => ({ default: m.CameraLayoutTab }))
);
const OverlaysTab = lazy(() =>
  import('./tabs/OverlaysTab').then((m) => ({ default: m.OverlaysTab }))
);
const AudioTab = lazy(() =>
  import('./tabs/AudioTab').then((m) => ({ default: m.AudioTab }))
);
const BrandTab = lazy(() =>
  import('./tabs/BrandTab').then((m) => ({ default: m.BrandTab }))
);
const TranscriptPanel = lazy(() =>
  import('./TranscriptPanel').then((m) => ({ default: m.TranscriptPanel }))
);

const SOLID_COLOR_PRESETS = ['#0C0C0E', '#18181D', '#242429', '#596FC9', '#F7F7F5'];

export function InspectorSidebar({
  widthPx = 304,
  onClose,
  hidden,
  isMobileSheet = false,
}: {
  widthPx?: number;
  onClose: () => void;
  hidden?: boolean;
  isMobileSheet?: boolean;
}) {
  const project = useProjectStore((s) => s.project);
  const activeTab = useProjectStore((s) => s.activeInspectorTab);
  const selectedZoomId = useProjectStore((s) => s.selectedZoomId);

  const updateCanvasStyle = useProjectStore((s) => s.updateCanvasStyle);
  const addZoomSegment = useProjectStore((s) => s.addZoomSegment);
  const updateZoomSegment = useProjectStore((s) => s.updateZoomSegment);
  const deleteZoomSegment = useProjectStore((s) => s.deleteZoomSegment);
  const setSelectedZoomId = useProjectStore((s) => s.setSelectedZoomId);
  const setCurrentTimeMs = useProjectStore((s) => s.setCurrentTimeMs);
  const isCroppingSource = useProjectStore((s) => s.isCroppingSource);
  const setIsCroppingSource = useProjectStore((s) => s.setIsCroppingSource);
  const copiedProperties = useProjectStore((s) => s.copiedProperties);
  const copyProperties = useProjectStore((s) => s.copyProperties);
  const pasteProperties = useProjectStore((s) => s.pasteProperties);
  const resetStageTransform = useProjectStore((s) => s.resetStageTransform);
  const setProjectFps = useProjectStore((s) => s.setProjectFps);
  const addToast = useProjectStore((s) => s.addToast);

  const bgInputRef = useRef<HTMLInputElement>(null);
  const [framingSuggestion, setFramingSuggestion] = useState<FramingSuggestion | null>(null);
  const [isAnalyzingFraming, setIsAnalyzingFraming] = useState(false);

  const handleAnalyzeSmartFraming = async () => {
    if (!project) return;
    setIsAnalyzingFraming(true);
    try {
      const [{ loadMediaBlob }, { analyzeSmartFramingFromImageData, sampleVideoFramesRgba }] =
        await Promise.all([
          import('../../db/database'),
          import('../../engine/ai/smartEditing'),
        ]);
      const rec = await loadMediaBlob(project.media.screenBlobId);
      if (!rec) {
        addToast('Source video not found for framing analysis.', 'error');
        return;
      }
      const nowMs = useProjectStore.getState().currentTimeMs;
      const frames = await sampleVideoFramesRgba({
        videoBlob: rec.blob,
        clips: project.clips,
        timesMs: [nowMs],
      });
      const sample = frames[0];
      if (!sample) {
        addToast('Could not sample frame for Smart Framing.', 'error');
        return;
      }
      const suggestion = analyzeSmartFramingFromImageData({
        rgba: sample.rgba,
        width: sample.width,
        height: sample.height,
        targetAspect: project.canvasStyle.aspectRatio,
      });
      setFramingSuggestion(suggestion);
    } catch {
      addToast('Smart Framing analysis failed for this frame.', 'error');
    } finally {
      setIsAnalyzingFraming(false);
    }
  };

  if (!project) return null;
  const { canvasStyle, zoomSegments } = project;
  const selectedZoom = zoomSegments.find((z) => z.id === selectedZoomId) ?? null;
  const activeTool = EDITOR_TOOLS.find((t) => t.id === activeTab) ?? EDITOR_TOOLS[0];
  const ActiveToolIcon = activeTool.icon;

  const handleUploadBg = async (file: File) => {
    if (!file.type.startsWith('image/') || file.size > 25 * 1024 * 1024) {
      addToast('Please choose an image file under 25 MB.', 'error');
      return;
    }
    const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file, file.type);
    updateCanvasStyle({ backgroundType: 'image', customImageId: id });
    addToast('Custom wallpaper applied', 'success');
  };

  return (
    <aside
      data-testid="inspector-sidebar"
      aria-label="Editing Inspector"
      style={{ '--inspector-w': `${widthPx}px` } as React.CSSProperties}
      hidden={hidden}
      className={
        hidden
          ? 'hidden'
          : isMobileSheet
          ? 'w-full max-h-[64dvh] rounded-t-[var(--radius-lg)] border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-[var(--shadow-dialog)] flex flex-col min-h-0 pb-[env(safe-area-inset-bottom)]'
          : 'w-full md:w-[var(--inspector-w)] border-t md:border-t-0 md:border-l border-[var(--divider-subtle)] bg-[var(--bg-panel)] flex flex-col shrink-0 min-h-0'
      }
    >
      {/* Contextual Inspector Header (44px) */}
      <div className="h-11 px-3 md:px-4 border-b border-[var(--divider-subtle)] bg-[var(--bg-chrome)]/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ActiveToolIcon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.75} />
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
            {activeTool.panelTitle}
          </h2>
        </div>
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Close inspector"
          data-testid="close-inspector-btn"
          onClick={onClose}
          className={isMobileSheet ? 'min-h-11 min-w-11' : 'md:hidden min-h-9 min-w-9'}
        >
          <X className="size-4" strokeWidth={1.75} />
        </IconButton>
      </div>

      {/* Inspector Body */}
      <div key={activeTab} className="flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 md:px-4 md:py-3.5 space-y-4 text-[13px]">
        {activeTab === 'background' && (
          <div className="space-y-5">
            <InspectorSection title="Studio Looks" noBorder>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)] mb-3">
                  Choose framing for what you’re making.
                </p>
              <LookBrowser />
            </InspectorSection>

            <InspectorSection
              title="Background"
              action={
                <IconButton
                  variant="ghost"
                  size="sm"
                  data-testid="reset-backdrop-btn"
                  aria-label="Reset backdrop defaults"
                  title="Reset backdrop to default surface"
                  onClick={() =>
                    updateCanvasStyle({
                      backgroundType: DEFAULT_CANVAS_STYLE.backgroundType,
                      gradientId: DEFAULT_CANVAS_STYLE.gradientId,
                      solidColor: DEFAULT_CANVAS_STYLE.solidColor,
                      customImageId: undefined,
                      noiseEnabled: false,
                      animatedBackground: false,
                    })
                  }
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                </IconButton>
              }
            >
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
                    label="Gradient motion"
                    checked={Boolean(canvasStyle.animatedBackground)}
                    onChange={(v) => updateCanvasStyle({ animatedBackground: v })}
                  />
                  <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                    Moves the gradient’s highlights during playback and in the export.
                  </p>
                  {canvasStyle.animatedBackground && (
                    <SliderField
                      label="Motion speed"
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
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="md"
                      className="flex-1 border-dashed"
                      iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
                      onClick={() => bgInputRef.current?.click()}
                    >
                      {canvasStyle.customImageId ? 'Replace Wallpaper' : 'Upload Wallpaper'}
                    </Button>
                    {canvasStyle.customImageId && (
                      <IconButton
                        variant="subtle"
                        size="md"
                        data-testid="remove-bg-image-btn"
                        aria-label="Remove background image"
                        title="Remove background image"
                        onClick={() =>
                          updateCanvasStyle({
                            backgroundType: 'gradient',
                            customImageId: undefined,
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[var(--status-error-text)]" strokeWidth={1.75} />
                      </IconButton>
                    )}
                  </div>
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
            {canvasStyle.aspectRatio === 'custom' && (
              <InspectorSection title="Custom Output Dimensions" noBorder>
                <PropertyRow label="Size (px)">
                  <ScrubNumberField
                    label="W"
                    ariaLabel="Custom aspect width"
                    value={canvasStyle.customAspectRatio?.width ?? DEFAULT_CUSTOM_ASPECT_RATIO.width}
                    min={320}
                    max={3840}
                    step={2}
                    unit="px"
                    onChange={(w) =>
                      updateCanvasStyle({
                        customAspectRatio: {
                          width: w,
                          height:
                            canvasStyle.customAspectRatio?.height ??
                            DEFAULT_CUSTOM_ASPECT_RATIO.height,
                        },
                      })
                    }
                  />
                  <ScrubNumberField
                    label="H"
                    ariaLabel="Custom aspect height"
                    value={canvasStyle.customAspectRatio?.height ?? DEFAULT_CUSTOM_ASPECT_RATIO.height}
                    min={320}
                    max={3840}
                    step={2}
                    unit="px"
                    onChange={(h) =>
                      updateCanvasStyle({
                        customAspectRatio: {
                          width:
                            canvasStyle.customAspectRatio?.width ??
                            DEFAULT_CUSTOM_ASPECT_RATIO.width,
                          height: h,
                        },
                      })
                    }
                  />
                </PropertyRow>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Exact output pixels at 1080p export (even integers, 320–3840 px); 720p scales ×0.67 and 4K scales ×2.
                </p>
              </InspectorSection>
            )}

            <InspectorSection
              title="Stage Geometry & Timing"
              noBorder={canvasStyle.aspectRatio !== 'custom'}
              action={
                <IconButton
                  variant="ghost"
                  size="sm"
                  data-testid="reset-frame-defaults-btn"
                  aria-label="Reset frame defaults"
                  title="Reset padding, corner radius, shadow, transform, and window chrome"
                  onClick={() =>
                    updateCanvasStyle({
                      paddingPercent: DEFAULT_CANVAS_STYLE.paddingPercent,
                      borderRadius: DEFAULT_CANVAS_STYLE.borderRadius,
                      shadowIntensity: DEFAULT_CANVAS_STYLE.shadowIntensity,
                      insetBorder: DEFAULT_CANVAS_STYLE.insetBorder,
                      deviceFrame: DEFAULT_CANVAS_STYLE.deviceFrame,
                      macWindowChrome: DEFAULT_CANVAS_STYLE.macWindowChrome,
                      chromeTone: DEFAULT_CANVAS_STYLE.chromeTone,
                      tiltIntensity: 0,
                      stageTransform: { ...DEFAULT_STAGE_TRANSFORM },
                    })
                  }
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                </IconButton>
              }
            >
              <div className="space-y-1">
                <span
                  className="block text-xs text-[var(--text-secondary)]"
                  title="Sets Studio output-frame step size (← / →). Choose export FPS in the Export dialog."
                >
                  Output Step Precision (FPS)
                </span>
                <SegmentedControl
                  ariaLabel="Project frame rate"
                  className="w-full grid grid-cols-2"
                  value={String(project.fps ?? 60)}
                  onChange={(val) => setProjectFps(val === '30' ? 30 : 60)}
                  options={[
                    { value: '30', label: '30 fps' },
                    { value: '60', label: '60 fps' },
                  ]}
                />
                <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                  Sets output-frame stepping (← / →). Export frame rate is chosen in Export.
                </p>
              </div>
              <SliderField
                label="Canvas Padding"
                value={canvasStyle.paddingPercent}
                min={0}
                max={16}
                step={0.5}
                unit="%"
                onChange={(v) => updateCanvasStyle({ paddingPercent: v })}
              />
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { label: '0% Bleed', val: 0 },
                  { label: '3.5% Dense', val: 3.5 },
                  { label: '6.5% Studio', val: 6.5 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => updateCanvasStyle({ paddingPercent: preset.val })}
                    className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium cursor-pointer transition-colors ${
                      Math.abs(canvasStyle.paddingPercent - preset.val) < 0.2
                        ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <SliderField
                label="Corner Radius"
                value={canvasStyle.borderRadius}
                min={0}
                max={32}
                unit="px"
                onChange={(v) => updateCanvasStyle({ borderRadius: v })}
              />
              <Select
                label="Window & Device Frame"
                aria-label="Device Frame Mockup"
                value={canvasStyle.deviceFrame ?? 'none'}
                onChange={(e) => {
                  const df = e.target.value as DeviceFrameType;
                  updateCanvasStyle({
                    deviceFrame: df,
                    macWindowChrome: df === 'macos-sonoma',
                  });
                }}
              >
                <option value="none">None (Clean Screen)</option>
                <option value="minimal">Minimal Hairline Frame</option>
                <option value="macos-sonoma">macOS Window Frame</option>
                <option value="windows-11">Windows 11 Frame</option>
                <option value="minimal-browser">Browser Frame</option>
                <option value="macbook-pro">MacBook Pro Mockup</option>
                <option value="iphone-16-pro">iPhone 16 Pro Frame</option>
                <option value="glass-bezel">Glassmorphism Bezel</option>
              </Select>
              {(canvasStyle.deviceFrame === 'macos-sonoma' ||
                canvasStyle.deviceFrame === 'windows-11' ||
                canvasStyle.deviceFrame === 'minimal-browser') && (
                <div className="space-y-2.5 pt-1">
                  <div className="space-y-1">
                    <span className="block text-xs text-[var(--text-secondary)]">Chrome Polarity</span>
                    <SegmentedControl
                      ariaLabel="Window chrome polarity"
                      className="w-full grid grid-cols-3"
                      value={canvasStyle.chromeTone ?? 'auto'}
                      onChange={(tone) => updateCanvasStyle({ chromeTone: tone as WindowChromeTone })}
                      options={[
                        { value: 'auto', label: 'Auto' },
                        { value: 'light', label: 'Light' },
                        { value: 'dark', label: 'Dark' },
                      ]}
                    />
                  </div>
                  <ToggleField
                    label="Show Window Title"
                    checked={Boolean(canvasStyle.showWindowTitle)}
                    onChange={(v) => updateCanvasStyle({ showWindowTitle: v })}
                  />
                  {canvasStyle.showWindowTitle && canvasStyle.deviceFrame !== 'minimal-browser' && (
                    <TextInput
                      label="Window Title"
                      placeholder="Optional title..."
                      value={canvasStyle.macWindowTitle}
                      onChange={(e) => updateCanvasStyle({ macWindowTitle: e.target.value })}
                    />
                  )}
                  {canvasStyle.deviceFrame === 'minimal-browser' && (
                    <TextInput
                      label="Address Bar Text (Optional)"
                      placeholder="Leave blank for clean pill"
                      value={canvasStyle.browserUrl ?? ''}
                      onChange={(e) => updateCanvasStyle({ browserUrl: e.target.value })}
                    />
                  )}
                </div>
              )}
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
              title="Canvas Transform"
              action={
                <IconButton
                  variant="ghost"
                  size="sm"
                  data-testid="reset-transform-btn"
                  aria-label="Reset transform"
                  title="Reset scale, position, rotation, and opacity"
                  onClick={resetStageTransform}
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                </IconButton>
              }
            >
              {(() => {
                const st = { ...DEFAULT_STAGE_TRANSFORM, ...canvasStyle.stageTransform };
                return (
                  <>
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button
                        title="Center at 100% scale with 6.5% padding"
                        variant="subtle"
                        size="sm"
                        onClick={() =>
                          updateCanvasStyle({
                            paddingPercent: 6.5,
                            stageTransform: { ...st, scale: 1, offsetX: 0, offsetY: 0 },
                          })
                        }
                      >
                        Fit
                      </Button>
                      <Button
                        title="Center at 108% scale without padding. Edges may crop."
                        variant="subtle"
                        size="sm"
                        onClick={() =>
                          updateCanvasStyle({
                            paddingPercent: 0,
                            stageTransform: { ...st, scale: 1.08, offsetX: 0, offsetY: 0 },
                          })
                        }
                      >
                        Fill
                      </Button>
                      <Button
                        title="Center without changing scale or padding"
                        variant="subtle"
                        size="sm"
                        onClick={() =>
                          updateCanvasStyle({
                            stageTransform: { ...st, offsetX: 0, offsetY: 0 },
                          })
                        }
                      >
                        Center
                      </Button>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Fit adds padding. Fill zooms to 108% and may crop edges. Center keeps your scale.
                      {' '}Use Fine Transform to reposition the video.
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        variant="subtle"
                        size="sm"
                        data-testid="copy-transform-btn"
                        onClick={() => copyProperties('all-style')}
                      >
                        Copy Style
                      </Button>
                      {copiedProperties && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            data-testid="paste-transform-btn"
                            onClick={() => pasteProperties(['transform'])}
                          >
                            Paste Transform
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            data-testid="paste-appearance-btn"
                            onClick={() => pasteProperties(['appearance', 'crop'])}
                          >
                            Paste Appearance
                          </Button>
                        </>
                      )}
                    </div>
                    <AdvancedSection title="Fine Transform & Opacity">
                      <PropertyRow label="Position">
                        <ScrubNumberField
                          label="X"
                          ariaLabel="Stage X offset percent"
                          value={Math.round(st.offsetX * 100)}
                          min={-40}
                          max={40}
                          unit="%"
                          onChange={(v) =>
                            updateCanvasStyle({
                              stageTransform: { ...st, offsetX: v / 100 },
                            })
                          }
                        />
                        <ScrubNumberField
                          label="Y"
                          ariaLabel="Stage Y offset percent"
                          value={Math.round(st.offsetY * 100)}
                          min={-40}
                          max={40}
                          unit="%"
                          onChange={(v) =>
                            updateCanvasStyle({
                              stageTransform: { ...st, offsetY: v / 100 },
                            })
                          }
                        />
                      </PropertyRow>
                      <PropertyRow label="Scale & Rot">
                        <ScrubNumberField
                          label="Scale"
                          ariaLabel="Stage scale percent"
                          value={Math.round(st.scale * 100)}
                          min={40}
                          max={160}
                          unit="%"
                          onChange={(v) =>
                            updateCanvasStyle({
                              stageTransform: { ...st, scale: v / 100 },
                            })
                          }
                        />
                        <ScrubNumberField
                          label="Rot"
                          ariaLabel="Stage rotation degrees"
                          value={Math.round(st.rotationDeg)}
                          min={-45}
                          max={45}
                          unit="°"
                          onChange={(v) =>
                            updateCanvasStyle({
                              stageTransform: { ...st, rotationDeg: v },
                            })
                          }
                        />
                      </PropertyRow>
                      <SliderField
                        label="Stage Opacity"
                        value={Math.round(st.opacity * 100)}
                        min={10}
                        max={100}
                        unit="%"
                        onChange={(v) =>
                          updateCanvasStyle({
                            stageTransform: { ...st, opacity: v / 100 },
                          })
                        }
                      />
                    </AdvancedSection>
                  </>
                );
              })()}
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
              <Button
                variant="secondary"
                size="sm"
                className="w-full mt-1.5"
                loading={isAnalyzingFraming}
                data-testid="suggest-smart-framing-btn"
                onClick={() => void handleAnalyzeSmartFraming()}
              >
                Analyze Smart Framing ({canvasStyle.aspectRatio})
              </Button>
              {framingSuggestion && (
                <div
                  data-testid="smart-framing-review"
                  className="mt-2 p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--brand-periwinkle)]/40 space-y-1.5 text-[11px]"
                >
                  <p className="font-medium text-[var(--text-primary)]">
                    Suggested Crop: L {Math.round(framingSuggestion.sourceCrop.left * 100)}% · R{' '}
                    {Math.round(framingSuggestion.sourceCrop.right * 100)}%
                  </p>
                  <p className="text-[var(--text-secondary)] leading-snug">
                    {framingSuggestion.reason}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="primary"
                      size="sm"
                      data-testid="apply-smart-framing-btn"
                      onClick={() => {
                        if (project.trackSettings?.video?.locked) {
                          addToast('Video track is locked. Unlock it to apply framing crop.', 'info');
                          return;
                        }
                        updateCanvasStyle({ sourceCrop: framingSuggestion.sourceCrop });
                        setFramingSuggestion(null);
                        addToast('Applied Smart Framing crop (Ctrl+Z to undo).', 'success');
                      }}
                    >
                      Apply Crop
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setFramingSuggestion(null)}
                    >
                      Dismiss
                    </Button>
                  </div>
                </div>
              )}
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
            {!selectedZoom && zoomSegments.length > 0 && <Button
              variant="primary"
              size="md"
              className="w-full"
              iconLeft={<Plus className="w-3.5 h-3.5" strokeWidth={1.75} />}
              onClick={() => {
                const nowMs = useProjectStore.getState().currentTimeMs;
                addZoomSegment({
                  startTimeMs: nowMs,
                  endTimeMs: nowMs + 2200,
                  scale: 1.8,
                  targetX: 0.5,
                  targetY: 0.5,
                  preset: 'snappy',
                });
              }}
            >
              Add Zoom at Playhead
            </Button>}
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
                    title="Selected zoom"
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
                    <PropertyRow label="Target">
                      <ScrubNumberField
                        label="X"
                        ariaLabel="Zoom target X"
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
                        ariaLabel="Zoom target Y"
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
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      Drag the target in the preview to adjust the focal point.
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
                  </InspectorSection>

                  <InspectorSection
                    title="Motion & Easing"
                    collapsible
                    defaultOpen={true}
                    action={
                      <IconButton
                        variant="ghost"
                        size="sm"
                        aria-label="Reset motion easing"
                        title="Reset easing curve to snappy default"
                        onClick={() =>
                          updateZoomSegment(selectedZoom.id, {
                            preset: 'snappy',
                            transitionDurationMs: 420,
                          })
                        }
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </IconButton>
                    }
                  >
                    <div className="space-y-2">
                      <span className="block text-[11px] text-[var(--text-muted)]">Spring Physics</span>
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
                      <span className="block text-[11px] text-[var(--text-muted)]">Easing Curves</span>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            ['linear', 'Linear'],
                            ['ease-in', 'Ease In'],
                            ['ease-out', 'Ease Out'],
                            ['ease-in-out', 'In-Out'],
                          ] as [SpringPreset, string][]
                        ).map(([preset, label]) => (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={selectedZoom.preset === preset}
                            onClick={() => updateZoomSegment(selectedZoom.id, { preset })}
                            className={`h-7 rounded-[var(--radius-xs)] text-[11px] font-medium border transition-colors cursor-pointer ${
                              selectedZoom.preset === preset
                                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                                : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <SliderField
                      label="Transition Duration"
                      value={selectedZoom.transitionDurationMs ?? 420}
                      min={150}
                      max={1200}
                      step={20}
                      unit="ms"
                      onChange={(ms) =>
                        updateZoomSegment(selectedZoom.id, { transitionDurationMs: ms })
                      }
                    />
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
                description={
                  zoomSegments.length === 0
                    ? 'Select a zoom block on the timeline or add one at the playhead.'
                    : 'Choose a zoom keyframe below or on the timeline to adjust target, scale, and easing.'
                }
                actionLabel={zoomSegments.length === 0 ? 'Add Zoom at Playhead' : undefined}
                onAction={() => {
                  const nowMs = useProjectStore.getState().currentTimeMs;
                  addZoomSegment({
                    startTimeMs: nowMs,
                    endTimeMs: nowMs + 2200,
                    scale: 1.8,
                    targetX: 0.5,
                    targetY: 0.5,
                    preset: 'snappy',
                  });
                }}
              />
            )}

            {zoomSegments.length > 0 && (
              <InspectorSection title={`All Zoom Keyframes (${zoomSegments.length})`}>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {zoomSegments.map((z, i) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => {
                        setSelectedZoomId(z.id);
                        setCurrentTimeMs(z.startTimeMs + Math.min(350, (z.endTimeMs - z.startTimeMs) / 2));
                      }}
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

        <Suspense fallback={<div className="p-4 text-xs text-[var(--text-muted)]">Loading panel...</div>}>
          {activeTab === 'cursor' && <CursorTab />}

          {activeTab === 'captions' && <TranscriptPanel />}

          {activeTab === 'overlays' && <OverlaysTab />}

          {activeTab === 'camera' && <CameraLayoutTab />}

          {activeTab === 'audio' && <AudioTab />}

          {activeTab === 'brand' && <BrandTab />}
        </Suspense>
      </div>
    </aside>
  );
}
