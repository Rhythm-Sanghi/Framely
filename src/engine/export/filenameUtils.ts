/**
 * Sanitizes an export title and extension into a cross-OS-safe filename for Windows, macOS, and Linux.
 */
export function sanitizeExportFilename(
  title: string | undefined | null,
  ext: string,
  fallback = 'framely-export'
): string {
  const cleanExt = ext.replace(/^\.+/, '').replace(/[^a-zA-Z0-9]+/g, '').toLowerCase() || 'bin';
  const raw = (title ?? '').trim();

  // Strip control chars (0x00-0x1f, 0x7f) and illegal path/OS chars (<>:"/\|?*)
  let sanitized = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (code <= 31 || code === 127 || '<>:"/\\|?*'.includes(ch)) {
      sanitized += '-';
    } else {
      sanitized += ch;
    }
  }

  const cleaned = sanitized
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .normalize('NFC');
  let base = Array.from(cleaned).slice(0, 64).join('').replace(/[.\-]+$/g, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = '_' + base;
  // A 64-character emoji title can exceed a filesystem's 255-byte limit.
  const encoder = new TextEncoder();
  while (encoder.encode(base + '.' + cleanExt).length > 255 && base) {
    base = Array.from(base).slice(0, -1).join('').replace(/[.\-]+$/g, '');
  }

  if (base.toLowerCase().endsWith('.' + cleanExt)) base = base.slice(0, -cleanExt.length - 1);
  if (!base) base = fallback;
  return `${base}.${cleanExt}`;
}

// Keep the identifying part even when a title fills the entire filename budget.
export function exportStem(title: string, suffix = ''): string {
  const base = sanitizeExportFilename(title, 'tmp').slice(0, -4);
  if (!suffix) return base;
  const tail = '-' + suffix;
  const chars = Array.from(base).slice(0, 64 - tail.length);
  while (chars.length && new TextEncoder().encode(chars.join('') + tail).length > 244) chars.pop();
  return chars.join('').replace(/[.-]+$/g, '') + tail;
}

export function visualExportStem(
  title: string,
  dims: { width: number; height: number; aspectRatio: string },
  gifWidth?: number
): string {
  const { width, height, aspectRatio } = dims;
  if (gifWidth) {
    const gifHeight = Math.max(2, Math.round(gifWidth * height / width / 2) * 2);
    return exportStem(title, gifWidth + 'x' + gifHeight);
  }
  const aspect = aspectRatio === 'auto'
    ? ['16:9', '9:16', '1:1', '4:5', '4:3'].find(ratio => {
        const [w, h] = ratio.split(':').map(Number);
        return Math.abs(width - height * w / h) < 0.01;
      })
    : aspectRatio;
  const suffix = !aspect || aspect === 'custom'
    ? width + 'x' + height
    : aspect.replace(':', 'x') + '-' + Math.min(width, height) + 'p';
  return exportStem(title, suffix);
}
