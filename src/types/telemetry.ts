export type CursorEventType = 'move' | 'click' | 'mousedown' | 'mouseup' | 'scroll';

export type CursorIconStyle = 'default' | 'pointer' | 'text';

export type SyntheticCursorTheme = 'macos' | 'dot' | 'spotlight' | 'hidden';

export type ClickSoundStyle = 'macos-trackpad' | 'mechanical-soft' | 'glass-pop';

export interface CursorEvent {
  t: number; // elapsed ms relative to recording start
  x: number; // normalized 0..1 relative to captured viewport
  y: number; // normalized 0..1 relative to captured viewport
  type: CursorEventType;
  cursorStyle: CursorIconStyle;
}

export interface KeyEvent {
  t: number; // elapsed ms relative to recording start
  keys: string[]; // e.g. ['⌘', 'K'] or ['Ctrl', 'S']
  durationMs: number;
}

export interface TelemetryTrack {
  source: 'extension' | 'desktop-bridge' | 'simulator' | 'imported';
  viewportWidth?: number;
  viewportHeight?: number;
  cursorEvents: CursorEvent[];
  keyEvents: KeyEvent[];
}

export interface CursorCalibration {
  offsetX: number; // -0.5 .. 0.5
  offsetY: number; // -0.5 .. 0.5
  scaleX: number; // 0.5 .. 2.0
  scaleY: number; // 0.5 .. 2.0
}

export const DEFAULT_CURSOR_CALIBRATION: CursorCalibration = {
  offsetX: 0,
  offsetY: 0,
  scaleX: 1,
  scaleY: 1,
};

export interface CursorConfig {
  enabled: boolean;
  theme: SyntheticCursorTheme;
  scale: number; // 1.0 - 3.0
  smoothing: number; // 0 (raw) - 1 (ultra-smooth Kalman/spring glide)
  hideWhenIdle: boolean; // hide after 2s without movement
  clickRipples: boolean;
  clickSoundEnabled: boolean;
  clickSoundStyle?: ClickSoundStyle;
  clickSoundVolume?: number; // 0..1
  motionBlur?: boolean;
  rippleColor: string;
  calibration?: CursorCalibration;
}

export interface KeystrokeHudConfig {
  enabled: boolean;
  position: 'bottom-center' | 'bottom-left' | 'bottom-right';
  scale: number; // 0.8 - 1.4
}

export const DEFAULT_CURSOR_CONFIG: CursorConfig = {
  enabled: true,
  theme: 'macos',
  scale: 1.35,
  smoothing: 0.72,
  hideWhenIdle: true,
  clickRipples: true,
  clickSoundEnabled: false,
  clickSoundStyle: 'macos-trackpad',
  clickSoundVolume: 0.45,
  motionBlur: true,
  rippleColor: '#6366f1',
};

export const DEFAULT_KEYSTROKE_HUD_CONFIG: KeystrokeHudConfig = {
  enabled: true,
  position: 'bottom-center',
  scale: 1.0,
};
