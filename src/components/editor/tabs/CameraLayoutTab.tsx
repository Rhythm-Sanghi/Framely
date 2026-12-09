import { useState } from 'react';
import { Sparkles, LayoutTemplate, Plus, Trash2, Loader2 } from 'lucide-react';
import { preloadCameraSegmenter } from '../../../engine/vision/cameraSegmenter';
import { useProjectStore } from '../../../store/useProjectStore';
import type {
  SceneLayoutMode,
  WebcamBgMode,
  WebcamCorner,
  WebcamShape,
} from '../../../types/project';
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
        addToast('MediaPipe segmentation could not load (offline/blocked). Falling back to original.', 'error');
      }
    }
  };

  return (
    <div className="space-y-4">
      {!project.media.webcamBlobId ? (
        <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-center">
          No separate webcam track in this project. Record with Webcam enabled to style PiP and AI cutout here.
        </div>
      ) : (
        <>
          <ToggleField
            label="Show Webcam Layer"
            checked={webcamConfig.enabled}
            onChange={(v) => updateWebcamConfig({ enabled: v })}
          />

          {/* AI Background Cutout / Blur */}
          <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                AI Camera Background
              </span>
              {isLoadingModel && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-accent)]" />}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {BG_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void handleSelectBgMode(m.id)}
                  className={`py-1.5 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
                    webcamConfig.bgMode === m.id
                      ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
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
              <label className="flex items-center justify-between pt-1">
                <span className="text-[var(--text-secondary)]">Backdrop Color</span>
                <input
                  type="color"
                  value={webcamConfig.bgBackdropColor}
                  onChange={(e) => updateWebcamConfig({ bgBackdropColor: e.target.value })}
                  className="w-8 h-6 bg-transparent cursor-pointer"
                />
              </label>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[var(--text-secondary)] block">PiP Position</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['top-left', 'Top Left'],
                  ['top-right', 'Top Right'],
                  ['bottom-left', 'Bottom Left'],
                  ['bottom-right', 'Bottom Right'],
                ] as [WebcamCorner, string][]
              ).map(([corner, label]) => (
                <button
                  key={corner}
                  type="button"
                  onClick={() => updateWebcamConfig({ corner })}
                  className={`py-1.5 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
                    webcamConfig.corner === corner
                      ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => updateWebcamConfig({ corner: 'custom' })}
              className={`w-full py-1.5 rounded-[var(--radius-sm)] border text-xs font-medium cursor-pointer transition-colors ${
                webcamConfig.corner === 'custom'
                  ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Custom Coordinates
            </button>
          </div>

          {webcamConfig.corner === 'custom' && (
            <div className="space-y-3">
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
            <label className="text-[var(--text-secondary)] block">Shape</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['circle', 'rounded', 'vertical'] as WebcamShape[]).map((shape) => (
                <button
                  key={shape}
                  type="button"
                  onClick={() => updateWebcamConfig({ shape })}
                  className={`py-1.5 rounded-[var(--radius-sm)] border capitalize cursor-pointer transition-colors ${
                    webcamConfig.shape === shape
                      ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {shape}
                </button>
              ))}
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

      {/* Scene Layout Track */}
      <div className="pt-3 border-t border-[var(--divider-subtle)] space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
            <LayoutTemplate className="w-3.5 h-3.5 text-[var(--text-accent)]" />
            Scene Layouts
          </span>
        </div>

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
              className="py-1.5 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3 text-[var(--text-accent)]" />
              {m.label}
            </button>
          ))}
        </div>

        {selectedLayout && (
          <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--action-primary)]/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-accent)] font-medium capitalize">
                Selected: {selectedLayout.layout}
              </span>
              <button
                type="button"
                aria-label="Delete scene layout"
                onClick={() => deleteLayoutSegment(selectedLayout.id)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger-text)] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYOUT_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateLayoutSegment(selectedLayout.id, { layout: m.id })}
                  className={`py-1 rounded-[var(--radius-xs)] border text-[11px] cursor-pointer transition-colors ${
                    selectedLayout.layout === m.id
                      ? 'bg-[var(--action-primary)]/18 border-[var(--action-primary)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {layoutSegments.length > 0 && (
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {layoutSegments.map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSelectedLayoutId(seg.id)}
                className={`w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border text-left flex items-center justify-between cursor-pointer transition-colors ${
                  seg.id === selectedLayoutId
                    ? 'bg-[var(--action-primary)]/15 border-[var(--action-primary)]/50 text-[var(--text-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="capitalize">{seg.layout}</span>
                <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                  {(seg.startTimeMs / 1000).toFixed(1)}s–{(seg.endTimeMs / 1000).toFixed(1)}s
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
