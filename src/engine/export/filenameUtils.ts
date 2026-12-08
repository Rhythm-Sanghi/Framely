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

  let base = sanitized
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');

  if (!base) base = fallback;
  return `${base}.${cleanExt}`;
}
