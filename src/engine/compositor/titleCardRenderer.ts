import type { TitleCardSegment } from '../../types/project';
import { solveSpringScalar } from './springMath';

export function drawTitleCard(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  timelineMs: number,
  titleCards: TitleCardSegment[] | undefined,
  logoImage?: CanvasImageSource | null
): boolean {
  if (!titleCards || titleCards.length === 0) return false;
  const active = titleCards.find((c) => timelineMs >= c.startTimeMs && timelineMs <= c.endTimeMs);
  if (!active) return false;

  const anim = solveSpringScalar(
    (t) => (t >= active.startTimeMs && t <= active.endTimeMs ? 1 : 0),
    timelineMs,
    'smooth'
  );
  const s = canvasHeight / 720;

  ctx.save();
  ctx.fillStyle = `rgba(9, 9, 11, ${Math.min(0.94, anim * 0.94)})`;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Subtle ambient glow
  const glow = ctx.createRadialGradient(
    canvasWidth / 2,
    canvasHeight / 2,
    0,
    canvasWidth / 2,
    canvasHeight / 2,
    Math.max(canvasWidth, canvasHeight) * 0.48
  );
  glow.addColorStop(0, `${active.accentColor || '#6366f1'}38`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  ctx.translate(canvasWidth / 2, canvasHeight / 2);
  const scale = 0.92 + 0.08 * anim;
  ctx.scale(scale, scale);
  ctx.globalAlpha = Math.max(0, Math.min(1, anim));

  if (logoImage) {
    const logoSize = 56 * s;
    ctx.drawImage(logoImage, -logoSize / 2, -110 * s, logoSize, logoSize);
  }

  // Kind pill
  const kindLabel =
    active.kind === 'intro' ? 'INTRODUCTION' : active.kind === 'outro' ? 'CALL TO ACTION' : 'CHAPTER';
  ctx.font = `700 ${Math.round(12 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  ctx.fillStyle = active.accentColor || '#818cf8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(kindLabel, 0, -48 * s);

  // Headline
  ctx.font = `700 ${Math.round(44 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(active.headline || 'Framely Demo', 0, 0, canvasWidth * 0.82);

  // Subheadline
  if (active.subheadline) {
    ctx.font = `400 ${Math.round(20 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillStyle = '#a1a1aa';
    ctx.fillText(active.subheadline, 0, 48 * s, canvasWidth * 0.78);
  }

  ctx.restore();
  return true;
}
