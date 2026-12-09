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
                Screen captures, webcam tracks, microphone audio, imported clips, and project edits
                are stored on your device in browser IndexedDB. Video files are never uploaded to
                Framely servers for processing or hosting.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Optional companions
              </h3>
              <p>
                Browser screen capture cannot read OS-wide cursor positions outside web tabs. The
                optional Chromium cursor extension and local Python bridge (`127.0.0.1:48123`)
                capture pointer and shortcut events locally only when installed and active.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Network requests and AI weights
              </h3>
              <p>
                Opening the site makes standard static asset requests for the app, fonts, and
                sample media. Optional on-device AI tools (Whisper transcription, MediaPipe
                cutout, Tesseract OCR) download public model weights once on first use and cache them
                locally.
              </p>
            </div>
            <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
              Full specification in{' '}
              <a
                href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/docs/PRIVACY.md`}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--text-accent)] hover:underline"
              >
                docs/PRIVACY.md
              </a>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Recommended desktop browsers
              </h3>
              <p>
                Full screen capture (`getDisplayMedia`), WebCodecs H.264 MP4 export, and WebGPU
                acceleration work best in desktop Chrome, Edge, or Brave. Browsers without
                WebCodecs fall back to WebM recording via `MediaRecorder`.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Mobile devices
              </h3>
              <p>
                Mobile OS browsers do not expose desktop-style display capture APIs. You can explore
                the editor preview, inspect the demo, or share the studio link cleanly to a desktop
                computer.
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-medium text-[var(--text-primary)]">
                Hardware, quota, and offline boundaries
              </h3>
              <p>
                Maximum export frame rate (up to 4K 60fps where supported) and project length depend
                on local disk quota and hardware encoders. Core recording and editing work offline
                once loaded; optional AI model weights require a connection on first invocation.
              </p>
            </div>
            <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
              Full matrix in{' '}
              <a
                href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/docs/COMPATIBILITY.md`}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--text-accent)] hover:underline"
              >
                docs/COMPATIBILITY.md
              </a>
              .
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
