import { AlertTriangle, Archive } from 'lucide-react';
import { UNREDACTED_ARCHIVE_WARNING } from '../../engine/storage/privacyArchiveHelpers';
import { Button, Dialog } from '../ui';

export function ArchiveDisclosureDialog({
  open,
  projectTitle,
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  projectTitle?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={() => !loading && onCancel()}
      title="Editable Archive Contains Original Media"
      description={projectTitle ? `Project: "${projectTitle}"` : undefined}
      closeLabel="Cancel archive export"
      maxWidthClass="max-w-md"
    >
      <div
        data-testid="unredacted-archive-disclosure-dialog"
        className="space-y-4 text-xs text-[var(--text-secondary)] leading-relaxed"
      >
        <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning)]/10 border border-[var(--status-warning)]/35 flex items-start gap-2.5 text-[var(--status-warning-text)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-[var(--text-primary)] leading-relaxed">{UNREDACTED_ARCHIVE_WARNING}</p>
        </div>
        <p>
          Privacy overlays (Solid Mask, Privacy Blur, and Mosaic Box) are non-destructive and
          render cleanly into exported MP4, WebM, GIF, or PNG outputs without altering source clips.
        </p>
        <div className="flex flex-col min-[360px]:flex-row min-[360px]:justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <Button variant="secondary" size="sm" className="max-sm:min-h-11" disabled={loading} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="max-sm:min-h-11"
            loading={loading}
            data-testid="confirm-unredacted-archive-btn"
            iconLeft={<Archive className="w-3.5 h-3.5" />}
            onClick={onConfirm}
          >
            Download .framely Archive
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
