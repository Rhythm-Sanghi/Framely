import { useState } from 'react';
import { AlertTriangle, Camera, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  hasLegacyPresetLayoutSegments,
  resolveAspectCameraPlacement,
  resolveCompositionLayoutForAspect,
} from '../../../engine/compositor/cameraLayout';
import {
  disposeCameraSegmenter,
  getCameraSegmenterStatus,
  preloadCameraSegmenter,
} from '../../../engine/vision/cameraSegmenter';
import { useProjectStore } from '../../../store/useProjectStore';
import type {
  CompositionLayoutMode,
  SceneLayoutMode,
  WebcamBgMode,
  WebcamCorner,
  WebcamShape,
} from '../../../types/project';
import { MAX_WEBCAM_SIZE_PERCENT, MIN_WEBCAM_SIZE_PERCENT } from '../../../types/project';
import { Button, ColorSwatchPicker, EmptyState, IconButton, InspectorSection } from '../../ui';
import { AdvancedSection, SliderField, ToggleField } from '../InspectorControls';

const BG_MODES: { id: WebcamBgMode; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'blur', label: 'Portrait Blur' },
  { id: 'cutout', label: 'Cutout' },
  { id: 'backdrop', label: 'Backdrop' },
];

const COMPOSITION_MODES: { id: CompositionLayoutMode; label: string; desc: string }[] = [
  { id: 'floating', label: 'Floating', desc: 'Floating frame & corner camera' },
  { id: 'full-bleed', label: 'Full Bleed', desc: 'Edge-to-edge 0% pad clarity' },
  { id: 'focused-crop', label: 'Focused', desc: 'Compact 3.5% framing' },
  { id: 'presenter', label: 'Presenter', desc: 'Screen + portrait presenter card' },
  { id: 'split', label: 'Split Screen', desc: 'Balanced side/vertical split' },
  { id: 'vertical-stack', label: 'Vertical Stack', desc: 'Stacked 60/40 portrait' },
  { id: 'camera-focus', label: 'Cam Focus', desc: 'Full-stage speaker camera' },
];

const TIMELINE_LAYOUT_MODES: { id: SceneLayoutMode; label: string }[] = [
  { id: 'pip', label: 'PiP Corner' },
  { id: 'split', label: 'Split Screen' },
  { id: 'camera-focus', label: 'Cam Focus' },
  { id: 'screen-only', label: 'Screen Only' },
];

const BACKDROP_SWATCHES = ['#0C0C0E', '#18181D', '#242429', '#596FC9', '#F7F7F5'];
const BORDER_SWATCHES = ['rgba(255,255,255,0.24)', '#FFFFFF', '#596FC9', '#141519'];

export function CameraLayoutTab() {
  const project = useProjectStore((s) => s.project);
  const selectedLayoutId = useProjectStore((s) => s.selectedLayoutId);

  const updateWebcamConfig = useProjectStore((s) => s.updateWebcamConfig);
  const setCompositionLayout = useProjectStore((s) => s.setCompositionLayout);
  const resetActiveComposition = useProjectStore((s) => s.resetActiveComposition);
  const resetCameraPosition = useProjectStore((s) => s.resetCameraPosition);
  const resetCameraAppearance = useProjectStore((s) => s.resetCameraAppearance);
  const recoverLegacyLayouts = useProjectStore((s) => s.recoverLegacyLayouts);
  const addLayoutSegment = useProjectStore((s) => s.addLayoutSegment);
  const updateLayoutSegment = useProjectStore((s) => s.updateLayoutSegment);
  const deleteLayoutSegment = useProjectStore((s) => s.deleteLayoutSegment);
  const setSelectedLayoutId = useProjectStore((s) => s.setSelectedLayoutId);
  const addToast = useProjectStore((s) => s.addToast);

  const [isLoadingModel, setIsLoadingModel] = useState(false);

  if (!project) return null;

  const { webcamConfig } = project;
  const activeAspect = project.canvasStyle.aspectRatio;
  const placement = resolveAspectCameraPlacement(project);
  const activeComposition = resolveCompositionLayoutForAspect(project, activeAspect);
  const layoutSegments = project.layoutSegments ?? [];
  const selectedLayout = layoutSegments.find((l) => l.id === selectedLayoutId) ?? null;
  const hasLegacyShorts = hasLegacyPresetLayoutSegments(project);

  const handleSelectBgMode = async (mode: WebcamBgMode) => {
    updateWebcamConfig({ bgMode: mode });
    if (mode !== 'original') {
      setIsLoadingModel(true);
      const ok = await preloadCameraSegmenter();
      setIsLoadingModel(false);
      if (!ok) {
        addToast(
          'MediaPipe segmentation could not load (offline/blocked). Falling back to original.',
          'error'
        );
      }
    }
  };

  return (
    <div>
      {/* Legacy v2.0.1 Shorts Split Recovery Banner */}
      {hasLegacyShorts && (
        <div
          data-testid="camera-layout-recovery-banner"
          className="mx-4 mt-3 p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/12 border border-[var(--status-warning)]/35 space-y-2 text-xs"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-medium text-[var(--text-primary)]">
                Legacy 9:16 Shorts split override detected
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                A v2.0.1 preset added this split. Remove it to use your saved composition and timeline edits.
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            data-testid="restore-floating-camera-btn"
            onClick={() => {
              recoverLegacyLayouts();
              addToast('Removed the legacy Shorts split', 'success');
            }}
          >
            Remove Legacy Split
          </Button>
        </div>
      )}

        {selectedLayout && (
          <InspectorSection title="Selected timeline layout" noBorder>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--status-success-text)] font-medium capitalize">
                {selectedLayout.layout.replace('-', ' ')}
              </span>
              <IconButton
                variant="ghost"
                size="sm"
                aria-label="Delete scene layout"
                title="Delete scene layout"
                onClick={() => deleteLayoutSegment(selectedLayout.id)}
                className="hover:text-[var(--status-error-text)]"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              </IconButton>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {TIMELINE_LAYOUT_MODES.map((m) => {
                const active = selectedLayout.layout === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateLayoutSegment(selectedLayout.id, { layout: m.id })}
                    className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--track-layout-selected)] border-[var(--status-success)] text-white'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </InspectorSection>
        )}

      {/* Spatial Composition Mode (Per Aspect Ratio) */}
      <InspectorSection
        title={`Composition (${activeAspect.toUpperCase()})`}
        noBorder={!selectedLayout}
        action={
          activeComposition !== 'floating' ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="reset-composition-btn"
              onClick={() => {
                resetActiveComposition();
                addToast(`Reset ${activeAspect.toUpperCase()} layout to Floating`, 'info');
              }}
              title="Reset active aspect ratio composition without changing other ratios"
            >
              Reset
            </Button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Spatial composition layout">
          {COMPOSITION_MODES.map((m) => {
            const active = activeComposition === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                data-testid={`composition-mode-${m.id}`}
                title={m.desc}
                onClick={() => setCompositionLayout(m.id)}
                className={`h-8 px-2 rounded-[var(--radius-sm)] border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          Each output format keeps its own composition.
        </p>
      </InspectorSection>

      {/* Camera Overlay & Placement */}
      <InspectorSection
        title="Camera placement"
        action={
          project.media.webcamBlobId ? (
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                data-testid="reset-camera-position-btn"
                onClick={() => {
                  resetCameraPosition();
                  addToast(`Reset camera position for ${activeAspect.toUpperCase()}`, 'info');
                }}
                title="Reset camera position & size for this aspect ratio"
              >
                Reset position
              </Button>
              <IconButton
                variant="ghost"
                size="sm"
                data-testid="reset-camera-appearance-btn"
                aria-label="Reset camera appearance"
                title="Reset camera shape, border, shadow, and crop"
                onClick={() => {
                  resetCameraAppearance();
                  addToast('Reset camera appearance to defaults', 'info');
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              </IconButton>
            </div>
          ) : undefined
        }
      >
        {!project.media.webcamBlobId ? (
          <EmptyState
            icon={<Camera className="w-4 h-4" strokeWidth={1.75} />}
            title={
              project.media.captureSource === 'camera'
                ? 'Camera is Primary Canvas Track'
                : 'No Camera Track'
            }
            description={
              project.media.captureSource === 'camera'
                ? 'Your camera-only recording is edited as the main stage layer. Adjust framing in Style & Frame or apply Layout keyframes.'
                : 'Record with Webcam enabled to style Picture-in-Picture, Presenter, and Split layouts.'
            }
          />
        ) : (
          <div className="space-y-3">
            <ToggleField
              label="Show Camera Layer"
              description="Hiding preserves your recorded camera track and placement."
              checked={placement.visible && webcamConfig.enabled}
              onChange={(v) => updateWebcamConfig({ enabled: v })}
            />

            {placement.visible && webcamConfig.enabled && (
              <>
                <div className="space-y-1.5 pt-1 border-t border-[var(--divider-subtle)]">
                  <span className="block text-xs text-[var(--text-secondary)]">
                    Corner &amp; Custom Placement ({activeAspect.toUpperCase()})
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['top-left', 'Top Left'],
                        ['top-right', 'Top Right'],
                        ['bottom-left', 'Bottom Left'],
                        ['bottom-right', 'Bottom Right'],
                      ] as [WebcamCorner, string][]
                    ).map(([corner, label]) => {
                      const active = placement.corner === corner;
                      return (
                        <button
                          key={corner}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateWebcamConfig({ corner })}
                          className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    aria-pressed={placement.corner === 'custom'}
                    onClick={() => updateWebcamConfig({ corner: 'custom' })}
                    className={`w-full h-7 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer ${
                      placement.corner === 'custom'
                        ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Custom Coordinates
                  </button>
                </div>

                {placement.corner === 'custom' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateWebcamConfig({ corner: 'custom', customX: 0.5 })}
                        className="h-7 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer"
                      >
                        Center H
                      </button>
                      <button
                        type="button"
                        onClick={() => updateWebcamConfig({ corner: 'custom', customY: 0.5 })}
                        className="h-7 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer"
                      >
                        Center V
                      </button>
                    </div>
                    <SliderField
                      label="Custom X"
                      value={Math.round(placement.customX * 100)}
                      min={6}
                      max={94}
                      unit="%"
                      onChange={(v) => updateWebcamConfig({ customX: v / 100 })}
                    />
                    <SliderField
                      label="Custom Y"
                      value={Math.round(placement.customY * 100)}
                      min={6}
                      max={94}
                      unit="%"
                      onChange={(v) => updateWebcamConfig({ customY: v / 100 })}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="block text-xs text-[var(--text-secondary)]">Shape</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['circle', 'rounded', 'square', 'vertical'] as WebcamShape[]).map((shape) => {
                      const active = placement.shape === shape;
                      return (
                        <button
                          key={shape}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateWebcamConfig({ shape })}
                          className={`h-7 rounded-[var(--radius-xs)] border text-xs font-medium capitalize transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {shape}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <SliderField
                  label="Camera Size"
                  value={placement.sizePercent}
                  min={MIN_WEBCAM_SIZE_PERCENT}
                  max={MAX_WEBCAM_SIZE_PERCENT}
                  unit="%"
                  onChange={(v) => updateWebcamConfig({ sizePercent: v })}
                />

                <SliderField
                  label="Camera Opacity"
                  value={Math.round((webcamConfig.opacity ?? 1) * 100)}
                  min={15}
                  max={100}
                  unit="%"
                  onChange={(v) => updateWebcamConfig({ opacity: v / 100 })}
                />

                <SliderField
                  label="Camera Rotation"
                  value={Math.round(webcamConfig.rotationDeg ?? 0)}
                  min={-45}
                  max={45}
                  unit="°"
                  onChange={(v) => updateWebcamConfig({ rotationDeg: Math.abs(v) <= 2 ? 0 : v })}
                />

                {(placement.shape === 'rounded' || placement.shape === 'vertical') && (
                  <SliderField
                    label="Corner Radius"
                    value={webcamConfig.cornerRadius ?? 18}
                    min={0}
                    max={45}
                    unit="%"
                    onChange={(v) => updateWebcamConfig({ cornerRadius: v })}
                  />
                )}

                <SliderField
                  label="Border Width"
                  value={webcamConfig.borderWidth}
                  min={0}
                  max={8}
                  unit="px"
                  onChange={(v) => updateWebcamConfig({ borderWidth: v })}
                />

                {webcamConfig.borderWidth > 0 && (
                  <ColorSwatchPicker
                    label="Border Color"
                    value={webcamConfig.borderColor}
                    presets={BORDER_SWATCHES}
                    onChange={(c) => updateWebcamConfig({ borderColor: c })}
                  />
                )}

                <ToggleField
                  label="Mirror Horizontally"
                  checked={webcamConfig.mirrored}
                  onChange={(v) => updateWebcamConfig({ mirrored: v })}
                />
                <ToggleField
                  label="Drop Shadow"
                  checked={webcamConfig.shadowEnabled}
                  onChange={(v) => updateWebcamConfig({ shadowEnabled: v })}
                />
                <ToggleField
                  label="Auto-Shrink During Zoom"
                  checked={webcamConfig.autoShrinkOnZoom}
                  onChange={(v) => updateWebcamConfig({ autoShrinkOnZoom: v })}
                />

                <AdvancedSection title="Crop, Framing & AI Background">
                  <SliderField
                    label="Face Crop Zoom"
                    value={Math.round((webcamConfig.cropZoom ?? 1) * 100)}
                    min={100}
                    max={160}
                    unit="%"
                    onChange={(v) => updateWebcamConfig({ cropZoom: v / 100 })}
                  />
                  <SliderField
                    label="Vertical Framing"
                    value={Math.round((webcamConfig.cropOffsetY ?? 0) * 100)}
                    min={-25}
                    max={25}
                    unit="%"
                    onChange={(v) => updateWebcamConfig({ cropOffsetY: v / 100 })}
                  />

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span>AI Camera Background</span>
                      <div className="flex items-center gap-2">
                        {isLoadingModel && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-accent)]" />
                        )}
                        <button
                          type="button"
                          onClick={() => useProjectStore.getState().setAiModelsModalOpen(true)}
                          className="text-[11px] text-[var(--text-accent)] hover:underline cursor-pointer"
                        >
                          Model Status
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {BG_MODES.map((m) => {
                        const active = webcamConfig.bgMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => void handleSelectBgMode(m.id)}
                            className={`h-8 rounded-[var(--radius-sm)] border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                                : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>

                    {webcamConfig.bgMode === 'blur' && (
                      <SliderField
                        label="Bokeh Blur"
                        value={webcamConfig.bgBlurStrength}
                        min={4}
                        max={24}
                        unit="px"
                        onChange={(v) => updateWebcamConfig({ bgBlurStrength: v })}
                      />
                    )}

                    {webcamConfig.bgMode === 'backdrop' && (
                      <ColorSwatchPicker
                        label="Camera Backdrop"
                        value={webcamConfig.bgBackdropColor}
                        presets={BACKDROP_SWATCHES}
                        onChange={(c) => updateWebcamConfig({ bgBackdropColor: c })}
                      />
                    )}

                    {webcamConfig.bgMode !== 'original' && (
                      <div className="space-y-2 pt-1.5 border-t border-[var(--divider-subtle)]">
                        <SliderField
                          label="Edge Softness"
                          value={Number((webcamConfig.bgEdgeSoftness ?? 1.5).toFixed(1))}
                          min={0.5}
                          max={3.5}
                          step={0.5}
                          unit="px"
                          onChange={(v) => updateWebcamConfig({ bgEdgeSoftness: v })}
                        />
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)]">Inference Speed</span>
                          <div className="flex items-center gap-1" role="group" aria-label="Segmentation quality mode">
                            {(['balanced', 'crisp'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={(webcamConfig.bgQuality ?? 'balanced') === mode}
                                onClick={() => updateWebcamConfig({ bgQuality: mode })}
                                className={`px-2 py-0.5 rounded-[var(--radius-xs)] border text-[10px] capitalize cursor-pointer ${
                                  (webcamConfig.bgQuality ?? 'balanced') === mode
                                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                          <span>
                            {(() => {
                              const st = getCameraSegmenterStatus();
                              return st.loaded
                                ? `Active: ${st.delegate ?? 'GPU'} delegate`
                                : 'Loads verified MediaPipe on frame render';
                            })()}
                          </span>
                          <button
                            type="button"
                            data-testid="unload-segmenter-btn"
                            onClick={() => {
                              updateWebcamConfig({ bgMode: 'original' });
                              disposeCameraSegmenter();
                              addToast('Background segmentation turned off and model unloaded.', 'info');
                            }}
                            className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
                          >
                            Off &amp; Unload
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </AdvancedSection>
              </>
            )}
          </div>
        )}
      </InspectorSection>

      {/* Scene Layout Keyframes */}
      <InspectorSection
        title="Timeline Layout Keyframes"
        action={
          layoutSegments.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => recoverLegacyLayouts('all')}
              title="Remove all timeline layout segments"
            >
              Clear All
            </Button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          {TIMELINE_LAYOUT_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                const nowMs = useProjectStore.getState().currentTimeMs;
                addLayoutSegment({
                  startTimeMs: nowMs,
                  endTimeMs: nowMs + 3000,
                  layout: m.id,
                  origin: 'user',
                });
              }}
              className="h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {layoutSegments.length > 0 && (
          <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
            {layoutSegments.map((seg) => (
              <div
                key={seg.id}
                className={`w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                  seg.id === selectedLayoutId
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={seg.id === selectedLayoutId}
                  onClick={() => setSelectedLayoutId(seg.id)}
                  className="flex-1 flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="capitalize font-medium">{seg.layout.replace('-', ' ')}</span>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                    {(seg.startTimeMs / 1000).toFixed(1)}s–{(seg.endTimeMs / 1000).toFixed(1)}s
                  </span>
                </button>
                <IconButton
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${seg.layout} segment`}
                  title="Remove layout segment"
                  onClick={() => deleteLayoutSegment(seg.id)}
                  className="hover:text-[var(--status-error-text)]"
                >
                  <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>
    </div>
  );
}
