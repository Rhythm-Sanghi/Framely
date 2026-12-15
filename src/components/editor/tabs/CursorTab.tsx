import { useRef } from 'react';
import {
  MousePointer2,
  Puzzle,
  RotateCcw,
  Sparkles,
  Upload,
  Wand2,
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
import { Button, EmptyState, IconButton, InspectorSection } from '../../ui';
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
    addToast(
      `Created ${generated.length} zoom segment${generated.length === 1 ? '' : 's'} from clicks.`,
      'success'
    );
  };

  const handleImportJson = async (file: File) => {
    try {
      if (file.size > 25 * 1024 * 1024) {
        addToast('Telemetry JSON file exceeds 25 MB limit.', 'error');
        return;
      }
      const text = await file.text();
      const parsed = JSON.parse(text, (k, v) =>
        k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v
      ) as TelemetryTrack;
      if (!parsed || !Array.isArray(parsed.cursorEvents)) {
        throw new Error('Invalid telemetry JSON');
      }
      const safeCursorEvents = parsed.cursorEvents
        .filter(
          (ev) =>
            ev &&
            typeof ev.t === 'number' &&
            Number.isFinite(ev.t) &&
            typeof ev.x === 'number' &&
            Number.isFinite(ev.x) &&
            typeof ev.y === 'number' &&
            Number.isFinite(ev.y)
        )
        .slice(0, 120_000);
      const safeKeyEvents = Array.isArray(parsed.keyEvents)
        ? parsed.keyEvents
            .filter((k) => k && typeof k.t === 'number' && Number.isFinite(k.t) && Array.isArray(k.keys))
            .slice(0, 20_000)
        : [];
      setTelemetry({
        source: 'imported',
        cursorEvents: safeCursorEvents,
        keyEvents: safeKeyEvents,
      });
      addToast(`Imported ${safeCursorEvents.length} cursor events`, 'success');
    } catch {
      addToast('Could not parse .telemetry.json file', 'error');
    }
  };

  const cal = cursorConfig.calibration ?? DEFAULT_CURSOR_CALIBRATION;
  const isCalTuned =
    cal.offsetX !== 0 || cal.offsetY !== 0 || cal.scaleX !== 1 || cal.scaleY !== 1;

  if (project.media.captureSource === 'camera') {
    return (
      <div className="p-4" data-testid="cursor-camera-only-notice">
        <EmptyState
          icon={<MousePointer2 className="w-4 h-4" strokeWidth={1.75} />}
          title="Cursor Tracking Unavailable for Camera Recordings"
          description="Camera-only recordings do not capture a desktop cursor or click telemetry. Trim, zoom keyframes, captions, overlays, and audio tools remain available."
        />
      </div>
    );
  }

  return (
    <div>
      {/* Telemetry Source & Actions */}
      <InspectorSection
        title="Cursor Telemetry"
        noBorder
        action={
          <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
            {telemetry ? `${telemetry.cursorEvents.length} pts · ${clickCount} clicks` : 'None'}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="primary"
            size="sm"
            onClick={handleAutoZoomFromClicks}
            iconLeft={<Wand2 className="w-3.5 h-3.5" strokeWidth={1.75} />}
          >
            Auto-Zoom
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleSimulate}
            iconLeft={<Sparkles className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />}
          >
            Demo Path
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="subtle"
            size="sm"
            className="flex-1"
            iconLeft={<Upload className="w-3.5 h-3.5" strokeWidth={1.75} />}
            onClick={() => fileRef.current?.click()}
          >
            Import .telemetry.json
          </Button>
          <IconButton
            variant="subtle"
            size="sm"
            aria-label="Chrome Extension Setup"
            title="Chrome Extension & Desktop Companion Setup"
            onClick={() => setExtensionModalOpen(true)}
          >
            <Puzzle className="w-3.5 h-3.5 text-[var(--text-accent)]" strokeWidth={1.75} />
          </IconButton>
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
      </InspectorSection>

      {/* Synthetic Cursor Styling & Physics */}
      <InspectorSection
        title="Synthetic Cursor"
        action={
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Reset cursor defaults"
            title="Reset cursor defaults"
            onClick={() => updateCursorConfig(DEFAULT_CURSOR_CONFIG)}
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
          </IconButton>
        }
      >
        <ToggleField
          label="Render Synthetic Cursor"
          description="Draw crisp scalable vector pointer over telemetry path."
          checked={cursorConfig.enabled}
          onChange={(v) => updateCursorConfig({ enabled: v })}
        />

        {cursorConfig.enabled && (
          <div className="space-y-3 pt-1">
            <div>
              <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
                Cursor Style
              </span>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Cursor visual style">
                {(
                  [
                    ['macos', 'macOS Pointer'],
                    ['dot', 'Minimal Dot'],
                    ['spotlight', 'Spotlight Ring'],
                    ['hidden', 'Hidden'],
                  ] as [SyntheticCursorTheme, string][]
                ).map(([theme, label]) => {
                  const active = cursorConfig.theme === theme;
                  if (project.media.captureSource === 'camera') {
    return (
      <div className="p-4" data-testid="cursor-camera-only-notice">
        <EmptyState
          icon={<MousePointer2 className="w-4 h-4" strokeWidth={1.75} />}
          title="Cursor Tracking Unavailable for Camera Recordings"
          description="Camera-only recordings do not capture a desktop cursor or click telemetry. Trim, zoom keyframes, captions, overlays, and audio tools remain available."
        />
      </div>
    );
  }

  return (
                    <button
                      key={theme}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateCursorConfig({ theme })}
                      className={`h-8 px-2 rounded-[var(--radius-sm)] border text-xs font-medium transition-colors cursor-pointer ${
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
            </div>

            <SliderField
              label="Cursor Scale"
              value={cursorConfig.scale}
              min={1.0}
              max={3.0}
              step={0.1}
              unit="×"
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
              <div className="space-y-2.5 pt-1 pl-2 border-l border-[var(--divider-subtle)]">
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['macos-trackpad', 'macOS'],
                      ['mechanical-soft', 'Mechanical'],
                      ['glass-pop', 'Glass Pop'],
                    ] as const
                  ).map(([styleId, label]) => {
                    const active = (cursorConfig.clickSoundStyle ?? 'macos-trackpad') === styleId;
                    if (project.media.captureSource === 'camera') {
    return (
      <div className="p-4" data-testid="cursor-camera-only-notice">
        <EmptyState
          icon={<MousePointer2 className="w-4 h-4" strokeWidth={1.75} />}
          title="Cursor Tracking Unavailable for Camera Recordings"
          description="Camera-only recordings do not capture a desktop cursor or click telemetry. Trim, zoom keyframes, captions, overlays, and audio tools remain available."
        />
      </div>
    );
  }

  return (
                      <button
                        key={styleId}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateCursorConfig({ clickSoundStyle: styleId })}
                        className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium transition-colors cursor-pointer ${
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
          </div>
        )}
      </InspectorSection>

      {/* Multi-Monitor Calibration */}
      {cursorConfig.enabled && (
        <AdvancedSection
          title={
            isCalTuned
              ? 'Multi-Monitor Calibration (Tuned)'
              : 'Multi-Monitor Calibration'
          }
        >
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
          <Button
            variant="subtle"
            size="sm"
            className="w-full"
            onClick={() =>
              updateCursorConfig({ calibration: { ...DEFAULT_CURSOR_CALIBRATION } })
            }
          >
            Reset Calibration
          </Button>
        </AdvancedSection>
      )}

      {/* Keystroke HUD */}
      <InspectorSection title="Keystroke HUD">
        <ToggleField
          label="Show Shortcut Keycaps"
          checked={keyHudConfig.enabled}
          onChange={(v) => updateKeystrokeHudConfig({ enabled: v })}
        />
        {keyHudConfig.enabled && (
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Keystroke HUD position">
            {(['bottom-left', 'bottom-center', 'bottom-right'] as const).map((pos) => {
              const active = keyHudConfig.position === pos;
              if (project.media.captureSource === 'camera') {
    return (
      <div className="p-4" data-testid="cursor-camera-only-notice">
        <EmptyState
          icon={<MousePointer2 className="w-4 h-4" strokeWidth={1.75} />}
          title="Cursor Tracking Unavailable for Camera Recordings"
          description="Camera-only recordings do not capture a desktop cursor or click telemetry. Trim, zoom keyframes, captions, overlays, and audio tools remain available."
        />
      </div>
    );
  }

  return (
                <button
                  key={pos}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateKeystrokeHudConfig({ position: pos })}
                  className={`h-7 rounded-[var(--radius-xs)] border text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {pos.replace('bottom-', '')}
                </button>
              );
            })}
          </div>
        )}
      </InspectorSection>

      {/* Mouse click indicator note without redundant chrome */}
      {!cursorConfig.enabled && (
        <div className="px-4 py-2 text-xs text-[var(--text-muted)] flex items-center gap-1.5">
          <MousePointer2 className="w-3.5 h-3.5 shrink-0" />
          <span>Enable Synthetic Cursor to customize pointer visuals.</span>
        </div>
      )}
    </div>
  );
}
