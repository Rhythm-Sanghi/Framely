import type { CaptionConfig, CaptionFontFamily, Clip, TranscriptWord } from '../../types/project';
import { getClipDurationMs } from './timelineMath';

const CAPTION_FONT_STACKS: Record<CaptionFontFamily, string> = {
  sans: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  geometric: '"Plus Jakarta Sans", "Outfit", Avenir, "Century Gothic", sans-serif',
  mono: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, monospace',
  serif: 'Georgia, "Playfair Display", "Times New Roman", serif',
};

interface CaptionGroup {
  words: TranscriptWord[];
  startMs: number;
  endMs: number;
}

function buildCaptionGroups(
  transcript: TranscriptWord[],
  maxWordsPerLine: number
): CaptionGroup[] {
  const activeWords = transcript.filter((w) => !w.deleted);
  if (activeWords.length === 0) return [];

  const groups: CaptionGroup[] = [];
  let current: TranscriptWord[] = [];

  for (const word of activeWords) {
    if (word.timing === 'phrase') {
      if (current.length) {
        groups.push({ words: current, startMs: current[0].startMs, endMs: current[current.length - 1].endMs });
        current = [];
      }
      groups.push({ words: [word], startMs: word.startMs, endMs: word.endMs });
      continue;
    }
    const prev = current[current.length - 1];
    const gap = prev ? word.startMs - prev.endMs : 0;
    if (
      current.length >= maxWordsPerLine ||
      (current.length > 0 && gap > 900)
    ) {
      groups.push({
        words: current,
        startMs: current[0].startMs,
        endMs: current[current.length - 1].endMs,
      });
      current = [];
    }
    current.push(word);
  }

  if (current.length > 0) {
    groups.push({
      words: current,
      startMs: current[0].startMs,
      endMs: current[current.length - 1].endMs,
    });
  }

  return groups;
}

export function clampCaptionCenterY({
  centerY,
  pillH,
  canvasWidth,
  canvasHeight,
  scaleUnit,
  config,
}: {
  centerY: number;
  pillH: number;
  canvasWidth: number;
  canvasHeight: number;
  scaleUnit: number;
  config: Pick<CaptionConfig, 'verticalPosition' | 'safeAreaAware'>;
}): number {
  let clamped = Math.max(
    pillH / 2 + 12 * scaleUnit,
    Math.min(canvasHeight - pillH / 2 - 12 * scaleUnit, centerY)
  );
  const isVertical = canvasHeight > canvasWidth;
  const useSafePortraitClamp =
    isVertical &&
    (config.safeAreaAware === true ||
      (config.safeAreaAware === undefined && config.verticalPosition === 85));
  if (useSafePortraitClamp) {
    const isTallPortrait = canvasHeight / Math.max(1, canvasWidth) >= 1.45;
    const topSafe = (isTallPortrait ? canvasHeight * 0.13 : canvasHeight * 0.08) + 8 * scaleUnit;
    const botSafe = (isTallPortrait ? canvasHeight * 0.20 : canvasHeight * 0.10) + 8 * scaleUnit;
    const minY = topSafe + pillH / 2;
    const maxY = canvasHeight - botSafe - pillH / 2;
    if (maxY >= minY) {
      clamped = Math.max(minY, Math.min(maxY, clamped));
    }
  }
  return clamped;
}

export function drawCaptions(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  sourceTimeMs: number,
  transcript: TranscriptWord[] | undefined,
  config: CaptionConfig | undefined,
  avoidBox?: { x: number; y: number; width: number; height: number } | null
): void {
  if (!config || !config.enabled || !transcript || transcript.length === 0) return;

  const groups = buildCaptionGroups(transcript, Math.max(1, config.maxWordsPerLine));
  const activeGroup = groups.find(
    (g) => g.words[0].timing === 'phrase'
      ? sourceTimeMs >= g.startMs && sourceTimeMs < g.endMs
      : sourceTimeMs >= g.startMs - 80 && sourceTimeMs <= g.endMs + 160
  );
  if (!activeGroup) return;

  const scaleUnit = canvasHeight / 720;
  const fontSize = Math.round(config.fontSize * scaleUnit);
  let centerY = (canvasHeight * config.verticalPosition) / 100;

  ctx.save();
  const isBoldPreset =
    config.preset === 'creator-pop' ||
    config.preset === 'highlighter' ||
    config.preset === 'karaoke-glow';
  const fontStack = CAPTION_FONT_STACKS[config.fontFamily ?? 'sans'] ?? CAPTION_FONT_STACKS.sans;
  ctx.font = `${isBoldPreset ? '700' : '600'} ${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'middle';

  const isVertical = canvasHeight > canvasWidth;
  const maxContentW = canvasWidth * (isVertical ? 0.8 : 0.84); // 10% inset on 9:16, 8% inset on 16:9
  const spaceW = ctx.measureText(' ').width * (config.preset === 'creator-pop' ? 1.2 : 1.12);

  interface WordMetric {
    text: string;
    width: number;
    extraPad: number;
    isActive: boolean;
  }

  const wordMetrics: WordMetric[] = activeGroup.words.flatMap((cue) => {
    const words = cue.timing === 'phrase' ? cue.word.trim().split(/\s+/) : [cue.word];
    const isActive = cue.timing !== 'phrase' && sourceTimeMs >= cue.startMs && sourceTimeMs <= cue.endMs + 80;
    return words.map((text) => {
      const width = ctx.measureText(text).width;
      return {
        text,
        width,
        extraPad: config.preset === 'creator-pop' && isActive ? Math.ceil(width * 0.05) : 0,
        isActive,
      };
    });
  });

  const measureLine = (items: WordMetric[]) =>
    items.reduce((acc, m) => acc + m.width + m.extraPad * 2, 0) +
    spaceW * Math.max(0, items.length - 1);

  const totalTextW = measureLine(wordMetrics);

  // Split into balanced 1-2 lines if exceeding safe width, avoiding 1-word bottom orphans
  const lines: WordMetric[][] = [];
  if (totalTextW <= maxContentW || wordMetrics.length <= 2) {
    lines.push(wordMetrics);
  } else {
    let bestSplit = Math.ceil(wordMetrics.length / 2);
    let bestBalance = Infinity;
    const minBottomWords = wordMetrics.length >= 3 ? 2 : 1;
    for (let s = 1; s <= wordMetrics.length - minBottomWords; s++) {
      const top = wordMetrics.slice(0, s);
      const bottom = wordMetrics.slice(s);
      const topW = measureLine(top);
      const botW = measureLine(bottom);
      const penalty = (topW > maxContentW || botW > maxContentW ? 10000 : 0) + Math.abs(topW - botW);
      if (penalty < bestBalance) {
        bestBalance = penalty;
        bestSplit = s;
      }
    }
    lines.push(wordMetrics.slice(0, bestSplit), wordMetrics.slice(bestSplit));
  }

  const widestLine = Math.max(...lines.map(measureLine));
  const fit = Math.min(1, maxContentW / Math.max(widestLine, 1));
  const fittedFontSize = fontSize * fit;
  if (fit < 1) ctx.font = `${isBoldPreset ? '700' : '600'} ${fittedFontSize}px ${fontStack}`;
  const lineMetrics = lines.map((items) => ({
    items: fit === 1 ? items : items.map((item) => ({
      ...item,
      width: item.width * fit,
      extraPad: item.extraPad * fit,
    })),
    width: measureLine(items) * fit,
  }));
  const maxLineW = widestLine * fit;
  const lineGap = fittedFontSize * 1.24;
  const blockH = fittedFontSize + (lines.length - 1) * lineGap;
  const padX = 18 * scaleUnit;
  const padY = 10 * scaleUnit;

  // Safe camera overlap avoidance when camera occupies the same horizontal band
  const pillW = Math.min(maxContentW + padX * 2, maxLineW + padX * 2);
  const pillH = blockH + padY * 2;
  if (avoidBox) {
    const capLeft = (canvasWidth - pillW) / 2;
    const capRight = capLeft + pillW;
    const capTop = centerY - pillH / 2;
    const capBot = centerY + pillH / 2;
    const overlapX = capLeft < avoidBox.x + avoidBox.width + 8 * scaleUnit && capRight > avoidBox.x - 8 * scaleUnit;
    const overlapY = capTop < avoidBox.y + avoidBox.height + 8 * scaleUnit && capBot > avoidBox.y - 8 * scaleUnit;
    if (overlapX && overlapY) {
      const aboveY = avoidBox.y - pillH / 2 - 14 * scaleUnit;
      if (aboveY >= canvasHeight * 0.14) {
        centerY = aboveY;
      }
    }
  }
  centerY = clampCaptionCenterY({
    centerY,
    pillH,
    canvasWidth,
    canvasHeight,
    scaleUnit,
    config,
  });

  // Background pill for Apple Minimal, Subtitle Classic, and Editorial Clean (contrast protection)
  if (
    config.preset === 'apple-minimal' ||
    config.preset === 'subtitle-classic' ||
    config.preset === 'editorial-clean'
  ) {
    const pillX = (canvasWidth - pillW) / 2;
    const pillY = centerY - pillH / 2;

    ctx.fillStyle =
      config.preset === 'apple-minimal'
        ? 'rgba(20, 21, 26, 0.78)'
        : config.preset === 'editorial-clean'
        ? 'rgba(12, 12, 14, 0.66)'
        : 'rgba(9, 9, 11, 0.86)';
    ctx.beginPath();
    ctx.roundRect(
      pillX,
      pillY,
      pillW,
      pillH,
      (config.preset === 'apple-minimal' || config.preset === 'editorial-clean') && lines.length === 1
        ? 999
        : 12 * scaleUnit
    );
    ctx.fill();
    if (config.preset === 'apple-minimal' || config.preset === 'editorial-clean') {
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = Math.max(1, scaleUnit);
      ctx.stroke();
    }
  }

  const firstLineY = centerY - ((lines.length - 1) * lineGap) / 2;

  lineMetrics.forEach((line, lineIdx) => {
    const lineY = firstLineY + lineIdx * lineGap;
    let cursorX = (canvasWidth - line.width) / 2;

    for (const item of line.items) {
      const wordX = cursorX + item.extraPad;
      const wordCenterX = wordX + item.width / 2;
      ctx.save();

      if (config.preset === 'highlighter' && item.isActive) {
        const hPadX = 8 * scaleUnit;
        const hPadY = 4 * scaleUnit;
        ctx.fillStyle = config.highlightColor || '#596FC9';
        ctx.beginPath();
        ctx.roundRect(
          wordX - hPadX,
          lineY - fittedFontSize / 2 - hPadY,
          item.width + hPadX * 2,
          fittedFontSize + hPadY * 2,
          8 * scaleUnit
        );
        ctx.fill();
      }

      if (config.preset === 'creator-pop' && item.isActive) {
        ctx.translate(wordCenterX, lineY);
        ctx.scale(1.08, 1.08);
        ctx.translate(-wordCenterX, -lineY);
      }

      if (config.preset === 'karaoke-glow' && item.isActive) {
        ctx.shadowColor = config.highlightColor || '#596FC9';
        ctx.shadowBlur = 12 * scaleUnit;
      } else if (
        config.preset === 'creator-pop' ||
        config.preset === 'highlighter' ||
        config.preset === 'karaoke-glow'
      ) {
        // Restrained crisp drop shadow + subtle backing scrim (no thick cartoon outline)
        ctx.shadowColor = 'rgba(0,0,0,0.62)';
        ctx.shadowBlur = 8 * scaleUnit;
        ctx.shadowOffsetY = 2 * scaleUnit;
        ctx.lineWidth = 2.0 * scaleUnit;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0,0,0,0.48)';
        ctx.strokeText(item.text, wordX, lineY);
      } else {
        ctx.shadowColor = 'rgba(0,0,0,0.38)';
        ctx.shadowBlur = 4 * scaleUnit;
        ctx.shadowOffsetY = 1 * scaleUnit;
      }

      if (item.isActive && config.preset !== 'highlighter' && config.preset !== 'editorial-clean') {
        ctx.fillStyle = config.highlightColor || '#8FA2F2';
      } else if (
        (config.preset === 'apple-minimal' || config.preset === 'editorial-clean') &&
        !item.isActive
      ) {
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
      } else {
        ctx.fillStyle = config.textColor || '#ffffff';
      }

      ctx.textAlign = 'left';
      ctx.fillText(item.text, wordX, lineY);
      ctx.restore();

      cursorX += item.width + item.extraPad * 2 + spaceW * fit;
    }
  });

  ctx.restore();
}

function formatSrtTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const rem = safe % 1000;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s
    .toString()
    .padStart(2, '0')},${rem.toString().padStart(3, '0')}`;
}

function formatVttTime(ms: number): string {
  return formatSrtTime(ms).replace(',', '.');
}

function mapSourceWordToTimeline(clips: Clip[], sourceMs: number): number | null {
  let cursor = 0;
  for (const clip of clips) {
    const dur = getClipDurationMs(clip);
    if (!clip.isFreeze && sourceMs >= clip.sourceStartMs && sourceMs <= clip.sourceEndMs) {
      return cursor + (sourceMs - clip.sourceStartMs) / clip.speed;
    }
    cursor += dur;
  }
  return null;
}

export function exportTranscriptToSrt(words: TranscriptWord[], clips: Clip[]): string {
  const groups = buildCaptionGroups(words, 6);
  const lines: string[] = [];
  let idx = 1;
  for (const g of groups) {
    const t0 = mapSourceWordToTimeline(clips, g.startMs) ?? g.startMs;
    const t1 = mapSourceWordToTimeline(clips, g.endMs) ?? g.endMs;
    lines.push(`${idx++}`);
    lines.push(`${formatSrtTime(t0)} --> ${formatSrtTime(Math.max(t0 + 250, t1))}`);
    lines.push(g.words.map((w) => w.word).join(' '));
    lines.push('');
  }
  return lines.join('\n');
}

export function exportTranscriptToVtt(words: TranscriptWord[], clips: Clip[]): string {
  const groups = buildCaptionGroups(words, 6);
  const lines: string[] = ['WEBVTT', ''];
  for (const g of groups) {
    const t0 = mapSourceWordToTimeline(clips, g.startMs) ?? g.startMs;
    const t1 = mapSourceWordToTimeline(clips, g.endMs) ?? g.endMs;
    lines.push(`${formatVttTime(t0)} --> ${formatVttTime(Math.max(t0 + 250, t1))}`);
    lines.push(g.words.map((w) => w.word).join(' '));
    lines.push('');
  }
  return lines.join('\n');
}

function parseTimestampToMs(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return Math.round((m * 60 + s) * 1000);
  }
  return 0;
}

const FILLER_WORDS = new Set(['um', 'uh', 'ah', 'er', 'hmm', 'like']);

/**
 * Parses `.srt` or WebVTT (`.vtt`) subtitle text into word-level `TranscriptWord[]` entries.
 */
export function parseSrtOrVtt(content: string): TranscriptWord[] {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const words: TranscriptWord[] = [];
  let idx = 0;

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const arrowLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowLineIdx === -1) continue;

    const arrowLine = lines[arrowLineIdx];
    const [rawStart, rawEndRest] = arrowLine.split('-->');
    if (!rawStart || !rawEndRest) continue;
    const rawEnd = rawEndRest.trim().split(/\s+/)[0];
    const startMs = parseTimestampToMs(rawStart);
    const endMs = Math.max(startMs + 250, parseTimestampToMs(rawEnd));

    const cueText = lines
      .slice(arrowLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, ' ')
      .trim();
    const tokens = cueText.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;

    const stepMs = (endMs - startMs) / tokens.length;
    for (let i = 0; i < tokens.length; i++) {
      const cleanToken = tokens[i].replace(/^[.,!?;:"']+|[.,!?;:"']+$/g, '').toLowerCase();
      words.push({
        id: `word_imp_${idx++}_${Math.random().toString(36).slice(2, 6)}`,
        word: tokens[i],
        startMs: Math.round(startMs + i * stepMs),
        endMs: Math.round(startMs + (i + 1) * stepMs),
        isFiller: FILLER_WORDS.has(cleanToken),
      });
    }
  }

  return words;
}
