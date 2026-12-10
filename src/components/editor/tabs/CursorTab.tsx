import { useRef } from 'react';
import {
  MousePointer2,
  Sparkles,
  Upload,
  Wand2,
  Puzzle,
  Keyboard,
} from 'lucide-react';
import {
  generateAutoZoomsFromClicks,
  generateDemoTelemetrySimulator,
} from '../../../engine/compositor/cursorRenderer';
import { getEditedDurationMs, useProjectStore } from '../../../store/useProjectStore';
import {
  DEFAULT_CURSOR_CALIBRATION,
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
  type SyntheticCursorTheme,
  type TelemetryTrack,
} from '../../../types/telemetry';
import { AdvancedSection, SliderField, ToggleField } from '../InspectorControls';

export function CursorTab() {
  const project = useProjectStore((s) => s.project);
  const updateCursorConfig = useProjectStore((s) => s.updateCursorConfig);
  const updateKeystrokeHudConfig = useProjectStore((s) => s.updateKeystrokeHudConfig);
  const setTelemetry = useProjectStore((s) => s.setTelemetry);
  const setZoomSegments = useProjectStore((s) => s.setZoomSegments);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const fileRef = useRef<HTMLInputElement>(null);

  if (!project) return null;

  const cursorConfig = project.cursorConfig ?? DEFAULT_CURSOR_CONFIG;
  const keyHudConfig = project.keystrokeHudConfig ?? DEFAULT_KEYSTROKE_HUD_CONFIG;
  const telemetry = project.telemetry;
  const clickCount =
    telemetry?.cursorEvents.filter((e) => e.type === 'click' || e.type === 'mousedown').length ?? 0;

  const handleSimulate = () => {
    const durationMs = Math.max(2000, getEditedDurationMs(project.clips));
    const sim = generateDemoTelemetrySimulator(durationMs);
    setTelemetry(sim);
    addToast(
      `Generated demo cursor path (${sim.cursorEvents.length} samples, ${sim.keyEvents.length} shortcuts)`,
      'success'
    );
  };

  const handleAutoZoomFromClicks = () => {
    if (!telemetry) {
      addToast('No telemetry found. Simulate demo cursor or import .telemetry.json first.', 'info');
      return;
    }
    const generated = generateAutoZoomsFromClicks(telemetry, project.clips);
    if (generated.length === 0) {
      addToast('No click events found in telemetry.', 'info');
      return;
    }
    setZoomSegments([...project.zoomSegments, ...generated]);
    addToast(`Created ${generated.length} zoom segment${generated.length === 1 ? '' : 's'} from clicks.`, 'success');
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as TelemetryTrack;
      if (!Array.isArray(parsed.cursorEvents)) {
        throw new Error('Invalid telemetry JSON');
      }
      setTelemetry({
        source: 'imported',
        cursorEvents: parsed.cursorEvents,
        keyEvents: Array.isArray(parsed.keyEvents) ? parsed.keyEvents : [],
      });
      addToast(`Imported ${parsed.cursorEvents.length} cursor events`, 'success');
    } catch {
      addToast('Could not parse .telemetry.json file', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Telemetry Status & Actions */}
      <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
            <MousePointer2 className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" />
            Cursor Telemetry
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
            {telemetry ? `${telemetry.cursorEvents.length} pts · ${clickCount} clicks` : 'None'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleAutoZoomFromClicks}
            className="h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Wand2 className="w-3 h-3 shrink-0" />
            <span>Auto-Zoom</span>
          </button>
          <button
            type="button"
            onClick={handleSimulate}
            className="h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Sparkles className="w-3 h-3 text-[var(--text-accent)] shrink-0" />
            <span>Demo Path</span>
          </button>
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex-1 h-8 px-2 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1 cursor-pointer transition-colors"
          >
            <Upload className="w-3 h-3 shrink-0" />
            Import .telemetry.json
          </button>
          <button
            type="button"
            aria-label="Chrome Extension Setup"
            onClick={() => setExtensionModalOpen(true)}
            className="h-8 px-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-accent)] flex items-center justify-center gap-1 cursor-pointer transition-colors"
            title="Chrome Extension Setup"
          >
            <Puzzle className="w-3 h-3" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportJson(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <ToggleField
        label="Render Synthetic Cursor"
        checked={cursorConfig.enabled}
        onChange={(v) => updateCursorConfig({ enabled: v })}
      />

      {cursorConfig.enabled && (
        <>
          <div className="space-y-1.5">
            <label className="text-zinc-400 block">Cursor Style</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['macos', 'macOS Pointer'],
                  ['dot', 'Minimal Dot'],
                  ['spotlight', 'Spotlight Ring'],
                  ['hidden', 'Hidden'],
                ] as [SyntheticCursorTheme, string][]
              ).map(([theme, label]) => (
                <button
                  key={theme}
                  onClick={() => updateCursorConfig({ theme })}
                  className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    cursorConfig.theme === theme
                      ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <SliderField
            label="Cursor Scale"
            value={cursorConfig.scale}
            min={1.0}
            max={3.0}
            step={0.1}
            unit="x"
            onChange={(v) => updateCursorConfig({ scale: v })}
          />

          <SliderField
            label="Spring Smoothing"
            value={Math.round(cursorConfig.smoothing * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => updateCursorConfig({ smoothing: v / 100 })}
          />

          <ToggleField
            label="Hide Cursor When Idle (>2s)"
            checked={cursorConfig.hideWhenIdle}
            onChange={(v) => updateCursorConfig({ hideWhenIdle: v })}
          />

          <ToggleField
            label="Click Ripple Rings"
            checked={cursorConfig.clickRipples}
            onChange={(v) => updateCursorConfig({ clickRipples: v })}
          />

          <ToggleField
            label="Cursor Motion-Blur Trail"
            checked={cursorConfig.motionBlur ?? true}
            onChange={(v) => updateCursorConfig({ motionBlur: v })}
          />

          <ToggleField
            label="Tactile Click Sound (Live & Export)"
            checked={cursorConfig.clickSoundEnabled}
            onChange={(v) => updateCursorConfig({ clickSoundEnabled: v })}
          />

          {cursorConfig.clickSoundEnabled && (
            <div className="p-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['macos-trackpad', 'macOS'],
                    ['mechanical-soft', 'Mechanical'],
                    ['glass-pop', 'Glass Pop'],
                  ] as const
                ).map(([styleId, label]) => (
                  <button
                    key={styleId}
                    onClick={() => updateCursorConfig({ clickSoundStyle: styleId })}
                    className={`py-1 rounded border text-[10px] font-medium cursor-pointer ${
                      (cursorConfig.clickSoundStyle ?? 'macos-trackpad') === styleId
                        ? 'bg-indigo-500/20 border-indigo-500 text-indigo-200'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <SliderField
                label="Click Volume"
                value={Math.round((cursorConfig.clickSoundVolume ?? 0.45) * 100)}
                min={10}
                max={100}
                unit="%"
                onChange={(v) => updateCursorConfig({ clickSoundVolume: v / 100 })}
              />
            </div>
          )}
        </>
      )}

      {/* Multi-Monitor Calibration */}
      {cursorConfig.enabled && (
        <AdvancedSection
          title={
            cursorConfig.calibration &&
            (cursorConfig.calibration.offsetX !== 0 ||
              cursorConfig.calibration.offsetY !== 0 ||
              cursorConfig.calibration.scaleX !== 1 ||
              cursorConfig.calibration.scaleY !== 1)
              ? 'Multi-Monitor Calibration (Tuned)'
              : 'Multi-Monitor Calibration'
          }
        >
          {(() => {
            const cal = cursorConfig.calibration ?? DEFAULT_CURSOR_CALIBRATION;
            return (
              <div className="space-y-2.5">
                <SliderField
                  label="Horizontal Offset"
                  value={Math.round(cal.offsetX * 100)}
                  min={-40}
                  max={40}
                  unit="%"
                  onChange={(v) =>
                    updateCursorConfig({ calibration: { ...cal, offsetX: v / 100 } })
                  }
                />
                <SliderField
                  label="Vertical Offset"
                  value={Math.round(cal.offsetY * 100)}
                  min={-40}
                  max={40}
                  unit="%"
                  onChange={(v) =>
                    updateCursorConfig({ calibration: { ...cal, offsetY: v / 100 } })
                  }
                />
                <SliderField
                  label="Horizontal Scale"
                  value={Math.round(cal.scaleX * 100)}
                  min={50}
                  max={180}
                  unit="%"
                  onChange={(v) =>
                    updateCursorConfig({ calibration: { ...cal, scaleX: v / 100 } })
                  }
                />
                <SliderField
                  label="Vertical Scale"
                  value={Math.round(cal.scaleY * 100)}
                  min={50}
                  max={180}
                  unit="%"
                  onChange={(v) =>
                    updateCursorConfig({ calibration: { ...cal, scaleY: v / 100 } })
                  }
                />
                <div className="flex gap-1.5">
                  <button
                    onClick={() => updateCursorConfig({ calibration: { ...DEFAULT_CURSOR_CALIBRATION } })}
                    className="flex-1 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
                  >
                    Reset Calibration
                  </button>
                </div>
              </div>
            );
          })()}
        </AdvancedSection>
      )}

      {/* Keystroke HUD */}
      <div className="pt-3 border-t border-zinc-800 space-y-3">
        <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
          <Keyboard className="w-3.5 h-3.5 text-indigo-400" />
          <span>Keystroke HUD</span>
        </div>
        <ToggleField
          label="Show Shortcut Keycaps"
          checked={keyHudConfig.enabled}
          onChange={(v) => updateKeystrokeHudConfig({ enabled: v })}
        />
        {keyHudConfig.enabled && (
          <div className="grid grid-cols-3 gap-1.5">
            {(['bottom-left', 'bottom-center', 'bottom-right'] as const).map((pos) => (
              <button
                key={pos}
                onClick={() => updateKeystrokeHudConfig({ position: pos })}
                className={`py-1.5 rounded-lg border text-[11px] capitalize cursor-pointer ${
                  keyHudConfig.position === pos
                    ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                }`}
              >
                {pos.replace('bottom-', '')}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
