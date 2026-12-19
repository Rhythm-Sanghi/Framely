import type { CustomSpringPhysics, SpringPreset, ZoomSegment } from '../../types/project';

export interface CameraTransform {
  scale: number;
  targetX: number; // normalized 0..1
  targetY: number; // normalized 0..1
  velocity: number; // combined speed metric for motion blur
  activeSegment: ZoomSegment | null;
}

type SpringOnlyPreset = 'snappy' | 'smooth' | 'bouncy' | 'custom';
type EasingOnlyPreset = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

const SPRING_PARAMS: Record<
  Exclude<SpringOnlyPreset, 'custom'>,
  { stiffness: number; damping: number; mass: number }
> = {
  snappy: { stiffness: 260, damping: 32, mass: 1 },
  smooth: { stiffness: 135, damping: 23, mass: 1 },
  bouncy: { stiffness: 210, damping: 18, mass: 1 },
};

export function isEasingPreset(preset: SpringPreset): preset is EasingOnlyPreset {
  return (
    preset === 'linear' ||
    preset === 'ease-in' ||
    preset === 'ease-out' ||
    preset === 'ease-in-out'
  );
}

export function applyEasingCurve(t: number, curve: EasingOnlyPreset): number {
  const x = Math.max(0, Math.min(1, t));
  switch (curve) {
    case 'linear':
      return x;
    case 'ease-in':
      return x * x * x;
    case 'ease-out':
      return 1 - Math.pow(1 - x, 3);
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
}

function getSpringConstants(
  preset: SpringPreset,
  custom?: CustomSpringPhysics
): { stiffness: number; damping: number; mass: number } {
  if (preset === 'custom' && custom) {
    return {
      stiffness: Math.max(40, custom.tension),
      damping: Math.max(5, custom.friction),
      mass: Math.max(0.3, custom.mass),
    };
  }
  if (isEasingPreset(preset)) return SPRING_PARAMS.smooth;
  return preset === 'custom' ? SPRING_PARAMS.snappy : SPRING_PARAMS[preset];
}

function findTargetAtTime(
  segments: ZoomSegment[],
  tMs: number
): { scale: number; x: number; y: number; preset: SpringPreset; segment: ZoomSegment | null } {
  let active: ZoomSegment | null = null;
  for (const seg of segments) {
    if (tMs >= seg.startTimeMs && tMs <= seg.endTimeMs) {
      active = seg;
    }
  }
  if (active) {
    return {
      scale: active.scale,
      x: active.targetX,
      y: active.targetY,
      preset: active.preset,
      segment: active,
    };
  }
  return { scale: 1, x: 0.5, y: 0.5, preset: 'smooth', segment: null };
}

/**
 * Deterministic damped harmonic oscillator camera solver.
 * Integrates over a fixed 1400ms lookback window at 120Hz so any random-access
 * scrub or offline export frame produces identical, buttery spring motion.
 */
export function solveCameraTransform(
  segments: ZoomSegment[],
  timeMs: number,
  customPhysics?: CustomSpringPhysics
): CameraTransform {
  if (segments.length === 0) {
    return { scale: 1, targetX: 0.5, targetY: 0.5, velocity: 0, activeSegment: null };
  }

  // Deterministic easing curve interpolation for segments using linear/ease-in/ease-out/ease-in-out
  const sorted = [...segments].sort((a, b) => a.startTimeMs - b.startTimeMs);
  const currentTarget = findTargetAtTime(sorted, timeMs);
  const seg = currentTarget.segment;
  const easingPreset = seg?.preset;
  if (seg && easingPreset && isEasingPreset(easingPreset)) {
    const rawDur = seg.transitionDurationMs ?? 450;
    const dur = Math.max(80, Math.min(rawDur, (seg.endTimeMs - seg.startTimeMs) * 0.5));
    const idx = sorted.indexOf(seg);
    const prevAdj = idx > 0 && sorted[idx - 1].endTimeMs >= seg.startTimeMs - 40 ? sorted[idx - 1] : null;
    const fromScale = prevAdj ? prevAdj.scale : 1;
    const fromX = prevAdj ? prevAdj.targetX : 0.5;
    const fromY = prevAdj ? prevAdj.targetY : 0.5;

    let scale = seg.scale;
    let x = seg.targetX;
    let y = seg.targetY;
    let vel = 0;

    if (timeMs < seg.startTimeMs + dur) {
      const p = (timeMs - seg.startTimeMs) / dur;
      const k = applyEasingCurve(p, easingPreset);
      scale = fromScale + (seg.scale - fromScale) * k;
      x = fromX + (seg.targetX - fromX) * k;
      y = fromY + (seg.targetY - fromY) * k;
      vel = (Math.abs(seg.scale - fromScale) + Math.hypot(seg.targetX - fromX, seg.targetY - fromY)) / (dur / 1000);
    } else if (timeMs > seg.endTimeMs - dur && !(idx + 1 < sorted.length && sorted[idx + 1].startTimeMs <= seg.endTimeMs + 40)) {
      const p = (timeMs - (seg.endTimeMs - dur)) / dur;
      const k = applyEasingCurve(p, easingPreset);
      scale = seg.scale + (1 - seg.scale) * k;
      x = seg.targetX + (0.5 - seg.targetX) * k;
      y = seg.targetY + (0.5 - seg.targetY) * k;
      vel = (Math.abs(1 - seg.scale) + Math.hypot(0.5 - seg.targetX, 0.5 - seg.targetY)) / (dur / 1000);
    }

    const clampedScale = Math.max(1, scale);
    const halfView = 0.5 / clampedScale;
    return {
      scale: clampedScale,
      targetX: Math.max(halfView, Math.min(1 - halfView, x)),
      targetY: Math.max(halfView, Math.min(1 - halfView, y)),
      velocity: vel * 0.45,
      activeSegment: seg,
    };
  }

  // Handle smooth easing tail cleanly right after an easing segment ends if within exit window
  if (!currentTarget.segment) {
    const justEnded = [...sorted].reverse().find((s) => s.endTimeMs < timeMs);
    if (justEnded && isEasingPreset(justEnded.preset)) {
      return { scale: 1, targetX: 0.5, targetY: 0.5, velocity: 0, activeSegment: null };
    }
  }

  const windowMs = 1400;
  const startMs = Math.max(0, timeMs - windowMs);
  const dt = 1 / 120;
  const stepMs = dt * 1000;

  const init = findTargetAtTime(segments, startMs);
  let scale = init.scale;
  let x = init.x;
  let y = init.y;
  let vScale = 0;
  let vX = 0;
  let vY = 0;

  let t = startMs;
  let latestTarget = init;

  while (t < timeMs) {
    const nextT = Math.min(timeMs, t + stepMs);
    const localDt = (nextT - t) / 1000;
    latestTarget = findTargetAtTime(segments, nextT);

    const preset: SpringPreset = latestTarget.segment ? latestTarget.preset : 'smooth';
    const { stiffness, damping, mass } = getSpringConstants(preset, customPhysics);

    const aScale = (stiffness * (latestTarget.scale - scale) - damping * vScale) / mass;
    const aX = (stiffness * (latestTarget.x - x) - damping * vX) / mass;
    const aY = (stiffness * (latestTarget.y - y) - damping * vY) / mass;

    vScale += aScale * localDt;
    vX += aX * localDt;
    vY += aY * localDt;

    scale += vScale * localDt;
    x += vX * localDt;
    y += vY * localDt;

    t = nextT;
  }

  const finalTarget = findTargetAtTime(segments, timeMs);
  const clampedScale = Math.max(1, scale);
  const halfView = 0.5 / clampedScale;
  const clampedX = Math.max(halfView, Math.min(1 - halfView, x));
  const clampedY = Math.max(halfView, Math.min(1 - halfView, y));
  const speed = Math.abs(vScale) * 0.6 + Math.hypot(vX, vY) * 1.4;

  return {
    scale: clampedScale,
    targetX: clampedX,
    targetY: clampedY,
    velocity: speed,
    activeSegment: finalTarget.segment,
  };
}

/**
 * Deterministic 1D spring solver over a step function `targetFn(tMs)`.
 * Used by scene layout transitions and annotation entrance animations.
 */
export function solveSpringScalar(
  targetFn: (tMs: number) => number,
  timeMs: number,
  preset: SpringPreset = 'snappy',
  customPhysics?: CustomSpringPhysics
): number {
  const windowMs = 900;
  const startMs = Math.max(0, timeMs - windowMs);
  const stepMs = 1000 / 120;
  const { stiffness, damping, mass } = getSpringConstants(preset, customPhysics);

  let val = targetFn(startMs);
  let vel = 0;
  let t = startMs;

  while (t < timeMs) {
    const nextT = Math.min(timeMs, t + stepMs);
    const localDt = (nextT - t) / 1000;
    const target = targetFn(nextT);
    const acc = (stiffness * (target - val) - damping * vel) / mass;
    vel += acc * localDt;
    val += vel * localDt;
    t = nextT;
  }
  return val;
}
