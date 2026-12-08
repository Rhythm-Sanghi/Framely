import type { Clip, SourceCropRect, ZoomSegment } from '../../types/project';
import type {
  CursorConfig,
  CursorEvent,
  CursorIconStyle,
  KeystrokeHudConfig,
  TelemetryTrack,
} from '../../types/telemetry';
import type { FrameRect } from './renderFrame';
import type { CameraTransform } from './springMath';
import { getClipDurationMs } from './timelineMath';

export interface SmoothedCursorState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  cursorStyle: CursorIconStyle;
  opacity: number;
  visible: boolean;
}

function findCursorSampleAt(events: CursorEvent[], tMs: number): CursorEvent | null {
  if (events.length === 0) return null;
  let lo = 0;
  let hi = events.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (events[mid].t <= tMs) lo = mid;
    else hi = mid - 1;
  }
  return events[lo];
}

/**
 * Deterministic Kalman/spring-damped cursor smoother over a 500ms lookback window.
 */
export function solveSmoothedCursor(
  telemetry: TelemetryTrack | undefined,
  sourceTimeMs: number,
  config: CursorConfig
): SmoothedCursorState {
  if (!telemetry || telemetry.cursorEvents.length === 0 || !config.enabled || config.theme === 'hidden') {
    return { x: 0.5, y: 0.5, vx: 0, vy: 0, cursorStyle: 'default', opacity: 0, visible: false };
  }

  const events = telemetry.cursorEvents;
  const first = events[0];
  if (sourceTimeMs < first.t - 50) {
    return { x: first.x, y: first.y, vx: 0, vy: 0, cursorStyle: first.cursorStyle, opacity: 0, visible: false };
  }

  const currentSample = findCursorSampleAt(events, sourceTimeMs) ?? first;

  // Idle fade-out check (>2s without significant movement)
  let opacity = 1;
  if (config.hideWhenIdle) {
    let lastActiveT = currentSample.t;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].t <= sourceTimeMs) {
        lastActiveT = events[i].t;
        break;
      }
    }
    const idleMs = sourceTimeMs - lastActiveT;
    if (idleMs > 2000) {
      opacity = Math.max(0, 1 - (idleMs - 2000) / 350);
    }
  }
  if (opacity <= 0.01) {
    return { x: currentSample.x, y: currentSample.y, vx: 0, vy: 0, cursorStyle: currentSample.cursorStyle, opacity: 0, visible: false };
  }

  if (config.smoothing <= 0.02) {
    const prevSample = findCursorSampleAt(events, Math.max(0, sourceTimeMs - 32)) ?? currentSample;
    const dtSec = Math.max(0.016, (currentSample.t - prevSample.t) / 1000);
    return {
      x: currentSample.x,
      y: currentSample.y,
      vx: (currentSample.x - prevSample.x) / dtSec,
      vy: (currentSample.y - prevSample.y) / dtSec,
      cursorStyle: currentSample.cursorStyle,
      opacity,
      visible: true,
    };
  }

  // Deterministic 120Hz exponential/spring filter over preceding 450ms
  const lookback = 450;
  const startT = Math.max(first.t, sourceTimeMs - lookback);
  const initSample = findCursorSampleAt(events, startT) ?? first;
  let x = initSample.x;
  let y = initSample.y;
  let vx = 0;
  let vy = 0;

  const stepMs = 1000 / 120;
  const stiffness = 360 - config.smoothing * 240; // 360 -> 120
  const damping = 36 - config.smoothing * 14; // 36 -> 22

  for (let t = startT; t < sourceTimeMs; t += stepMs) {
    const dt = Math.min(stepMs, sourceTimeMs - t) / 1000;
    const target = findCursorSampleAt(events, t + stepMs) ?? currentSample;
    const ax = stiffness * (target.x - x) - damping * vx;
    const ay = stiffness * (target.y - y) - damping * vy;
    vx += ax * dt;
    vy += ay * dt;
    x += vx * dt;
    y += vy * dt;
  }

  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
    vx,
    vy,
    cursorStyle: currentSample.cursorStyle,
    opacity,
    visible: true,
  };
}

/**
 * Projects a normalized source coordinate (0..1) through the active zoom camera
 * into canvas pixel coordinates inside `frameRect`.
 */
export function projectSourcePointToCanvas(
  normX: number,
  normY: number,
  frameRect: FrameRect,
  camera: CameraTransform
): { px: number; py: number } {
  const s = Math.max(1, camera.scale);
  const halfView = 0.5 / s;
  const clampedCamX = Math.max(halfView, Math.min(1 - halfView, camera.targetX));
  const clampedCamY = Math.max(halfView, Math.min(1 - halfView, camera.targetY));

  const drawW = frameRect.width * s;
  const drawH = frameRect.videoHeight * s;
  const drawX = frameRect.x + frameRect.width / 2 - clampedCamX * drawW;
  const drawY = frameRect.videoY + frameRect.videoHeight / 2 - clampedCamY * drawH;

  return {
    px: drawX + normX * drawW,
    py: drawY + normY * drawH,
  };
}

export function drawSyntheticCursor(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  frameRect: FrameRect,
  camera: CameraTransform,
  sourceTimeMs: number,
  telemetry: TelemetryTrack | undefined,
  config: CursorConfig,
  canvasHeight: number,
  sourceCrop?: SourceCropRect
): void {
  if (!telemetry || !config.enabled) return;

  const scaleUnit = canvasHeight / 720;
  const cropL = Math.max(0, Math.min(0.45, sourceCrop?.left ?? 0));
  const cropR = Math.max(0, Math.min(0.45, sourceCrop?.right ?? 0));
  const cropT = Math.max(0, Math.min(0.45, sourceCrop?.top ?? 0));
  const cropB = Math.max(0, Math.min(0.45, sourceCrop?.bottom ?? 0));
  const visW = Math.max(0.1, 1 - cropL - cropR);
  const visH = Math.max(0.1, 1 - cropT - cropB);
  const cal = config.calibration;
  const remapPoint = (nx: number, ny: number) => {
    const cx = cal ? (nx - 0.5) * cal.scaleX + 0.5 + cal.offsetX : nx;
    const cy = cal ? (ny - 0.5) * cal.scaleY + 0.5 + cal.offsetY : ny;
    return {
      rx: (cx - cropL) / visW,
      ry: (cy - cropT) / visH,
    };
  };

  // 1. Click Ripples
  if (config.clickRipples) {
    for (const ev of telemetry.cursorEvents) {
      if (ev.type !== 'click' && ev.type !== 'mousedown') continue;
      const age = sourceTimeMs - ev.t;
      if (age < 0 || age > 550) continue;

      const progress = age / 550;
      const eased = 1 - Math.pow(1 - progress, 3);
      const { rx, ry } = remapPoint(ev.x, ev.y);
      if (rx < -0.05 || rx > 1.05 || ry < -0.05 || ry > 1.05) continue;
      const { px, py } = projectSourcePointToCanvas(rx, ry, frameRect, camera);

      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, (6 + eased * 32) * scaleUnit, 0, Math.PI * 2);
      ctx.strokeStyle = config.rippleColor || '#6366f1';
      ctx.lineWidth = Math.max(1.5, (3 - progress * 2) * scaleUnit);
      ctx.globalAlpha = (1 - progress) * 0.85;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, (3 + eased * 14) * scaleUnit, 0, Math.PI * 2);
      ctx.fillStyle = config.rippleColor || '#6366f1';
      ctx.globalAlpha = (1 - progress) * 0.25;
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Cursor Vector
  const cursor = solveSmoothedCursor(telemetry, sourceTimeMs, config);
  if (!cursor.visible || cursor.opacity <= 0.01) return;

  const { rx, ry } = remapPoint(cursor.x, cursor.y);
  if (rx < -0.05 || rx > 1.05 || ry < -0.05 || ry > 1.05) return;
  const { px, py } = projectSourcePointToCanvas(rx, ry, frameRect, camera);
  const cursorScale = config.scale * scaleUnit;

  // 2a. Velocity-based 3-sample motion-blur ghost trail on rapid pointer moves
  const speed = Math.hypot(cursor.vx, cursor.vy);
  const renderCursorShape = (alpha: number, offsetX: number, offsetY: number, withShadow: boolean) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(px + offsetX, py + offsetY);

    if (config.theme === 'dot') {
      if (withShadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 8 * scaleUnit;
      }
      ctx.beginPath();
      ctx.arc(0, 0, 8 * cursorScale, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
      ctx.lineWidth = 2 * scaleUnit;
      ctx.strokeStyle = 'rgba(9,9,11,0.55)';
      ctx.stroke();
    } else if (config.theme === 'spotlight') {
      ctx.beginPath();
      ctx.arc(0, 0, 22 * cursorScale, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
      ctx.fill();
      ctx.lineWidth = 2 * scaleUnit;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 4 * cursorScale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else {
      ctx.scale(cursorScale, cursorScale);
      if (withShadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.42)';
        ctx.shadowBlur = 5;
        ctx.shadowOffsetY = 2;
      }

      if (cursor.cursorStyle === 'text') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-4, -9);
        ctx.lineTo(4, -9);
        ctx.moveTo(0, -9);
        ctx.lineTo(0, 9);
        ctx.moveTo(-4, 9);
        ctx.lineTo(4, 9);
        ctx.stroke();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 18);
        ctx.lineTo(4.6, 13.8);
        ctx.lineTo(8.2, 21.5);
        ctx.lineTo(10.8, 20.2);
        ctx.lineTo(7.2, 12.6);
        ctx.lineTo(13, 12.2);
        ctx.closePath();
        ctx.fillStyle = cursor.cursorStyle === 'pointer' ? '#e0e7ff' : '#09090b';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  if ((config.motionBlur ?? true) && speed > 0.35) {
    const trailScale = Math.min(1.4, (speed - 0.35) * 0.65);
    const dxPx = (-cursor.vx * frameRect.width * camera.scale * 0.014) * trailScale;
    const dyPx = (-cursor.vy * frameRect.videoHeight * camera.scale * 0.014) * trailScale;
    const samples = [
      { mult: 1.0, alpha: 0.1 },
      { mult: 0.66, alpha: 0.18 },
      { mult: 0.33, alpha: 0.28 },
    ];
    for (const s of samples) {
      renderCursorShape(cursor.opacity * s.alpha, dxPx * s.mult, dyPx * s.mult, false);
    }
  }

  renderCursorShape(cursor.opacity, 0, 0, true);
}

export function drawKeystrokeHud(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  sourceTimeMs: number,
  telemetry: TelemetryTrack | undefined,
  config: KeystrokeHudConfig
): void {
  if (!telemetry || !config.enabled || telemetry.keyEvents.length === 0) return;

  // Show the most recent active keystroke
  let active = null;
  for (const kev of telemetry.keyEvents) {
    if (sourceTimeMs >= kev.t && sourceTimeMs <= kev.t + kev.durationMs) {
      active = kev;
    }
  }
  if (!active || active.keys.length === 0) return;

  const age = sourceTimeMs - active.t;
  const fadeOutStart = active.durationMs - 250;
  let alpha = 1;
  if (age < 120) alpha = age / 120;
  else if (age > fadeOutStart) alpha = Math.max(0, (active.durationMs - age) / 250);

  const scaleUnit = (canvasHeight / 720) * config.scale;
  const fontSize = Math.round(14 * scaleUnit);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, Inter, monospace`;

  const padX = 12 * scaleUnit;
  const gap = 7 * scaleUnit;
  const keyWidths = active.keys.map((k) => Math.max(28 * scaleUnit, ctx.measureText(k).width + padX * 1.4));
  const totalW =
    keyWidths.reduce((a, b) => a + b, 0) +
    gap * (active.keys.length - 1) +
    padX * 1.6;
  const boxH = 38 * scaleUnit;

  let startX = (canvasWidth - totalW) / 2;
  if (config.position === 'bottom-left') startX = 28 * scaleUnit;
  if (config.position === 'bottom-right') startX = canvasWidth - totalW - 28 * scaleUnit;
  const startY = canvasHeight - boxH - 24 * scaleUnit;

  // Pill backdrop
  ctx.fillStyle = 'rgba(24, 24, 27, 0.88)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = Math.max(1, scaleUnit);
  ctx.beginPath();
  ctx.roundRect(startX, startY, totalW, boxH, 12 * scaleUnit);
  ctx.fill();
  ctx.stroke();

  let cursorX = startX + padX * 0.8;
  const capH = 24 * scaleUnit;
  const capY = startY + (boxH - capH) / 2;

  active.keys.forEach((keyLabel, idx) => {
    const kw = keyWidths[idx];
    ctx.fillStyle = 'rgba(39, 39, 42, 0.95)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    ctx.roundRect(cursorX, capY, kw, capH, 6 * scaleUnit);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f4f4f5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(keyLabel, cursorX + kw / 2, capY + capH / 2 + 0.5);
    cursorX += kw + gap;
  });

  ctx.restore();
}

function sourceToTimelineMs(clips: Clip[], sourceTimeMs: number): number | null {
  let cursor = 0;
  for (const clip of clips) {
    const dur = getClipDurationMs(clip);
    if (!clip.isFreeze && sourceTimeMs >= clip.sourceStartMs && sourceTimeMs <= clip.sourceEndMs) {
      return cursor + (sourceTimeMs - clip.sourceStartMs) / clip.speed;
    }
    cursor += dur;
  }
  return null;
}

/**
 * Clusters mouse clicks within 2.2s windows into smooth panning ZoomSegments,
 * enforcing a minimum 1.4s hold and tasteful 1.65x-1.9x auto-zoom scale.
 */
export function generateAutoZoomsFromClicks(
  telemetry: TelemetryTrack,
  clips: Clip[]
): ZoomSegment[] {
  const clicks = telemetry.cursorEvents.filter((e) => e.type === 'click' || e.type === 'mousedown');
  if (clicks.length === 0) return [];

  const result: ZoomSegment[] = [];
  for (const click of clicks) {
    const timelineMs = sourceToTimelineMs(clips, click.t);
    if (timelineMs === null) continue;

    const prev = result[result.length - 1];
    if (prev && timelineMs - prev.endTimeMs < 2200) {
      // Smoothly pan & extend active zoom window rather than bouncing out/in
      prev.endTimeMs = Math.max(prev.endTimeMs, Math.round(timelineMs + 1400));
      prev.targetX = Math.max(0.14, Math.min(0.86, prev.targetX * 0.4 + click.x * 0.6));
      prev.targetY = Math.max(0.14, Math.min(0.86, prev.targetY * 0.4 + click.y * 0.6));
    } else {
      const start = Math.max(0, Math.round(timelineMs - 240));
      result.push({
        id: `zoom_${Math.random().toString(36).slice(2, 9)}`,
        startTimeMs: start,
        endTimeMs: start + 1850, // >= 1.4s zoom hold after 240ms ramp
        scale: 1.75,
        targetX: Math.max(0.14, Math.min(0.86, click.x)),
        targetY: Math.max(0.14, Math.min(0.86, click.y)),
        preset: 'snappy',
      });
    }
  }
  return result;
}

/**
 * Generates realistic synthetic 60Hz demo telemetry for imported videos.
 */
export function generateDemoTelemetrySimulator(durationMs: number): TelemetryTrack {
  const cursorEvents: CursorEvent[] = [];
  const waypoints = [
    { t: 0, x: 0.5, y: 0.5, click: false, style: 'default' as const },
    { t: durationMs * 0.16, x: 0.28, y: 0.34, click: true, style: 'pointer' as const },
    { t: durationMs * 0.35, x: 0.68, y: 0.42, click: true, style: 'pointer' as const },
    { t: durationMs * 0.55, x: 0.52, y: 0.66, click: true, style: 'text' as const },
    { t: durationMs * 0.78, x: 0.76, y: 0.25, click: true, style: 'pointer' as const },
    { t: durationMs * 0.94, x: 0.5, y: 0.5, click: false, style: 'default' as const },
  ];

  const stepMs = 16;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const span = Math.max(200, b.t - a.t);
    for (let t = a.t; t < b.t; t += stepMs) {
      const p = (t - a.t) / span;
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      cursorEvents.push({
        t: Math.round(t),
        x: a.x + (b.x - a.x) * ease,
        y: a.y + (b.y - a.y) * ease,
        type: 'move',
        cursorStyle: p > 0.82 ? b.style : 'default',
      });
    }
    if (b.click) {
      cursorEvents.push({
        t: Math.round(b.t),
        x: b.x,
        y: b.y,
        type: 'click',
        cursorStyle: b.style,
      });
    }
  }

  return {
    source: 'simulator',
    cursorEvents,
    keyEvents: [
      { t: Math.round(durationMs * 0.25), keys: ['⌘', 'K'], durationMs: 1400 },
      { t: Math.round(durationMs * 0.62), keys: ['Ctrl', 'S'], durationMs: 1400 },
    ],
  };
}

let clickAudioCtx: AudioContext | null = null;
export function playTactileClickSound(): void {
  try {
    if (!clickAudioCtx) clickAudioCtx = new AudioContext();
    if (clickAudioCtx.state === 'suspended') void clickAudioCtx.resume();
    const now = clickAudioCtx.currentTime;
    const osc = clickAudioCtx.createOscillator();
    const gain = clickAudioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1100, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.025);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain).connect(clickAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.032);
  } catch {
    // Ignore audio context restriction errors
  }
}
