import { useState } from 'react';
import {
  Check,
  Coffee,
  Copy,
  ExternalLink,
  Heart,
  QrCode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { buildUpiPayUri, SUPPORT_CONFIG } from '../../config/support';
import { useProjectStore } from '../../store/useProjectStore';
import { Dialog } from '../ui';

export function SupportModal() {
  const open = useProjectStore((s) => s.isSupportModalOpen);
  const setOpen = useProjectStore((s) => s.setSupportModalOpen);
  const addToast = useProjectStore((s) => s.addToast);

  const [copiedUpi, setCopiedUpi] = useState(false);
  const [upiAppClicked, setUpiAppClicked] = useState(false);

  const upiUri = buildUpiPayUri();

  const handleCopyUpi = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(SUPPORT_CONFIG.upiId);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedUpi(true);
      addToast(`Copied UPI ID: ${SUPPORT_CONFIG.upiId}`, 'success');
      window.setTimeout(() => setCopiedUpi(false), 3000);
    } catch {
      addToast(`Copy failed — manual UPI ID: ${SUPPORT_CONFIG.upiId}`, 'info');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        setUpiAppClicked(false);
        setOpen(false);
      }}
      title="Support Framely"
      description={SUPPORT_CONFIG.supportHeadline}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5" data-testid="support-modal-content">
        <div className="space-y-2">
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {SUPPORT_CONFIG.supportDescription}
          </p>
          <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-success-text)] shrink-0" />
            <span>{SUPPORT_CONFIG.voluntaryNote}</span>
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
          {/* International / Card: Buy Me a Coffee */}
          <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Coffee className="w-4 h-4 text-amber-300" />
                  Buy Me a Coffee
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  Global
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Support development with a one-time contribution via card, Apple Pay, or Google Pay.
                Opens securely on buymeacoffee.com only when you choose.
              </p>
              <div className="rounded-[var(--radius-sm)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-muted)] font-mono truncate">
                buymeacoffee.com/framely
              </div>
            </div>

            <a
              href={SUPPORT_CONFIG.buyMeACoffeeUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="support-bmac-link"
              className="w-full h-10 px-4 rounded-[var(--radius-sm)] bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
            >
              <Coffee className="w-4 h-4" />
              <span>Support on Buy Me a Coffee</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
          </div>

          {/* India / Instant Bank Transfer: Verified UPI */}
          <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Heart className="w-4 h-4 text-[var(--text-accent)]" />
                  UPI / Chai (India)
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-[var(--radius-pill)] bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <QrCode className="w-3 h-3" />
                  Zero Fee
                </span>
              </div>

              <div className="flex items-center gap-3.5">
                <div className="w-24 h-24 rounded-[var(--radius-sm)] bg-white p-1 border border-[var(--border-subtle)] shrink-0 overflow-hidden">
                  <img
                    src={SUPPORT_CONFIG.upiQrImagePath}
                    alt={`UPI QR code for ${SUPPORT_CONFIG.upiRecipientName} (${SUPPORT_CONFIG.upiId})`}
                    className="w-full h-full object-cover rounded-[2px]"
                  />
                </div>
                <div className="min-w-0 space-y-1.5 text-xs">
                  <div>
                    <span className="block text-[11px] text-[var(--text-muted)]">Recipient</span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {SUPPORT_CONFIG.upiRecipientName}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[var(--text-muted)]">UPI ID</span>
                    <span
                      data-testid="support-upi-id"
                      className="font-mono text-[11px] text-[var(--text-accent)] break-all"
                    >
                      {SUPPORT_CONFIG.upiId}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Scan with any UPI app on your phone (GPay, PhonePe, Paytm, Samsung Wallet).
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="copy-upi-btn"
                  onClick={() => void handleCopyUpi()}
                  className="h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--bg-panel)] hover:bg-[var(--bg-interactive)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  {copiedUpi ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--status-success-text)]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy UPI ID</span>
                    </>
                  )}
                </button>

                <a
                  href={upiUri}
                  data-testid="open-upi-app-link"
                  onClick={() => setUpiAppClicked(true)}
                  className="h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--bg-interactive)] hover:bg-[var(--border-control)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]"
                >
                  <Smartphone className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  <span>Open UPI App</span>
                </a>
              </div>

              <div aria-live="polite" className="min-h-[16px] text-[11px] text-[var(--text-secondary)]">
                {copiedUpi
                  ? `UPI ID ${SUPPORT_CONFIG.upiId} copied to clipboard.`
                  : upiAppClicked
                  ? 'If no UPI app opened automatically on desktop, scan the QR code or copy the UPI ID into your mobile app.'
                  : 'On desktop browsers without a UPI handler, scan the QR code from your phone.'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
