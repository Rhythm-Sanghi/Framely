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

export function drawCaptions(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  sourceTimeMs: number,
  transcript: TranscriptWord[] | undefined,
  config: CaptionConfig | undefined
): void {
  if (!config || !config.enabled || !transcript || transcript.length === 0) return;

  const groups = buildCaptionGroups(transcript, Math.max(1, config.maxWordsPerLine));
  const activeGroup = groups.find(
    (g) => sourceTimeMs >= g.startMs - 80 && sourceTimeMs <= g.endMs + 160
  );
  if (!activeGroup) return;

  const scaleUnit = canvasHeight / 720;
  const fontSize = Math.round(config.fontSize * scaleUnit);
  const centerY = (canvasHeight * config.verticalPosition) / 100;

  ctx.save();
  const isBoldPreset =
    config.preset === 'creator-pop' ||
    config.preset === 'highlighter' ||
    config.preset === 'karaoke-glow';
  const fontStack = CAPTION_FONT_STACKS[config.fontFamily ?? 'sans'] ?? CAPTION_FONT_STACKS.sans;
  ctx.font = `${isBoldPreset ? '800' : '600'} ${fontSize}px ${fontStack}`;
  ctx.textBaseline = 'middle';

  const isVertical = canvasHeight > canvasWidth;
  const maxContentW = canvasWidth * (isVertical ? 0.8 : 0.84); // 10% inset on 9:16, 8% inset on 16:9
  const spaceW = ctx.measureText(' ').width * (config.preset === 'creator-pop' ? 1.25 : 1.15);

  interface WordMetric {
    word: TranscriptWord;
    width: number;
    extraPad: number;
    isActive: boolean;
  }

  const wordMetrics: WordMetric[] = activeGroup.words.map((w) => {
    const width = ctx.measureText(w.word).width;
    const isActive = sourceTimeMs >= w.startMs && sourceTimeMs <= w.endMs + 80;
    const extraPad = config.preset === 'creator-pop' && isActive ? Math.ceil(width * 0.065) : 0;
    return {
      word: w,
      width,
      extraPad,
      isActive,
    };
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

  const lineMetrics = lines.map((items) => ({ items, width: measureLine(items) }));
  const maxLineW = Math.max(...lineMetrics.map((l) => l.width));
  const lineGap = fontSize * 1.24;
  const blockH = fontSize + (lines.length - 1) * lineGap;
  const padX = 18 * scaleUnit;
  const padY = 10 * scaleUnit;

  // Background pill for Apple Minimal or Subtitle Classic
  if (config.preset === 'apple-minimal' || config.preset === 'subtitle-classic') {
    const pillW = Math.min(maxContentW + padX * 2, maxLineW + padX * 2);
    const pillH = blockH + padY * 2;
    const pillX = (canvasWidth - pillW) / 2;
    const pillY = centerY - pillH / 2;

    ctx.fillStyle =
      config.preset === 'apple-minimal'
        ? 'rgba(24, 24, 27, 0.78)'
        : 'rgba(9, 9, 11, 0.86)';
    ctx.beginPath();
    ctx.roundRect(
      pillX,
      pillY,
      pillW,
      pillH,
      config.preset === 'apple-minimal' && lines.length === 1 ? 999 : 12 * scaleUnit
    );
    ctx.fill();
    if (config.preset === 'apple-minimal') {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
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
        ctx.fillStyle = config.highlightColor || '#6366f1';
        ctx.beginPath();
        ctx.roundRect(
          wordX - hPadX,
          lineY - fontSize / 2 - hPadY,
          item.width + hPadX * 2,
          fontSize + hPadY * 2,
          8 * scaleUnit
        );
        ctx.fill();
      }

      if (config.preset === 'creator-pop' && item.isActive) {
        ctx.translate(wordCenterX, lineY);
        ctx.scale(1.13, 1.13);
        ctx.translate(-wordCenterX, -lineY);
      }

      if (config.preset === 'karaoke-glow' && item.isActive) {
        ctx.shadowColor = config.highlightColor || '#6366f1';
        ctx.shadowBlur = 18 * scaleUnit;
      } else {
        // Multi-pass contrast shadow + stroke so captions stay crisp over pure white & dark UIs
        ctx.shadowColor = 'rgba(0,0,0,0.88)';
        ctx.shadowBlur = 10 * scaleUnit;
        ctx.shadowOffsetY = 2 * scaleUnit;
        if (config.preset === 'creator-pop' || config.preset === 'highlighter' || config.preset === 'karaoke-glow') {
          ctx.lineWidth = 4.2 * scaleUnit;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(0,0,0,0.9)';
          ctx.strokeText(item.word.word, wordX, lineY);
        }
      }

      if (item.isActive && config.preset !== 'highlighter') {
        ctx.fillStyle = config.highlightColor || '#6366f1';
      } else if (config.preset === 'apple-minimal' && !item.isActive) {
        ctx.fillStyle = 'rgba(255,255,255,0.74)';
      } else {
        ctx.fillStyle = config.textColor || '#ffffff';
      }

      ctx.textAlign = 'left';
      ctx.fillText(item.word.word, wordX, lineY);
      ctx.restore();

      cursorX += item.width + item.extraPad * 2 + spaceW;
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
