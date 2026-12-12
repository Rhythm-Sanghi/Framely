import type { DeviceFrameType } from '../../types/project';
import type { FrameRect } from './renderFrame';

export function getDeviceChromeHeight(
  frameType: DeviceFrameType,
  canvasHeight: number
): number {
  switch (frameType) {
    case 'macos-sonoma':
    case 'windows-11':
      return Math.max(22, Math.round(canvasHeight * 0.032));
    case 'minimal-browser':
      return Math.max(28, Math.round(canvasHeight * 0.04));
    default:
      return 0;
  }
}

/**
 * Draws the outer vector bezel/chassis for MacBook Pro, iPhone 16 Pro, Glass Bezel,
 * or inner header bar for macOS Sonoma / Windows 11 / Minimal Browser.
 */
export function drawDeviceFrameChrome(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  frameType: DeviceFrameType,
  rect: FrameRect,
  title: string,
  browserUrl: string,
  scaledRadius: number,
  canvasHeight: number,
  chromePolarity: 'light' | 'dark' = 'dark',
  showTitle = true
): void {
  const { x, y, width, height, chromeHeight } = rect;
  const s = canvasHeight / 720;
  const isLight = chromePolarity === 'light';

  if (frameType === 'macos-sonoma') {
    ctx.fillStyle = isLight ? '#F4F3F0' : '#18191F';
    ctx.fillRect(x, y, width, chromeHeight);
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, y + chromeHeight - 1, width, 1);

    const dotR = Math.max(3.2, chromeHeight * 0.18);
    const dotY = y + chromeHeight / 2;
    const startX = x + chromeHeight * 0.65;
    const colors = isLight
      ? ['rgba(20,20,22,0.18)', 'rgba(20,20,22,0.13)', 'rgba(20,20,22,0.13)']
      : ['#ff5f57', '#febc2e', '#28c840'];
    colors.forEach((c, i) => {
      ctx.beginPath();
      ctx.arc(startX + i * dotR * 3.1, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    });

    if (showTitle && title.trim()) {
      ctx.fillStyle = isLight ? 'rgba(24,24,27,0.62)' : 'rgba(244,244,245,0.62)';
      ctx.font = `500 ${Math.max(10, Math.round(chromeHeight * 0.42))}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, x + width / 2, dotY, width * 0.55);
    }
  } else if (frameType === 'windows-11') {
    ctx.fillStyle = isLight ? '#F4F4F6' : '#1A1C22';
    ctx.fillRect(x, y, width, chromeHeight);
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, y + chromeHeight - 1, width, 1);

    const iconY = y + chromeHeight / 2;
    ctx.strokeStyle = isLight ? 'rgba(24,24,27,0.58)' : 'rgba(244,244,245,0.62)';
    ctx.lineWidth = Math.max(1, s * 1.2);
    // Minimize
    ctx.beginPath();
    ctx.moveTo(x + width - 66 * s, iconY);
    ctx.lineTo(x + width - 56 * s, iconY);
    ctx.stroke();
    // Maximize
    ctx.strokeRect(x + width - 44 * s, iconY - 4.5 * s, 9 * s, 9 * s);
    // Close
    ctx.beginPath();
    ctx.moveTo(x + width - 22 * s, iconY - 4.5 * s);
    ctx.lineTo(x + width - 13 * s, iconY + 4.5 * s);
    ctx.moveTo(x + width - 13 * s, iconY - 4.5 * s);
    ctx.lineTo(x + width - 22 * s, iconY + 4.5 * s);
    ctx.stroke();

    if (showTitle && title.trim()) {
      ctx.fillStyle = isLight ? 'rgba(24,24,27,0.65)' : 'rgba(244,244,245,0.65)';
      ctx.font = `500 ${Math.max(10, Math.round(chromeHeight * 0.42))}px "Segoe UI", Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, x + 14 * s, iconY, width * 0.55);
    }
  } else if (frameType === 'minimal-browser') {
    ctx.fillStyle = isLight ? '#F4F3F0' : '#18191F';
    ctx.fillRect(x, y, width, chromeHeight);
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, y + chromeHeight - 1, width, 1);

    const dotR = Math.max(3.2, chromeHeight * 0.14);
    const dotY = y + chromeHeight / 2;
    const startX = x + chromeHeight * 0.5;
    const colors = isLight
      ? ['rgba(20,20,22,0.18)', 'rgba(20,20,22,0.13)', 'rgba(20,20,22,0.13)']
      : ['#ff5f57', '#febc2e', '#28c840'];
    colors.forEach((c, i) => {
      ctx.beginPath();
      ctx.arc(startX + i * dotR * 3.0, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    });

    // Clean address pill (only renders user-specified text, no fabricated default URL)
    const cleanUrl = browserUrl.trim();
    if (cleanUrl) {
      const pillW = Math.min(width * 0.5, 360 * s);
      const pillH = chromeHeight * 0.6;
      const pillX = x + (width - pillW) / 2;
      const pillY = y + (chromeHeight - pillH) / 2;
      ctx.fillStyle = isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(1, s);
      ctx.stroke();

      ctx.fillStyle = isLight ? 'rgba(24,24,27,0.68)' : 'rgba(244,244,245,0.72)';
      ctx.font = `500 ${Math.max(9, Math.round(pillH * 0.5))}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cleanUrl, x + width / 2, dotY, pillW * 0.85);
    }
  } else if (frameType === 'macbook-pro') {
    // Sleek aluminum lid bezel + camera notch + bottom base lip
    const bezel = Math.max(10, 14 * s);
    ctx.save();
    ctx.strokeStyle = '#3f3f46';
    ctx.lineWidth = bezel;
    ctx.beginPath();
    ctx.roundRect(
      x - bezel * 0.45,
      y - bezel * 0.45,
      width + bezel * 0.9,
      height + bezel * 0.9,
      scaledRadius + bezel * 0.35
    );
    ctx.stroke();

    // Camera notch
    const notchW = Math.max(48, 72 * s);
    const notchH = Math.max(10, 14 * s);
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.roundRect(x + (width - notchW) / 2, y - 2, notchW, notchH, [0, 0, 6 * s, 6 * s]);
    ctx.fill();

    // Aluminum base deck below screen
    const deckW = width * 1.12;
    const deckH = Math.max(10, 14 * s);
    const deckX = x + (width - deckW) / 2;
    const deckY = y + height + bezel * 0.45;
    const grad = ctx.createLinearGradient(deckX, deckY, deckX + deckW, deckY);
    grad.addColorStop(0, '#52525b');
    grad.addColorStop(0.5, '#a1a1aa');
    grad.addColorStop(1, '#52525b');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(deckX, deckY, deckW, deckH, [2, 2, 8 * s, 8 * s]);
    ctx.fill();
    ctx.restore();
  } else if (frameType === 'iphone-16-pro') {
    const bezel = Math.max(10, 13 * s);
    ctx.save();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = bezel;
    ctx.beginPath();
    ctx.roundRect(
      x - bezel * 0.45,
      y - bezel * 0.45,
      width + bezel * 0.9,
      height + bezel * 0.9,
      scaledRadius + bezel * 0.45
    );
    ctx.stroke();

    // Dynamic Island pill
    const islandW = Math.max(44, Math.min(width * 0.28, 86 * s));
    const islandH = Math.max(12, 18 * s);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.roundRect(x + (width - islandW) / 2, y + 10 * s, islandW, islandH, islandH / 2);
    ctx.fill();
    ctx.restore();
  } else if (frameType === 'glass-bezel') {
    const bezel = Math.max(8, 12 * s);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = bezel;
    ctx.beginPath();
    ctx.roundRect(
      x - bezel * 0.45,
      y - bezel * 0.45,
      width + bezel * 0.9,
      height + bezel * 0.9,
      scaledRadius + bezel * 0.3
    );
    ctx.stroke();
    ctx.restore();
  }
}

// Reusable WebGL2 context for true 3D perspective quad tilt
interface WebGL3DTiltContext {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
  uMatrixLoc: WebGLUniformLocation | null;
}

let tiltGL: WebGL3DTiltContext | null = null;
let tiltGLFailed = false;

function getOrCreateTiltGL(w: number, h: number): WebGL3DTiltContext | null {
  if (tiltGLFailed) return null;
  if (tiltGL) {
    if (tiltGL.gl.isContextLost()) {
      tiltGL = null;
    } else {
      if (tiltGL.canvas.width !== w || tiltGL.canvas.height !== h) {
        tiltGL.canvas.width = w;
        tiltGL.canvas.height = h;
        tiltGL.gl.viewport(0, 0, w, h);
      }
      return tiltGL;
    }
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        tiltGL = null;
      },
      false
    );

    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true });
    if (!gl) {
      tiltGLFailed = true;
      return null;
    }

    const vsSrc = `#version 300 es
      in vec2 aPos;
      in vec2 aUv;
      uniform mat4 uMatrix;
      out vec2 vUv;
      void main() {
        vUv = aUv;
        gl_Position = uMatrix * vec4(aPos, 0.0, 1.0);
      }`;

    const fsSrc = `#version 300 es
      precision mediump float;
      in vec2 vUv;
      uniform sampler2D uTex;
      out vec4 outColor;
      void main() {
        outColor = texture(uTex, vUv);
      }`;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) throw new Error('Shader creation failed');
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        throw new Error('Shader compilation failed');
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      throw new Error('Program link failed');
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1, -1, 0, 1,
         1, -1, 1, 1,
        -1,  1, 0, 0,
         1,  1, 1, 0,
      ]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'aPos');
    const aUv = gl.getAttribLocation(program, 'aUv');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const uMatrixLoc = gl.getUniformLocation(program, 'uMatrix');
    tiltGL = { canvas, gl, program, buffer, texture, uMatrixLoc };
    return tiltGL;
  } catch {
    tiltGLFailed = true;
    return null;
  }
}

export function disposeTiltGL(): void {
  if (!tiltGL) return;
  try {
    tiltGL.gl.deleteTexture(tiltGL.texture);
    tiltGL.gl.deleteBuffer(tiltGL.buffer);
    tiltGL.gl.deleteProgram(tiltGL.program);
  } catch {
    // Ignore
  }
  tiltGL = null;
}

function buildTiltMatrix(rotX: number, rotY: number): Float32Array {
  const cx = Math.cos(rotX);
  const sx = Math.sin(rotX);
  const cy = Math.cos(rotY);
  const sy = Math.sin(rotY);
  const p = 0.42; // perspective factor
  // Column-major 4x4: Perspective * RotX * RotY * Scale(0.96)
  const s = 0.96;
  return new Float32Array([
    cy * s,          sx * sy * s,  -cx * sy * p * s, -cx * sy * p * s,
    0,               cx * s,        sx * p * s,       sx * p * s,
    sy * s,         -sx * cy * s,   cx * cy * s,      cx * cy * p * s,
    0,               0,             0,                1,
  ]);
}

/**
 * Applies a subtle 3D perspective tilt + diagonal specular sheen over `sourceCanvas`
 * using WebGL2 when available (falling back cleanly to 2D affine skew).
 */
export function compositeWith3DTilt(
  targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  rotXRad: number,
  rotYRad: number,
  specularStrength: number
): void {
  const glState = getOrCreateTiltGL(width, height);
  if (glState) {
    const { gl, texture, uMatrixLoc, canvas } = glState;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
    gl.uniformMatrix4fv(uMatrixLoc, false, buildTiltMatrix(rotXRad, rotYRad));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    targetCtx.drawImage(canvas, 0, 0, width, height);
  } else {
    // Fallback 2D affine skew
    targetCtx.save();
    targetCtx.translate(width / 2, height / 2);
    targetCtx.transform(1 - Math.abs(rotYRad) * 0.15, rotXRad * 0.2, rotYRad * 0.2, 1 - Math.abs(rotXRad) * 0.15, 0, 0);
    targetCtx.drawImage(sourceCanvas, -width / 2, -height / 2, width, height);
    targetCtx.restore();
  }

  // Diagonal specular highlight sheen
  if (specularStrength > 0.01) {
    targetCtx.save();
    const grad = targetCtx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0.35, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, `rgba(255,255,255,${0.08 * specularStrength})`);
    grad.addColorStop(0.65, 'rgba(255,255,255,0)');
    targetCtx.fillStyle = grad;
    targetCtx.fillRect(0, 0, width, height);
    targetCtx.restore();
  }
}
