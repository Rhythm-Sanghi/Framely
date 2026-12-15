import { useState, useEffect } from 'react';
import { Dialog } from '../ui';
import { SUPPORT_CONFIG } from '../../config/support';

export type ProductInfoTab = 'privacy' | 'compatibility';

export function ProductInfoModal({
  open,
  initialTab = 'privacy',
  onClose,
}: {
  open: boolean;
  initialTab?: ProductInfoTab;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ProductInfoTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={tab === 'privacy' ? 'Privacy architecture' : 'Browser compatibility and limitations'}
      description={
        tab === 'privacy'
          ? 'How recordings, local projects, and optional AI downloads behave on your device.'
          : 'Supported capabilities across browsers and known platform limits.'
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        <div
          role="tablist"
          aria-label="Documentation topics"
          className="inline-flex p-1 rounded-[var(--radius-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'privacy'}
            onClick={() => setTab('privacy')}
            className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-xs font-medium cursor-pointer transition-colors ${
              tab === 'privacy'
                ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Privacy &amp; network
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'compatibility'}
            onClick={() => setTab('compatibility')}
            className={`px-3 py-1.5 rounded-[var(--radius-xs)] text-xs font-medium cursor-pointer transition-colors ${
              tab === 'compatibility'
                ? 'bg-[var(--bg-interactive)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Compatibility &amp; limits
          </button>
        </div>

        {tab === 'privacy' ? (
          <div className="space-y-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Local recording and storage
              </h3>
              <p>
                Screen captures, camera tracks, microphone audio, imported clips, and project edits
                stay inside your browser&rsquo;s IndexedDB and OPFS temporary export files. User
                footage is never uploaded to Framely servers. Browser storage is not a permanent
                cloud backup &mdash; export a <code>.framely</code> archive for important projects.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Optional companions
              </h3>
              <p>
                Browsers prevent reading OS-wide cursor positions outside web tabs. The optional
                Chromium cursor extension and local Python bridge (<code>127.0.0.1:48123</code>)
                relay pointer and shortcut events locally only when installed and active.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Network requests and AI weights
              </h3>
              <p>
                Visiting Framely loads static app files, local fonts, and demo media. Optional
                on-device AI tools (Whisper speech captions, MediaPipe background cutout, and
                Tesseract Optical Character Recognition (OCR)) fetch public model weights once on
                first use and cache them locally.
              </p>
            </div>
            <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-3">
              <a href="/privacy/" className="text-[var(--text-accent)] hover:underline">
                Full Privacy &amp; Storage page
              </a>
              <a
                href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/docs/PRIVACY.md`}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--text-accent)] hover:underline"
              >
                GitHub PRIVACY.md
              </a>
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Recommended desktop browsers
              </h3>
              <p>
                Full screen capture (<code>getDisplayMedia</code>), WebCodecs H.264 MP4 export, and
                WebGPU acceleration work best in desktop Chrome, Edge, or Brave. Firefox and Safari
                rely on browser-specific capture APIs and WebM fallback where <code>MediaRecorder</code> is exposed.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Mobile phones and tablets
              </h3>
              <p>
                Mobile OS browsers do not expose native display capture APIs. Supported mobile
                browsers can record directly from front/rear camera or microphone, or you can capture
                your screen using your phone&rsquo;s built-in screen recorder and import the video
                into Framely Studio.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Hardware, quota, and offline boundaries
              </h3>
              <p>
                Supported export frame rates and maximum clip length depend on local encoders and
                disk quota (with OPFS streaming automatically handling MP4 exports over 150 MB). Core
                recording, editing, and MP4/GIF/PNG exports work offline once cached; AI model
                weights require an initial online download before offline use.
              </p>
            </div>
            <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-3">
              <a href="/compatibility/" className="text-[var(--text-accent)] hover:underline">
                Full Browser Compatibility guide
              </a>
              <a
                href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/docs/COMPATIBILITY.md`}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--text-accent)] hover:underline"
              >
                GitHub COMPATIBILITY.md
              </a>
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
