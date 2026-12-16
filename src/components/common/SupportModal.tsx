import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Smartphone } from 'lucide-react';
import { buildUpiPayUri, SUPPORT_CONFIG } from '../../config/support';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import { Button, Dialog } from '../ui';

const actionLinkClass =
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] motion-safe:transition-colors';

function SupportOptions() {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const [qrOpen, setQrOpen] = useState(false);
  const manualIdRef = useRef<HTMLInputElement>(null);
  const qrId = useId();

  useEffect(() => {
    if (copyStatus === 'manual') {
      manualIdRef.current?.focus();
      manualIdRef.current?.select();
    }
    if (copyStatus === 'copied') {
      const timer = window.setTimeout(() => setCopyStatus('idle'), 2500);
      return () => window.clearTimeout(timer);
    }
  }, [copyStatus]);

  const copyUpiId = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(SUPPORT_CONFIG.upiId);
      setCopyStatus('copied');
    } catch {
      if (manualIdRef.current) {
        manualIdRef.current.focus();
        manualIdRef.current.select();
      }
      setCopyStatus('manual');
    }
  };

  return (
    <div data-testid="support-modal-content" className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
      <section aria-labelledby="support-coffee-heading"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4">
        <div className="space-y-1">
          <h3 id="support-coffee-heading" className="text-sm font-semibold text-[var(--text-primary)]">
            Buy Me a Coffee
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">Make a one-time contribution by card.</p>
        </div>
        <a href={SUPPORT_CONFIG.buyMeACoffeeUrl} target="_blank" rel="noreferrer"
          data-testid="support-bmac-link" className={actionLinkClass}>
          Contribute <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      </section>

      <section aria-labelledby="support-upi-heading" className="space-y-3 p-4">
        <div className="space-y-1">
          <h3 id="support-upi-heading" className="text-sm font-semibold text-[var(--text-primary)]">
            UPI (India)
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">Send a contribution to {SUPPORT_CONFIG.upiRecipientName}.</p>
          {copyStatus === 'manual' ? (
            <input ref={manualIdRef} readOnly aria-label="UPI ID" value={SUPPORT_CONFIG.upiId}
              data-testid="support-upi-id"
              className="block w-full max-w-64 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-panel)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]" />
          ) : (
            <p data-testid="support-upi-id" className="select-all break-all font-mono text-xs text-[var(--text-primary)]">
              {SUPPORT_CONFIG.upiId}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="lg" data-testid="copy-upi-btn"
            iconLeft={copyStatus === 'copied' ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            onClick={() => void copyUpiId()}>
            {copyStatus === 'copied' ? 'Copied' : 'Copy UPI ID'}
          </Button>
          <a href={buildUpiPayUri()} data-testid="open-upi-app-link" className={actionLinkClass}>
            <Smartphone className="size-3.5" aria-hidden="true" /> Open UPI app
          </a>
        </div>
        <div role="status" className="empty:absolute text-xs text-[var(--text-secondary)]">
          {copyStatus === 'copied' ? 'UPI ID copied to clipboard.'
            : copyStatus === 'manual' ? 'Clipboard unavailable. Copy the selected UPI ID manually.' : ''}
        </div>

        <button type="button" aria-expanded={qrOpen} aria-controls={qrId}
          onClick={() => setQrOpen((open) => !open)}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] cursor-pointer">
          {qrOpen ? 'Hide QR code' : 'Show QR code'}
          <ChevronDown className={`size-3.5 motion-safe:transition-transform ${qrOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        <div id={qrId} hidden={!qrOpen}>
          {qrOpen && (
            <figure className="mx-auto w-full max-w-72 rounded-[var(--radius-md)] bg-white p-3">
              <img src={SUPPORT_CONFIG.upiQrImagePath}
                alt={`UPI QR code for ${SUPPORT_CONFIG.upiRecipientName}`}
                data-testid="support-qr-img" width={264} height={264} className="block h-auto w-full" />
            </figure>
          )}
        </div>
      </section>
    </div>
  );
}

export function SupportModal() {
  const open = useProjectStore((s) => s.isSupportModalOpen);
  const setOpen = useProjectStore((s) => s.setSupportModalOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);

  return (
    <Dialog open={open} onClose={close} title="Support Framely"
      description="Framely is free, ad-free, and open source. Contributions are optional."
      mobileSheet>
      {open && <SupportOptions />}
    </Dialog>
  );
}
