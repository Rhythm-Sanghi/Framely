import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { cleanupSafeTemporaryStorage, getFreeStorageStatus } from '../../db/database';
import { useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';

export function LowStorageBanner({ active = true }: { active?: boolean }) {
  const [freeMb, setFreeMb] = useState<number | null>(null);
  const [isLow, setIsLow] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const addToast = useProjectStore((s) => s.addToast);

  const checkStorage = async () => {
    const status = await getFreeStorageStatus();
    setIsLow(status.isLow);
    setFreeMb(status.freeBytes !== null ? Math.round(status.freeBytes / (1024 * 1024)) : null);
  };

  useEffect(() => {
    if (!active) return;
    void checkStorage();
  }, [active]);

  if (!active || !isLow) return null;

  const handleClean = async () => {
    setIsCleaning(true);
    try {
      const res = await cleanupSafeTemporaryStorage();
      await checkStorage();
      const totalItems = res.orphanedMediaRemoved + res.opfsRemoved;
      addToast(
        totalItems > 0
          ? `Cleaned ${res.orphanedMediaRemoved} orphaned blob(s) and ${res.opfsRemoved} temporary OPFS file(s).`
          : 'No temporary files to clean. Export .framely backups or delete unused projects to free space.',
        'info'
      );
    } finally {
      setIsCleaning(false);
    }
  };

  return (
    <div
      data-testid="low-storage-banner"
      className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 py-2 flex items-center justify-between gap-2.5 text-xs text-amber-200"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="truncate">
          Low browser storage ({freeMb ?? '<250'} MB free). Long captures/exports may fail.
        </span>
      </div>
      <button
        type="button"
        onClick={() => void handleClean()}
        disabled={isCleaning}
        className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-medium text-amber-100 inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60"
      >
        <Trash2 className="w-3 h-3" />
        {isCleaning ? 'Cleaning...' : 'Clean Temporary Cache'}
      </button>
    </div>
  );
}
