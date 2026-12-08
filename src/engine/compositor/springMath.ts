import type { CustomSpringPhysics, SpringPreset, ZoomSegment } from '../../types/project';

export interface CameraTransform {
  scale: number;
  targetX: number; // normalized 0..1
  targetY: number; // normalized 0..1
  velocity: number; // combined speed metric for motion blur
  activeSegment: ZoomSegment | null;
}

const SPRING_PARAMS: Record<
  Exclude<SpringPreset, 'custom'>,
  { stiffness: number; damping: number; mass: number }
> = {
  snappy: { stiffness: 260, damping: 32, mass: 1 },
  smooth: { stiffness: 135, damping: 23, mass: 1 },
  bouncy: { stiffness: 210, damping: 18, mass: 1 },
};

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
