import type {
  ChapterMarker,
  LowerThirdConfig,
  RetentionBarConfig,
} from '../../types/project';
import { solveSpringScalar } from './springMath';

export function drawRetentionProgressBar(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  timelineMs: number,
  totalDurationMs: number,
  config: RetentionBarConfig | undefined,
  chapters: ChapterMarker[] | undefined
): void {
  if (!config || !config.enabled || totalDurationMs <= 0) return;

  const s = canvasHeight / 720;
  const barH = Math.max(2, config.heightPx * s);
  const y = config.position === 'top' ? 0 : canvasHeight - barH;
  const progress = Math.max(0, Math.min(1, timelineMs / totalDurationMs));

  ctx.save();
  // Track background
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(0, y, canvasWidth, barH);

  // Active progress gradient
  const grad = ctx.createLinearGradient(0, 0, canvasWidth, 0);
  grad.addColorStop(0, config.color || '#6366f1');
  grad.addColorStop(1, config.gradientColor || '#a855f7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y, canvasWidth * progress, barH);

  // Optional chapter segment dividers
  if (config.segmentedByChapters && chapters && chapters.length > 0) {
    ctx.fillStyle = 'rgba(9, 9, 11, 0.85)';
    const gapW = Math.max(2, 3 * s);
    for (const ch of chapters) {
      if (ch.timeMs <= 100 || ch.timeMs >= totalDurationMs - 100) continue;
      const cx = (ch.timeMs / totalDurationMs) * canvasWidth;
      ctx.fillRect(cx - gapW / 2, y, gapW, barH);
    }
  }
  ctx.restore();
}

export function drawActiveChapterBadge(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  _canvasWidth: number,
  canvasHeight: number,
  timelineMs: number,
  chapters: ChapterMarker[] | undefined
): void {
  if (!chapters || chapters.length === 0) return;

  const sorted = [...chapters].sort((a, b) => a.timeMs - b.timeMs);
  let activeIdx = -1;
  for (let i = 0; i < sorted.length; i++) {
    if (timelineMs >= sorted[i].timeMs && timelineMs <= sorted[i].timeMs + 2600) {
      activeIdx = i;
    }
  }
  if (activeIdx === -1) return;

  const ch = sorted[activeIdx];
  const age = timelineMs - ch.timeMs;
  let alpha = 1;
  if (age < 220) alpha = age / 220;
  else if (age > 2150) alpha = Math.max(0, (2600 - age) / 450);

  const s = canvasHeight / 720;
  const label = `${(activeIdx + 1).toString().padStart(2, '0')} · ${ch.title}`;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${Math.round(14 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  const textW = ctx.measureText(label).width;
  const padX = 14 * s;
  const pillW = textW + padX * 2;
  const pillH = 34 * s;
  const x = 24 * s;
  const y = 24 * s;

  ctx.fillStyle = 'rgba(24, 24, 27, 0.88)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = Math.max(1, s);
  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f4f4f5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX, y + pillH / 2);
  ctx.restore();
}

export function drawLowerThird(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  timelineMs: number,
  config: LowerThirdConfig | undefined
): void {
  if (!config || !config.enabled || !config.name.trim()) return;
  const endMs = config.startTimeMs + config.durationMs;
  if (timelineMs < config.startTimeMs || timelineMs > endMs + 450) return;

  const anim = solveSpringScalar(
    (t) => (t >= config.startTimeMs && t <= endMs ? 1 : 0),
    timelineMs,
    'snappy'
  );
  if (anim <= 0.03) return;

  const s = canvasHeight / 720;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, anim));

  ctx.font = `700 ${Math.round(17 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  const nameW = ctx.measureText(config.name).width;
  ctx.font = `500 ${Math.round(13 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  const roleW = config.role ? ctx.measureText(config.role).width : 0;

  const boxW = Math.max(180 * s, Math.max(nameW, roleW) + 48 * s);
  const boxH = (config.role ? 58 : 40) * s;
  const margin = 28 * s;

  let x = margin;
  let y = canvasHeight - boxH - margin;
  if (config.position === 'bottom-right') x = canvasWidth - boxW - margin;
  if (config.position === 'top-left') y = margin;

  const slideOffset = (1 - anim) * 28 * s;
  ctx.translate(config.position === 'bottom-right' ? slideOffset : -slideOffset, 0);

  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 16 * s;
  ctx.fillStyle = 'rgba(24, 24, 27, 0.92)';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1, s);
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 12 * s);
  ctx.fill();
  ctx.stroke();

  // Accent bar
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = config.accentColor || '#6366f1';
  ctx.beginPath();
  ctx.roundRect(x + 10 * s, y + 10 * s, 4 * s, boxH - 20 * s, 2 * s);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(17 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(config.name, x + 24 * s, y + (config.role ? 20 * s : boxH / 2));

  if (config.role) {
    ctx.fillStyle = '#a1a1aa';
    ctx.font = `500 ${Math.round(13 * s)}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText(config.role, x + 24 * s, y + 40 * s);
  }

  ctx.restore();
}

export function formatYouTubeChapters(chapters: ChapterMarker[]): string {
  const sorted = [...chapters].sort((a, b) => a.timeMs - b.timeMs);
  return sorted
    .map((ch) => {
      const sec = Math.max(0, Math.floor(ch.timeMs / 1000));
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} ${ch.title}`;
    })
    .join('\n');
}
