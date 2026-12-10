import { useState } from 'react';
import { Camera, Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { preloadCameraSegmenter } from '../../../engine/vision/cameraSegmenter';
import { useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_WEBCAM_CONFIG,
  type SceneLayoutMode,
  type WebcamBgMode,
  type WebcamCorner,
  type WebcamShape,
} from '../../../types/project';
import { ColorSwatchPicker, EmptyState, IconButton, InspectorSection } from '../../ui';
import { SliderField, ToggleField } from '../InspectorControls';

const BG_MODES: { id: WebcamBgMode; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'blur', label: 'Portrait Blur' },
  { id: 'cutout', label: 'Cutout' },
  { id: 'backdrop', label: 'Backdrop' },
];

const LAYOUT_MODES: { id: SceneLayoutMode; label: string }[] = [
  { id: 'pip', label: 'PiP Corner' },
  { id: 'split', label: 'Split Screen' },
  { id: 'camera-focus', label: 'Cam Focus' },
  { id: 'screen-only', label: 'Screen Only' },
];

const BACKDROP_SWATCHES = ['#0C0C0E', '#18181D', '#242429', '#596FC9', '#F7F7F5'];

export function CameraLayoutTab() {
  const project = useProjectStore((s) => s.project);
  const currentTimeMs = useProjectStore((s) => s.currentTimeMs);
  const selectedLayoutId = useProjectStore((s) => s.selectedLayoutId);

  const updateWebcamConfig = useProjectStore((s) => s.updateWebcamConfig);
  const addLayoutSegment = useProjectStore((s) => s.addLayoutSegment);
  const updateLayoutSegment = useProjectStore((s) => s.updateLayoutSegment);
  const deleteLayoutSegment = useProjectStore((s) => s.deleteLayoutSegment);
  const setSelectedLayoutId = useProjectStore((s) => s.setSelectedLayoutId);
  const addToast = useProjectStore((s) => s.addToast);

  const [isLoadingModel, setIsLoadingModel] = useState(false);

  if (!project) return null;

  const { webcamConfig } = project;
  const layoutSegments = project.layoutSegments ?? [];
  const selectedLayout = layoutSegments.find((l) => l.id === selectedLayoutId) ?? null;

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
      <InspectorSection
        title="Camera Overlay"
        noBorder
        action={
          project.media.webcamBlobId ? (
            <IconButton
              variant="ghost"
              size="sm"
              aria-label="Reset camera defaults"
              title="Reset camera defaults"
              onClick={() => updateWebcamConfig(DEFAULT_WEBCAM_CONFIG)}
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            </IconButton>
          ) : undefined
        }
      >
        {!project.media.webcamBlobId ? (
          <EmptyState
            icon={<Camera className="w-4 h-4" strokeWidth={1.75} />}
            title="No Camera Track"
            description="Record with Webcam enabled to style Picture-in-Picture and AI portrait backgrounds."
          />
        ) : (
          <div className="space-y-3">
            <ToggleField
              label="Show Webcam Layer"
              checked={webcamConfig.enabled}
              onChange={(v) => updateWebcamConfig({ enabled: v })}
            />

            {webcamConfig.enabled && (
              <>
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>AI Camera Background</span>
                    {isLoadingModel && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-accent)]" />
                    )}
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
                    <div className="space-y-1.5 pt-0.5">
                      <span className="block text-xs text-[var(--text-secondary)]">
                        Backdrop Color
                      </span>
                      <ColorSwatchPicker
                        label="Camera backdrop color"
                        value={webcamConfig.bgBackdropColor}
                        presets={BACKDROP_SWATCHES}
                        onChange={(c) => updateWebcamConfig({ bgBackdropColor: c })}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 pt-1 border-t border-[var(--divider-subtle)]">
                  <span className="block text-xs text-[var(--text-secondary)]">PiP Position</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['top-left', 'Top Left'],
                        ['top-right', 'Top Right'],
                        ['bottom-left', 'Bottom Left'],
                        ['bottom-right', 'Bottom Right'],
                      ] as [WebcamCorner, string][]
                    ).map(([corner, label]) => {
                      const active = webcamConfig.corner === corner;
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
                    aria-pressed={webcamConfig.corner === 'custom'}
                    onClick={() => updateWebcamConfig({ corner: 'custom' })}
                    className={`w-full h-7 rounded-[var(--radius-xs)] border text-xs font-medium transition-colors cursor-pointer ${
                      webcamConfig.corner === 'custom'
                        ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Custom Coordinates
                  </button>
                </div>

                {webcamConfig.corner === 'custom' && (
                  <div className="space-y-2.5">
                    <SliderField
                      label="Custom X"
                      value={Math.round(webcamConfig.customX * 100)}
                      min={5}
                      max={95}
                      unit="%"
                      onChange={(v) => updateWebcamConfig({ customX: v / 100 })}
                    />
                    <SliderField
                      label="Custom Y"
                      value={Math.round(webcamConfig.customY * 100)}
                      min={5}
                      max={95}
                      unit="%"
                      onChange={(v) => updateWebcamConfig({ customY: v / 100 })}
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="block text-xs text-[var(--text-secondary)]">Shape</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['circle', 'rounded', 'vertical'] as WebcamShape[]).map((shape) => {
                      const active = webcamConfig.shape === shape;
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
                  label="PiP Size"
                  value={webcamConfig.sizePercent}
                  min={10}
                  max={35}
                  unit="%"
                  onChange={(v) => updateWebcamConfig({ sizePercent: v })}
                />
                <SliderField
                  label="Border Width"
                  value={webcamConfig.borderWidth}
                  min={0}
                  max={8}
                  unit="px"
                  onChange={(v) => updateWebcamConfig({ borderWidth: v })}
                />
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
              </>
            )}
          </div>
        )}
      </InspectorSection>

      {/* Scene Layout Keyframes */}
      <InspectorSection title="Scene Layouts">
        <div className="grid grid-cols-2 gap-1.5">
          {LAYOUT_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() =>
                addLayoutSegment({
                  startTimeMs: currentTimeMs,
                  endTimeMs: currentTimeMs + 3000,
                  layout: m.id,
                })
              }
              className="h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3 text-[var(--text-accent)] shrink-0" strokeWidth={1.75} />
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {selectedLayout && (
          <div className="pt-2 space-y-2 border-t border-[var(--divider-subtle)]">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--status-success-text)] font-medium capitalize">
                Selected: {selectedLayout.layout.replace('-', ' ')}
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
              {LAYOUT_MODES.map((m) => {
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
          </div>
        )}

        {layoutSegments.length > 0 && (
          <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
            {layoutSegments.map((seg) => (
              <button
                key={seg.id}
                type="button"
                aria-pressed={seg.id === selectedLayoutId}
                onClick={() => setSelectedLayoutId(seg.id)}
                className={`w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-left text-xs flex items-center justify-between cursor-pointer transition-colors ${
                  seg.id === selectedLayoutId
                    ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="capitalize font-medium">{seg.layout.replace('-', ' ')}</span>
                <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                  {(seg.startTimeMs / 1000).toFixed(1)}s–{(seg.endTimeMs / 1000).toFixed(1)}s
                </span>
              </button>
            ))}
          </div>
        )}
      </InspectorSection>
    </div>
  );
}
