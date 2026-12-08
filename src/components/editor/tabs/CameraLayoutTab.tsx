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
        <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 text-zinc-400 text-center">
          No separate webcam track in this project. Record with Webcam enabled to style PiP &amp; AI cutout here.
        </div>
      ) : (
        <>
          <ToggleField
            label="Show Webcam Layer"
            checked={webcamConfig.enabled}
            onChange={(v) => updateWebcamConfig({ enabled: v })}
          />

          {/* AI Background Cutout / Blur */}
          <div className="p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                AI Camera Background
              </span>
              {isLoadingModel && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {BG_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => void handleSelectBgMode(m.id)}
                  className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    webcamConfig.bgMode === m.id
                      ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400'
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
                <span className="text-zinc-400">Backdrop Color</span>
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
            <label className="text-zinc-400 block">PiP Position</label>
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
                  onClick={() => updateWebcamConfig({ corner })}
                  className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    webcamConfig.corner === corner
                      ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => updateWebcamConfig({ corner: 'custom' })}
              className={`w-full py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                webcamConfig.corner === 'custom'
                  ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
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
            <label className="text-zinc-400 block">Shape</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['circle', 'rounded', 'vertical'] as WebcamShape[]).map((shape) => (
                <button
                  key={shape}
                  onClick={() => updateWebcamConfig({ shape })}
                  className={`py-1.5 rounded-lg border capitalize cursor-pointer ${
                    webcamConfig.shape === shape
                      ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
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

      {/* Scene Layout Track (Tella-style dynamic layouts) */}
      <div className="pt-3 border-t border-zinc-800 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-medium text-zinc-200 flex items-center gap-1.5">
            <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400" />
            Scene Layouts
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {LAYOUT_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() =>
                addLayoutSegment({
                  startTimeMs: currentTimeMs,
                  endTimeMs: currentTimeMs + 3000,
                  layout: m.id,
                })
              }
              className="py-1.5 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3 text-indigo-400" />
              {m.label}
            </button>
          ))}
        </div>

        {selectedLayout && (
          <div className="p-2.5 rounded-xl bg-zinc-900 border border-indigo-500/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-indigo-300 font-medium capitalize">
                Selected: {selectedLayout.layout}
              </span>
              <button
                onClick={() => deleteLayoutSegment(selectedLayout.id)}
                className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYOUT_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => updateLayoutSegment(selectedLayout.id, { layout: m.id })}
                  className={`py-1 rounded border text-[11px] cursor-pointer ${
                    selectedLayout.layout === m.id
                      ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400'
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
                onClick={() => setSelectedLayoutId(seg.id)}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between cursor-pointer ${
                  seg.id === selectedLayoutId
                    ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                }`}
              >
                <span className="capitalize">{seg.layout}</span>
                <span className="font-mono text-[11px] text-zinc-400">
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
