import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { saveMediaBlob, saveProject } from '../../db/database';
import {
  DEFAULT_AUDIO_CONFIG,
  DEFAULT_CANVAS_STYLE,
  DEFAULT_CAPTION_CONFIG,
  DEFAULT_WEBCAM_CONFIG,
  ensureProjectDefaults,
  type Project,
  type TranscriptWord,
} from '../../types/project';
import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_KEYSTROKE_HUD_CONFIG,
  type CursorEvent,
  type KeyEvent,
} from '../../types/telemetry';
import { pickSupportedMimeType } from '../capture/captureEngine';
import { findSupportedMp4AudioCodec } from '../export/audioCodecSupport';

function drawDemoDashboardFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  tMs: number
) {
  const s = h / 1080;

  // Background
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);

  // Left Sidebar
  const sideW = 280 * s;
  ctx.fillStyle = '#111115';
  ctx.fillRect(0, 0, sideW, h);
  ctx.fillStyle = '#27272a';
  ctx.fillRect(sideW, 0, 1, h);

  // Brand pill in sidebar (B03 Periwinkle accent)
  ctx.fillStyle = '#596FC9';
  ctx.beginPath();
  ctx.roundRect(28 * s, 32 * s, 36 * s, 36 * s, 10 * s);
  ctx.fill();
  ctx.fillStyle = '#f7f7f5';
  ctx.font = `700 ${Math.round(24 * s)}px Inter, -apple-system, sans-serif`;
  ctx.fillText('Acme Cloud', 78 * s, 58 * s);

  const navItems = ['Overview', 'Deployments', 'Edge Logs', 'Analytics', 'Billing'];
  navItems.forEach((label, idx) => {
    const ny = 120 * s + idx * 58 * s;
    const isActive = (tMs < 2400 && idx === 0) || (tMs >= 2400 && idx === 1);
    if (isActive) {
      ctx.fillStyle = 'rgba(89, 111, 201, 0.18)';
      ctx.beginPath();
      ctx.roundRect(18 * s, ny - 26 * s, sideW - 36 * s, 44 * s, 10 * s);
      ctx.fill();
    }
    ctx.fillStyle = isActive ? '#8fa2f2' : '#a8a8b3';
    ctx.font = `500 ${Math.round(20 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText(label, 34 * s, ny + 2 * s);
  });

  // Main Header
  const mainX = sideW + 48 * s;
  const mainW = w - mainX - 48 * s;
  ctx.fillStyle = '#f7f7f5';
  ctx.font = `700 ${Math.round(34 * s)}px Inter, -apple-system, sans-serif`;
  ctx.fillText('Production Telemetry', mainX, 74 * s);

  // Primary CTA Button ("Deploy to Edge")
  const btnW = 220 * s;
  const btnH = 48 * s;
  const btnX = w - 48 * s - btnW;
  const btnY = 40 * s;
  const btnHovered = tMs > 1800 && tMs < 2800;
  ctx.fillStyle = btnHovered ? '#6e84db' : '#596FC9';
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, 12 * s);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${Math.round(19 * s)}px Inter, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('Deploy to Edge', btnX + btnW / 2, btnY + 31 * s);
  ctx.textAlign = 'left';

  // KPI Cards
  const cards = [
    { label: 'Monthly Revenue', val: '$48,920', delta: '+24.8%' },
    { label: 'Active Workspaces', val: '14,209', delta: '+18.2%' },
    { label: 'P95 Edge Latency', val: '19 ms', delta: '-12.4%' },
  ];
  const cardGap = 24 * s;
  const cardW = (mainW - cardGap * 2) / 3;
  cards.forEach((c, idx) => {
    const cx = mainX + idx * (cardW + cardGap);
    const cy = 130 * s;
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cardW, 150 * s, 16 * s);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a1a1aa';
    ctx.font = `500 ${Math.round(18 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText(c.label, cx + 24 * s, cy + 44 * s);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(38 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText(c.val, cx + 24 * s, cy + 102 * s);

    ctx.fillStyle = '#34d399';
    ctx.font = `600 ${Math.round(17 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText(c.delta, cx + cardW - 88 * s, cy + 102 * s);
  });

  // Animated Chart Panel
  const chartY = 315 * s;
  const chartH = 440 * s;
  ctx.fillStyle = '#18181b';
  ctx.strokeStyle = '#27272a';
  ctx.beginPath();
  ctx.roundRect(mainX, chartY, mainW, chartH, 18 * s);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e4e4e7';
  ctx.font = `600 ${Math.round(22 * s)}px Inter, -apple-system, sans-serif`;
  ctx.fillText('Real-Time Throughput (req/s)', mainX + 28 * s, chartY + 46 * s);

  const barCount = 14;
  const barAreaW = mainW - 64 * s;
  const barStep = barAreaW / barCount;
  for (let i = 0; i < barCount; i++) {
    const wave = 0.45 + 0.42 * Math.sin(tMs / 420 + i * 0.65);
    const bh = wave * 280 * s;
    const bx = mainX + 32 * s + i * barStep;
    const by = chartY + chartH - 42 * s - bh;
    const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
    grad.addColorStop(0, '#8FA2F2');
    grad.addColorStop(1, '#596FC9');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(bx, by, barStep * 0.62, bh, 8 * s);
    ctx.fill();
  }

  // Modal Dialog pops open between t = 2.6s and 6.0s
  if (tMs >= 2600 && tMs <= 6000) {
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.fillRect(0, 0, w, h);

    const mw = 580 * s;
    const mh = 300 * s;
    const mx = (w - mw) / 2;
    const my = (h - mh) / 2;

    ctx.fillStyle = '#151519';
    ctx.strokeStyle = '#596FC9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(mx, my, mw, mh, 20 * s);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(28 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText('Confirm Edge Deployment', mx + 36 * s, my + 64 * s);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = `400 ${Math.round(20 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText('Target: Global Cloudflare Network (310+ PoPs)', mx + 36 * s, my + 118 * s);
    ctx.fillText('Zero downtime rolling swap · v2.4.0', mx + 36 * s, my + 154 * s);

    const cBtnW = 200 * s;
    const cBtnH = 50 * s;
    const cBtnX = mx + mw - cBtnW - 36 * s;
    const cBtnY = my + mh - cBtnH - 32 * s;
    ctx.fillStyle = tMs > 4600 ? '#10b981' : '#596FC9';
    ctx.beginPath();
    ctx.roundRect(cBtnX, cBtnY, cBtnW, cBtnH, 12 * s);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(20 * s)}px Inter, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(
      tMs > 4600 ? 'Deployed ✓' : 'Ship Now',
      cBtnX + cBtnW / 2,
      cBtnY + 32 * s
    );
    ctx.textAlign = 'left';
  }

  // Success Toast Banner from t = 6.0s to 8.0s
  if (tMs >= 6000) {
    const tw = 420 * s;
    const th = 58 * s;
    const tx = w - tw - 40 * s;
    const ty = h - th - 40 * s;
    ctx.fillStyle = '#064e3b';
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tw, th, 14 * s);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ecfdf5';
    ctx.font = `600 ${Math.round(20 * s)}px Inter, -apple-system, sans-serif`;
    ctx.fillText('Live on Edge in 1.2 seconds!', tx + 24 * s, ty + 36 * s);
  }
}

async function synthesizeDemoAudio48k(durationSec: number): Promise<AudioBuffer> {
  const rate = 48000;
  const len = Math.ceil(durationSec * rate);
  const ctx = new OfflineAudioContext(2, len, rate);

  // Subtle warm chord pad + crisp UI chime accents at click timestamps (2.4s & 4.7s)
  const notes = [
    { t: 0.2, freq: 261.63, dur: 1.8, amp: 0.08 },
    { t: 2.4, freq: 523.25, dur: 0.35, amp: 0.16 },
    { t: 2.6, freq: 659.25, dur: 0.45, amp: 0.14 },
    { t: 4.7, freq: 783.99, dur: 0.5, amp: 0.16 },
    { t: 6.0, freq: 587.33, dur: 1.2, amp: 0.1 },
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = n.freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, n.t);
    g.gain.linearRampToValueAtTime(n.amp, n.t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, Math.min(durationSec, n.t + n.dur));
    osc.connect(g).connect(ctx.destination);
    osc.start(n.t);
    osc.stop(Math.min(durationSec, n.t + n.dur + 0.05));
  }

  return ctx.startRendering();
}

function buildDemoTelemetry(durationMs: number): {
  cursorEvents: CursorEvent[];
  keyEvents: KeyEvent[];
} {
  const waypoints = [
    { t: 0, x: 0.48, y: 0.52, click: false, style: 'default' as const },
    { t: 1200, x: 0.36, y: 0.22, click: false, style: 'default' as const },
    { t: 2400, x: 0.89, y: 0.06, click: true, style: 'pointer' as const }, // Click "Deploy to Edge"
    { t: 3600, x: 0.5, y: 0.48, click: false, style: 'default' as const },
    { t: 4700, x: 0.58, y: 0.59, click: true, style: 'pointer' as const }, // Click "Ship Now"
    { t: 6400, x: 0.82, y: 0.91, click: false, style: 'default' as const },
    { t: durationMs, x: 0.55, y: 0.55, click: false, style: 'default' as const },
  ];

  const cursorEvents: CursorEvent[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const span = Math.max(100, b.t - a.t);
    for (let t = a.t; t < b.t; t += 16) {
      const p = (t - a.t) / span;
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      cursorEvents.push({
        t: Math.round(t),
        x: a.x + (b.x - a.x) * ease,
        y: a.y + (b.y - a.y) * ease,
        type: 'move',
        cursorStyle: p > 0.78 ? b.style : 'default',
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

  const keyEvents: KeyEvent[] = [
    { t: 1500, keys: ['⌘', 'K'], durationMs: 1200 },
    { t: 5400, keys: ['Ctrl', 'Enter'], durationMs: 1200 },
  ];

  return { cursorEvents, keyEvents };
}

function buildDemoTranscript(): TranscriptWord[] {
  const pairs: [string, number, number][] = [
    ['Welcome', 200, 700],
    ['to', 700, 900],
    ['Framely.', 900, 1600],
    ['Watch', 2000, 2400],
    ['one-click', 2400, 3100],
    ['edge', 3100, 3600],
    ['deployment', 3600, 4400],
    ['with', 4600, 4900],
    ['spring', 4900, 5400],
    ['zooms!', 5400, 6500],
  ];
  return pairs.map(([word, startMs, endMs], i) => ({
    id: `demo_w_${i}`,
    word,
    startMs,
    endMs,
    isFiller: false,
  }));
}

async function tryGenerateWithWebCodecs(
  width: number,
  height: number,
  fps: number,
  durationMs: number
): Promise<{ blob: Blob; hasAudio: boolean } | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  let codec: string | null = null;
  for (const c of ['avc1.640028', 'avc1.4d0028', 'avc1.42E01F']) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec: c,
        width,
        height,
        bitrate: 6_000_000,
        framerate: fps,
      });
      if (check.supported) {
        codec = c;
        break;
      }
    } catch {
      // Try next
    }
  }
  if (!codec) return null;

  const audioCodecSpec = await findSupportedMp4AudioCodec(48000, 2);
  const encodeAudio = audioCodecSpec !== null;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height },
    audio: audioCodecSpec
      ? { codec: audioCodecSpec.muxerCodec, numberOfChannels: 2, sampleRate: 48000 }
      : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeError: unknown = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (err) {
        encodeError = err;
      }
    },
    error: (err) => {
      encodeError = err;
    },
  });
  try {
    videoEncoder.configure({
      codec,
      width,
      height,
      bitrate: 6_000_000,
      framerate: fps,
    });

    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D;

    const totalFrames = Math.ceil((durationMs / 1000) * fps);
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let i = 0; i < totalFrames; i++) {
      if (encodeError) throw encodeError;
      const tMs = (i / fps) * 1000;
      drawDemoDashboardFrame(ctx, width, height, tMs);

      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 4));
      }

      const vf = new VideoFrame(canvas as CanvasImageSource, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      try {
        // Dense 10-frame keyframe interval keeps random-access export/scrub seeking instant
        videoEncoder.encode(vf, { keyFrame: i % 10 === 0 });
      } finally {
        vf.close();
      }
    }

    await videoEncoder.flush();
    if (encodeError) throw encodeError;
  } catch {
    try {
      videoEncoder.close();
    } catch {}
    return null;
  }
  videoEncoder.close();

    if (encodeAudio && audioCodecSpec) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          try {
            muxer.addAudioChunk(chunk, meta);
          } catch (err) {
            encodeError = err;
          }
        },
        error: (err) => {
          encodeError = err;
        },
      });
      audioEncoder.configure({
        codec: audioCodecSpec.webCodecsCodec,
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: audioCodecSpec.bitrate,
      });

      const audioBuf = await synthesizeDemoAudio48k(durationMs / 1000);
      const left = audioBuf.getChannelData(0);
      const right = audioBuf.getChannelData(1);
      const chunkSize = audioCodecSpec.muxerCodec === 'opus' ? 960 : 1024;
      for (let offset = 0; offset < left.length; offset += chunkSize) {
        const count = Math.min(chunkSize, left.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(left.subarray(offset, offset + count), 0);
        planar.set(right.subarray(offset, offset + count), count);
        const ad = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        try {
          audioEncoder.encode(ad);
        } finally {
          ad.close();
        }
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    muxer.finalize();
    return {
      blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }),
      hasAudio: encodeAudio,
    };
}

async function generateFallbackWebm(
  width: number,
  height: number,
  durationMs: number
): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Media encoding (WebCodecs and MediaRecorder) is unavailable in this browser. Open Framely in desktop Chrome, Edge, or Brave to generate the interactive demo.'
    );
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const stream = canvas.captureStream(30);
  const mime = pickSupportedMimeType(false);
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
  });

  // Fast 1.2s burst recording while advancing procedural frames across 8s
  rec.start(100);
  const steps = 36;
  for (let i = 0; i < steps; i++) {
    drawDemoDashboardFrame(ctx, width, height, (i / steps) * durationMs);
    await new Promise((r) => setTimeout(r, 28));
  }
  rec.stop();
  await done;
  return new Blob(chunks, { type: mime });
}

/**
 * Procedurally generates a crisp 8-second 1080p interactive SaaS demo project
 * locally in <1.5s with pre-loaded cursor telemetry, zoom keyframes, and captions.
 */
export async function createInteractiveDemoProject(): Promise<Project> {
  const width = 1920;
  const height = 1080;
  const fps = 30;
  const durationMs = 8000;

  const webcodecsResult = await tryGenerateWithWebCodecs(width, height, fps, durationMs);
  let blob = webcodecsResult?.blob ?? null;
  let mimeType = 'video/mp4';
  let hasAudio = webcodecsResult?.hasAudio ?? false;
  if (!blob) {
    blob = await generateFallbackWebm(width, height, durationMs);
    mimeType = blob.type || 'video/webm';
    hasAudio = false;
  }

  const now = Date.now();
  const screenBlobId = `demo_screen_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await saveMediaBlob(screenBlobId, blob, mimeType);

  const telemetry = buildDemoTelemetry(durationMs);

  const rawProject: Project = {
    id: `proj_demo_${now}`,
    title: 'Interactive SaaS Demo',
    createdAt: now,
    updatedAt: now,
    media: {
      screenBlobId,
      width,
      height,
      durationMs,
      hasAudio,
      mimeType,
    },
    clips: [
      {
        id: `clip_${Math.random().toString(36).slice(2, 9)}`,
        sourceStartMs: 0,
        sourceEndMs: durationMs,
        speed: 1,
      },
    ],
    zoomSegments: [
      {
        id: `zoom_demo_1`,
        startTimeMs: 1800,
        endTimeMs: 3200,
        scale: 1.9,
        targetX: 0.88,
        targetY: 0.08,
        preset: 'snappy',
      },
      {
        id: `zoom_demo_2`,
        startTimeMs: 3600,
        endTimeMs: 5800,
        scale: 1.65,
        targetX: 0.52,
        targetY: 0.52,
        preset: 'smooth',
      },
    ],
    canvasStyle: {
      ...DEFAULT_CANVAS_STYLE,
      macWindowTitle: 'Acme Cloud — Production Edge',
      deviceFrame: 'macos-sonoma',
      tiltIntensity: 0.2,
    },
    webcamConfig: {
      ...DEFAULT_WEBCAM_CONFIG,
      enabled: false,
    },
    audioConfig: { ...DEFAULT_AUDIO_CONFIG },
    telemetry: {
      source: 'simulator',
      viewportWidth: width,
      viewportHeight: height,
      cursorEvents: telemetry.cursorEvents,
      keyEvents: telemetry.keyEvents,
    },
    cursorConfig: { ...DEFAULT_CURSOR_CONFIG },
    keystrokeHudConfig: { ...DEFAULT_KEYSTROKE_HUD_CONFIG },
    transcript: buildDemoTranscript(),
    captionConfig: {
      ...DEFAULT_CAPTION_CONFIG,
      enabled: true,
      preset: 'creator-pop',
    },
  };

  const project = ensureProjectDefaults(rawProject);
  await saveProject(project);
  return project;
}
