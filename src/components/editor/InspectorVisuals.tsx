import { useMemo } from 'react';
import { solveSpringScalar } from '../../engine/compositor/springMath';
import type { CustomSpringPhysics, SpringPreset } from '../../types/project';

/**
 * Miniature compositional thumbnail representing a LookRecipe's real aspect ratio,
 * padding, window chrome, camera PiP, caption placement, and retention bar.
 */
export function LookRecipePreview({
  recipeId,
  swatchCss,
}: {
  recipeId: string;
  swatchCss: string;
}) {
  const isVertical = recipeId === 'reels-shorts';
  const hasTrafficLights =
    recipeId === 'product-hunt-launch' ||
    recipeId === 'x-linkedin-viral' ||
    recipeId === 'youtube-tutorial';
  const isRaw = recipeId === 'raw-clean';
  const hasTopBar = recipeId === 'x-linkedin-viral';
  const hasBottomBar = recipeId === 'youtube-tutorial' || recipeId === 'reels-shorts';
  const hasPiP = recipeId === 'youtube-tutorial';
  const hasCaption =
    recipeId !== 'minimal-docs' && recipeId !== 'raw-clean';

  return (
    <div
      aria-hidden="true"
      style={{ background: swatchCss }}
      className="relative w-full h-12 rounded-[var(--radius-xs)] overflow-hidden border border-white/10 flex items-center justify-center p-1.5"
    >
      {hasTopBar && (
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[#596FC9] to-[#EC4899]" />
      )}

      <div
        className={`relative bg-[#13141A] border border-white/15 shadow-md overflow-hidden flex flex-col ${
          isVertical
            ? 'h-full w-6 rounded-[3px]'
            : isRaw
            ? 'w-full h-full rounded-[2px]'
            : recipeId === 'x-linkedin-viral'
            ? 'w-[88%] h-[86%] rounded-[3px]'
            : 'w-[78%] h-[78%] rounded-[4px]'
        }`}
      >
        {hasTrafficLights && (
          <div className="h-[5px] px-1 flex items-center gap-[2px] border-b border-white/10 bg-[#1B1D24]">
            <span className="w-[2.5px] h-[2.5px] rounded-full bg-white/40" />
            <span className="w-[2.5px] h-[2.5px] rounded-full bg-white/25" />
            <span className="w-[2.5px] h-[2.5px] rounded-full bg-white/25" />
          </div>
        )}

        <div className="relative flex-1 bg-gradient-to-b from-[#1E202B] to-[#111217]">
          {/* Subtle UI skeleton bars inside screen */}
          <div className="absolute left-1.5 top-1.5 right-1.5 h-[3px] rounded-full bg-white/10" />
          <div className="absolute left-1.5 top-3 w-1/2 h-[3px] rounded-full bg-[#596FC9]/35" />

          {hasPiP && (
            <div className="absolute right-1 bottom-1 w-3 h-2 rounded-[2px] bg-[#2D3040] border border-[#596FC9]/60" />
          )}

          {hasCaption && (
            <div
              className={`absolute left-1/2 -translate-x-1/2 rounded-full bg-white/85 ${
                isVertical ? 'bottom-1.5 w-3.5 h-[2.5px]' : 'bottom-1 w-6 h-[2px]'
              }`}
            />
          )}
        </div>
      </div>

      {hasBottomBar && (
        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[#596FC9] to-[#EC4899]" />
      )}
    </div>
  );
}

/**
 * Real spring physics response curve plotted from Framely's deterministic `solveSpringScalar`.
 */
export function SpringCurvePreview({
  preset,
  customPhysics,
}: {
  preset: SpringPreset;
  customPhysics?: CustomSpringPhysics;
}) {
  const { pathD, overshootPct } = useMemo(() => {
    const samples = 44;
    const width = 180;
    const height = 44;
    const padTop = 9;
    const padBot = 5;
    const usableH = height - padTop - padBot;

    let maxVal = 1;
    const pts: { x: number; v: number }[] = [];
    for (let i = 0; i <= samples; i++) {
      const tMs = (i / samples) * 900;
      const v = solveSpringScalar((t) => (t >= 40 ? 1 : 0), tMs, preset, customPhysics);
      if (v > maxVal) maxVal = v;
      pts.push({ x: (i / samples) * width, v });
    }

    const scaleMax = Math.max(1.18, maxVal + 0.04);
    const mapY = (v: number) => height - padBot - (v / scaleMax) * usableH;

    const coords = pts.map((p) => `${p.x.toFixed(1)},${mapY(p.v).toFixed(1)}`);
    return {
      pathD: `M ${coords.join(' L ')}`,
      overshootPct: Math.max(0, Math.round((maxVal - 1) * 100)),
    };
  }, [preset, customPhysics]);

  const targetY = useMemo(() => {
    // Matches scaleMax = 1.18..maxVal approx; keep visual target reference aligned with base
    const samples = 44;
    let maxVal = 1;
    for (let i = 0; i <= samples; i++) {
      const tMs = (i / samples) * 900;
      const v = solveSpringScalar((t) => (t >= 40 ? 1 : 0), tMs, preset, customPhysics);
      if (v > maxVal) maxVal = v;
    }
    const scaleMax = Math.max(1.18, maxVal + 0.04);
    const height = 44;
    const padTop = 9;
    const padBot = 5;
    return height - padBot - (1 / scaleMax) * (height - padTop - padBot);
  }, [preset, customPhysics]);

  return (
    <div className="rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2.5 py-2">
      <div className="flex items-center justify-between mb-1 text-[11px] text-[var(--text-muted)]">
        <span className="capitalize font-medium text-[var(--text-secondary)]">
          {preset} spring response
        </span>
        <span className="font-mono tabular-nums">
          {overshootPct > 0 ? `+${overshootPct}% overshoot` : 'Critically damped'}
        </span>
      </div>
      <svg
        viewBox="0 0 180 44"
        className="w-full h-11 block overflow-visible"
        aria-label={`${preset} spring easing curve preview`}
      >
        <line
          x1="0"
          y1={targetY}
          x2="180"
          y2={targetY}
          stroke="rgba(168, 168, 179, 0.28)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <path
          d={pathD}
          fill="none"
          stroke="#596FC9"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
