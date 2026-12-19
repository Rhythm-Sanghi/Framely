import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  FolderOpen,
  AlertTriangle,
  X,
  Copy,
  Check,
  Menu,
  Wrench,
  Puzzle,
  Activity,
  LaptopMinimal,
  ArrowRight,
  ChevronDown,
} from 'lucide-react';
import type { InspectorTab, Project } from '../../types/project';
import { buildGitHubIssueUrl, SUPPORT_CONFIG } from '../../config/support';
import { BrandLockup } from '../brand/BrandLockup';
import { Button } from '../ui/Button';
import { DropdownMenu, type MenuItem } from '../ui/Overlay';
import {
  cleanupSafeTemporaryStorage,
  clearSessionChunks,
  deleteProjectAndMedia,
  duplicateProject,
  getProjectStorageBreakdown,
  getStorageEstimate,
  listOrphanedRecordingSessions,
  listProjects,
  markProjectOpened,
  saveProject,
  toggleProjectPinned,
  type OrphanedRecordingSession,
  type StorageBreakdownReport,
} from '../../db/database';
import { requestPersistentStorageOnce } from '../../engine/storage/storagePersistence';
import { subscribeDataSync } from '../../db/recordingSessionLocks';
import { getBrowserCapabilities } from '../../engine/capture/capabilities';
import { getNetworkAuditSnapshot, subscribeNetworkAudit } from '../../engine/storage/networkAudit';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { useStagedPresetStore } from '../../store/useStagedPresetStore';
import { getEditedDurationMs, useProjectStoreBase as useProjectStore } from '../../store/useProjectStoreBase';
import { ShowcaseGallery, SHOWCASE_ARCHIVE } from './ShowcaseGallery';
import { HeroProof } from './HeroProof';
import type { ProductInfoTab } from './ProductInfoModal';
import { projectHasPrivacyOverlays } from '../../engine/storage/privacyArchiveHelpers';

const ArchiveDisclosureDialog = lazy(() =>
  import('../common/ArchiveDisclosureDialog').then((m) => ({ default: m.ArchiveDisclosureDialog }))
);

const ProjectLibrary = lazy(() =>
  import('./ProjectLibrary').then((m) => ({ default: m.ProjectLibrary }))
);

const DiagnosticsModal = lazy(() =>
  import('../common/DiagnosticsModal').then((m) => ({ default: m.DiagnosticsModal }))
);
const ProductInfoModal = lazy(() =>
  import('./ProductInfoModal').then((m) => ({ default: m.ProductInfoModal }))
);

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function LandingPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{
    usageBytes: number;
    quotaBytes: number | null;
  } | null>(null);
  const [storageBreakdown, setStorageBreakdown] = useState<StorageBreakdownReport | null>(null);
  const [compatDismissed, setCompatDismissed] = useState(false);
  const [orphanedSessions, setOrphanedSessions] = useState<OrphanedRecordingSession[]>([]);
  const [isRecovering, setIsRecovering] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [infoModalTab, setInfoModalTab] = useState<ProductInfoTab>('privacy');
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [copiedDesktopLink, setCopiedDesktopLink] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const demoRequest = useRef<AbortController | null>(null);
  const handledIntentRef = useRef(false);
  const projectRefresh = useRef(0);

  const setProject = useProjectStore((s) => s.setProject);
  const setView = useProjectStore((s) => s.setView);
  const setExtensionModalOpen = useProjectStore((s) => s.setExtensionModalOpen);
  const setSupportModalOpen = useProjectStore((s) => s.setSupportModalOpen);
  const addToast = useProjectStore((s) => s.addToast);
  const stagedSharedPreset = useStagedPresetStore((s) => s.stagedSharedPreset);
  const setStagedSharedPreset = useStagedPresetStore((s) => s.setStagedSharedPreset);
  const { canInstall, isOnline, promptInstall } = usePwaInstall();
  const networkAudit = useSyncExternalStore(subscribeNetworkAudit, getNetworkAuditSnapshot);

  useEffect(() => () => demoRequest.current?.abort(), []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useLayoutEffect(() => {
    const menu = mobileNavRef.current;
    if (!mobileMenuOpen || !menu) return;
    // The update banner can move the sticky header below the top of the viewport.
    const fitMenu = () => {
      const available = window.innerHeight - menu.getBoundingClientRect().top - 8;
      menu.style.maxHeight = `${Math.max(0, available)}px`;
    };
    fitMenu();
    const observer = new ResizeObserver(fitMenu);
    observer.observe(document.body);
    window.addEventListener('resize', fitMenu);
    window.addEventListener('scroll', fitMenu, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fitMenu);
      window.removeEventListener('scroll', fitMenu);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    mobileNavRef.current?.querySelector('a')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileMenuOpen(false);
        mobileTriggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!mobileNavRef.current?.contains(target) && !mobileTriggerRef.current?.contains(target)) {
        setMobileMenuOpen(false);
        window.requestAnimationFrame(() => {
          if (document.activeElement === document.body) {
            mobileTriggerRef.current?.focus({ preventScroll: true });
          }
        });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!isMobileViewport) setMobileMenuOpen(false);
  }, [isMobileViewport]);

  const capabilities = getBrowserCapabilities();
  const supportsDisplayCapture = capabilities.canRecordScreen;
  const supportsWebCodecs = capabilities.canExportWebCodecs;
  const supportsMediaRecorder = capabilities.canExportWebM;

  const refreshProjectsAndStorage = async () => {
    const revision = ++projectRefresh.current;
    setLoadError(null);
    try {
      const [list, est, orphaned, breakdown] = await Promise.all([
        listProjects(),
        getStorageEstimate(),
        listOrphanedRecordingSessions(),
        getProjectStorageBreakdown(),
      ]);
      if (revision !== projectRefresh.current) return;
      setProjects(list);
      setStorageInfo(est);
      setOrphanedSessions(orphaned);
      setStorageBreakdown(breakdown);
    } catch (err) {
      if (revision === projectRefresh.current) {
        setLoadError(err instanceof Error ? err.message : 'Unable to read IndexedDB storage.');
      }
    } finally {
      if (revision === projectRefresh.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    void refreshProjectsAndStorage();
    return subscribeDataSync(() => {
      void refreshProjectsAndStorage();
    });
  }, []);

  const openInfoModal = (tab: ProductInfoTab) => {
    setInfoModalTab(tab);
    setInfoModalOpen(true);
  };

  const handleRecoverSession = async (sessionId: string) => {
    demoRequest.current?.abort();
    setIsRecovering(true);
    useProjectStore.getState().beginBusyOperation('recovery');
    try {
      const { recoverOrphanedRecordingSession } = await import('../../engine/capture/captureEngine');
      const recovered = await recoverOrphanedRecordingSession(sessionId);
      if (recovered) {
        void requestPersistentStorageOnce();
        setProject(recovered);
        setView('editor');
        addToast('Recovered unsaved recording session.', 'success');
      } else {
        await refreshProjectsAndStorage();
        addToast('No playable chunks found in session.', 'info');
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Recovery failed', 'error');
    } finally {
      setIsRecovering(false);
      useProjectStore.getState().endBusyOperation('recovery');
    }
  };

  const handleDiscardSession = async (sessionId: string) => {
    try {
      await clearSessionChunks(sessionId);
      await refreshProjectsAndStorage();
      addToast('Discarded orphaned recording chunks', 'info');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Cannot discard active session', 'error');
    }
  };

  const handleImportFile = async (file: File) => {
    demoRequest.current?.abort();
    setIsImporting(true);
    useProjectStore.getState().beginBusyOperation('import');
    try {
      const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
      const isZipSignature = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
      const isFramely = file.name.toLowerCase().endsWith('.framely') || isZipSignature;
      let project: Project;
      if (isFramely) {
        const { importFramelyArchive } = await import('../../engine/storage/projectArchive');
        project = await importFramelyArchive(file);
      } else {
        const { importVideoFile } = await import('../../engine/capture/mediaImport');
        project = await importVideoFile(file);
      }
      if (!isFramely && stagedSharedPreset) {
        const { applySharedPresetToProject } = await import('../../engine/presets/presetUrlCodec');
        project = applySharedPresetToProject(project, stagedSharedPreset);
        await saveProject(project);
        setStagedSharedPreset(null);
      }
      setProject(project);
      setView('editor');
      void requestPersistentStorageOnce();
      addToast(
        isFramely ? `Restored .framely archive "${project.title}"` : `Imported "${project.title}"`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setIsImporting(false);
      useProjectStore.getState().endBusyOperation('import');
    }
  };

  const handleDelete = async (project: Project) => {
    await deleteProjectAndMedia(project);
    addToast('Deleted project & updated local IndexedDB media', 'info');
    await refreshProjectsAndStorage();
  };

  const handleRenameProject = async (project: Project, nextTitle: string) => {
    await saveProject({ ...project, title: nextTitle, updatedAt: Date.now() });
    addToast(`Renamed project to "${nextTitle}"`, 'success');
    await refreshProjectsAndStorage();
  };

  const handleDuplicateProject = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    const copy = await duplicateProject(project);
    addToast(`Duplicated "${copy.title}" without copying media blobs`, 'success');
    await refreshProjectsAndStorage();
  };

  const handleTogglePinProject = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    const nextPinned = await toggleProjectPinned(project.id);
    addToast(nextPinned ? `Pinned "${project.title}"` : `Unpinned "${project.title}"`, 'info');
    await refreshProjectsAndStorage();
  };

  const [pendingArchiveProject, setPendingArchiveProject] = useState<Project | null>(null);
  const [isExportingArchive, setIsExportingArchive] = useState(false);

  const performArchiveDownload = async (project: Project) => {
    setIsExportingArchive(true);
    try {
      const { exportFramelyArchive } = await import('../../engine/storage/projectArchive');
      const { blob, filename } = await exportFramelyArchive(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      addToast(`Exported portable archive ${filename}`, 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Archive export failed', 'error');
    } finally {
      setIsExportingArchive(false);
      setPendingArchiveProject(null);
    }
  };

  const handleExportProjectArchive = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    if (projectHasPrivacyOverlays(project)) {
      setPendingArchiveProject(project);
      return;
    }
    await performArchiveDownload(project);
  };

  const handleCleanupOrphans = async () => {
    const res = await cleanupSafeTemporaryStorage();
    await refreshProjectsAndStorage();
    const total = res.orphanedMediaRemoved + res.opfsRemoved;
    addToast(
      total > 0
        ? `Cleaned ${res.orphanedMediaRemoved} orphaned blob(s) and ${res.opfsRemoved} temporary OPFS file(s)`
        : res.skippedLockedOpfs > 0
        ? 'Active export files in another tab were kept safe; no stale cache items found'
        : 'Local IndexedDB & OPFS temporary storage is already clean',
      'info'
    );
  };

  const handleOpenProject = (project: Project) => {
    demoRequest.current?.abort();
    void markProjectOpened(project.id);
    setProject(project);
    setView('editor');
  };

  const handleStartRecording = () => {
    demoRequest.current?.abort();
    setView('recording-setup');
  };

  const handleLaunchDemo = async (initialTab?: InspectorTab) => {
    if (demoRequest.current || isImporting || isRecovering) return;
    const request = new AbortController();
    demoRequest.current = request;
    setIsGeneratingDemo(true);
    try {
      const response = await fetch(SHOWCASE_ARCHIVE, { signal: request.signal });
      if (!response.ok) throw new Error('The release project could not be downloaded.');
      const { importFramelyArchive } = await import('../../engine/storage/projectArchive');
      let demo = await importFramelyArchive(await response.blob(), { demo: true, signal: request.signal });
      if (stagedSharedPreset) {
        const { applySharedPresetToProject } = await import('../../engine/presets/presetUrlCodec');
        demo = applySharedPresetToProject(demo, stagedSharedPreset);
        setStagedSharedPreset(null);
      }
      setProject(demo, { demo: true });
      useProjectStore.getState().setCurrentTimeMs(1950);
      if (initialTab) {
        useProjectStore.getState().setActiveInspectorTab(initialTab);
      }
      setView('editor');
    } catch (err) {
      if (!request.signal.aborted) {
        addToast(err instanceof Error ? err.message : 'Failed to open the release project.', 'error');
      }
    } finally {
      if (demoRequest.current === request) {
        demoRequest.current = null;
        setIsGeneratingDemo(false);
      }
    }
  };

  useEffect(() => {
    if (handledIntentRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const intent = params.get('intent');
    if (!intent) return;
    handledIntentRef.current = true;

    params.delete('intent');
    const remaining = params.toString();
    const nextUrl = window.location.pathname + (remaining ? `?${remaining}` : '') + window.location.hash;
    window.history.replaceState(null, '', nextUrl);

    if (intent === 'record') {
      if (capabilities.canRecordAny) {
        handleStartRecording();
      } else {
        addToast('Screen or camera capture is unavailable in this browser. Try the interactive demo or import a video.', 'info');
      }
      return;
    }

    if (intent === 'webcam') {
      if (capabilities.canRecordCamera) {
        void (async () => {
          const { loadRecordingPreferences, saveRecordingPreferences } = await import(
            '../../engine/capture/recordingPresets'
          );
          const prefs = loadRecordingPreferences('camera');
          saveRecordingPreferences({ ...prefs, workflowMode: 'camera', captureWebcam: true });
          handleStartRecording();
        })();
      } else {
        addToast('Camera recording is unavailable in this browser. You can still import video or open the demo.', 'info');
      }
      return;
    }

    if (intent === 'import') {
      importButtonRef.current?.focus({ preventScroll: true });
      addToast('Select "Import video" or drop an MP4, WebM, MOV, or .framely file to open Studio.', 'info');
      return;
    }

    const demoTabMap: Record<string, InspectorTab | undefined> = {
      demo: undefined,
      'demo-captions': 'captions',
      'demo-audio': 'audio',
      'demo-zoom': 'zoom',
      'demo-camera': 'camera',
      'demo-overlays': 'overlays',
    };
    if (intent in demoTabMap) {
      void handleLaunchDemo(demoTabMap[intent]);
    }
  }, []);

  const handleCopyDesktopLink = () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://framely.works';
    navigator.clipboard
      ?.writeText(shareUrl)
      .then(() => {
        setCopiedDesktopLink(true);
        addToast('Copied desktop studio link to clipboard.', 'success');
        setTimeout(() => setCopiedDesktopLink(false), 2200);
      })
      .catch(() => {
        addToast('Copy ready from your browser address bar.', 'info');
      });
  };


  const isMobileShowcase = isMobileViewport;
  const showCompatBanner =
    !isMobileViewport &&
    !compatDismissed &&
    (!supportsDisplayCapture || !supportsWebCodecs || !supportsMediaRecorder);

  const docsUrl = '/docs/';
  const headerLinks = [
    { label: 'Examples', href: '#examples' },
    { label: 'Recorder', href: '/screen-recorder/' },
    { label: 'Studio', href: '/video-editor/' },
    ...(!isLoading && projects.length ? [{ label: 'Projects (' + projects.length + ')', href: '#local-projects' }] : []),
    { label: 'Docs', href: docsUrl },
  ];
  const toolsMenuItems: MenuItem[] = [
    {
      id: 'cursor-extension',
      label: 'Cursor tracking extension',
      icon: <Puzzle className="size-4" />,
      description: 'Track cursor movement and clicks in browser tabs.',
      onSelect: () => setExtensionModalOpen(true),
    },
    {
      id: 'engine-diagnostics',
      label: 'Engine diagnostics',
      icon: <Activity className="size-4" />,
      description: 'Check browser support, storage, and local processing.',
      onSelect: () => setDiagnosticsOpen(true),
    },
    ...(canInstall ? [{
      id: 'install-pwa',
      label: 'Install desktop app',
      icon: <LaptopMinimal className="size-4" />,
      onSelect: () => { void promptInstall(); },
    }] : []),
    {
      id: 'tools-guide',
      label: 'Tools & workflow guide',
      icon: <Wrench className="size-4" />,
      description: 'Captions, OCR blur, audio cleanup, zooms, and formats.',
      onSelect: () => { window.location.assign('/tools/'); },
    },
  ];
  const headerLink = (link: (typeof headerLinks)[number], mobile: boolean) => (
    <a key={link.href} href={link.href}
      onClick={mobile ? () => {
        setMobileMenuOpen(false);
        if (link.href.startsWith('#')) {
          const destination = document.getElementById(link.href.slice(1));
          destination?.setAttribute('tabindex', '-1');
          destination?.focus({ preventScroll: true });
        } else {
          mobileTriggerRef.current?.focus();
        }
      } : undefined}
      className={(mobile ? 'flex min-h-11 items-center px-3' : 'inline-flex min-h-10 items-center px-2.5')
        + ' rounded-md text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]'}>
      {link.label}
    </a>
  );

  return (
    <div
      className={`min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col ${
        isDraggingOver ? 'ring-2 ring-inset ring-[var(--action-primary)]' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        const file = e.dataTransfer.files[0];
        if (file) void handleImportFile(file);
      }}
    >
      {isDraggingOver && (
        <div className="fixed inset-0 z-40 pointer-events-none bg-[var(--bg-canvas)]/75 flex items-center justify-center">
          <div className="px-6 py-4 rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--action-primary)] text-sm font-medium text-[var(--text-primary)]">
            Drop MP4, WebM, MOV, or .framely file to open in Studio
          </div>
        </div>
      )}

      {/* Header */}
      <header className="h-[68px] border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] sticky top-0 z-30">
        <div className="max-w-[1280px] h-full mx-auto px-5 sm:px-8 lg:px-14 flex items-center justify-between gap-3 lg:gap-6">
          <a
            href="#top"
            className="inline-flex items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded-[var(--radius-xs)]"
          >
            <BrandLockup variant="compact" height={30} theme="dark" />
            <span className="sr-only">Framely</span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex lg:gap-2">
            {headerLinks.map((link) => headerLink(link, false))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            <button type="button" data-testid="nav-support-btn"
              title="Voluntary financial support — Framely is free to use"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setMobileMenuOpen(false);
                setSupportModalOpen(true);
              }}
              className="inline-flex min-h-10 items-center rounded-md px-2.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] cursor-pointer">
              Support
            </button>
            <div className="hidden md:block">
              <DropdownMenu label="Tools" items={toolsMenuItems}
                trigger={({ open, toggle }) => (
                  <Button variant="secondary" size="lg" onClick={toggle} aria-label="Studio tools and companion options"
                    aria-expanded={open} aria-haspopup="menu" className="min-h-10"
                    iconLeft={<Wrench className="size-4" />} iconRight={<ChevronDown className={`size-3.5 motion-safe:transition-transform ${open ? 'rotate-180' : ''}`} />}>
                    Tools
                  </Button>
                )} />
            </div>
            <button ref={mobileTriggerRef} type="button" onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation"
              className="inline-flex size-10 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] md:hidden">
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav id="mobile-navigation" ref={mobileNavRef} aria-label="Mobile navigation"
            className="absolute inset-x-3 top-full mt-1 max-h-[calc(100dvh-5rem)] space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-menu)] md:hidden">
            {headerLinks.map((link) => headerLink(link, true))}
            <section aria-labelledby="mobile-tools-heading" className="mt-1.5 border-t border-[var(--border-subtle)] pt-2">
              <h2 id="mobile-tools-heading" className="px-3 pb-1 text-xs font-medium text-[var(--text-muted)]">Tools</h2>
              {toolsMenuItems.map((item) => (
                <button key={item.id} type="button" disabled={item.disabled}
                  aria-labelledby={`mobile-${item.id}-label`}
                  aria-describedby={item.description ? `mobile-${item.id}-description` : undefined}
                  onClick={() => {
                    mobileTriggerRef.current?.focus({ preventScroll: true });
                    setMobileMenuOpen(false);
                    item.onSelect();
                  }}
                  className="flex min-h-11 w-full items-start gap-2.5 rounded-md px-3 py-2.5 text-left text-sm font-medium text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-interactive)] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] disabled:opacity-45">
                  <span aria-hidden="true" className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-[var(--text-secondary)]">{item.icon}</span>
                  <span className="min-w-0">
                    <span id={`mobile-${item.id}-label`}>{item.label}</span>
                    {item.description && (
                      <span id={`mobile-${item.id}-description`} className="mt-0.5 block text-xs font-normal leading-snug text-[var(--text-secondary)]">{item.description}</span>
                    )}
                  </span>
                </button>
              ))}
            </section>
          </nav>
        )}
      </header>

      <main id="top" className="flex-1 w-full">
        {/* Band 1 — Flagship Product-First Hero (Obsidian) */}
        <section
          aria-labelledby="hero-heading"
          className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 pt-6 sm:pt-10 pb-10 sm:pb-20 space-y-6 sm:space-y-8"
        >
          {!isLoading && projects.length > 0 && (
            <div
              data-testid="returning-user-bar"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="w-4 h-4 text-[var(--text-accent)] shrink-0" />
                <span className="text-[var(--text-muted)] shrink-0">Recent project:</span>
                <span className="font-medium text-[var(--text-primary)] truncate">
                  {projects[0].title}
                </span>
                <span className="hidden sm:inline text-[var(--text-muted)] tabular-nums">
                  {formatDuration(getEditedDurationMs(projects[0].clips))}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <a
                  href="#local-projects"
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4"
                >
                  All projects ({projects.length})
                </a>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenProject(projects[0])}
                >
                  Resume latest
                </Button>
              </div>
            </div>
          )}
          {(showCompatBanner || stagedSharedPreset) && (
            <div className="space-y-3">
              {showCompatBanner && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 flex items-start justify-between gap-3 text-[13px] text-[var(--text-primary)]">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[var(--status-warning-text)] shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-medium">Limited browser media support detected</p>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {!supportsDisplayCapture &&
                          'Screen capture is unavailable in this browser; you can still import existing MP4 or WebM videos. '}
                        {!supportsWebCodecs &&
                          (supportsMediaRecorder
                            ? 'WebCodecs H.264 MP4 export is unavailable here; exports will use WebM fallback. Use desktop Chrome, Edge, or Brave for full support.'
                            : 'Video encoding (WebCodecs and MediaRecorder) is unavailable in this browser; use desktop Chrome, Edge, or Brave to record and export MP4/WebM.')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCompatDismissed(true)}
                    className="p-1.5 rounded-[var(--radius-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    aria-label="Dismiss compatibility notice"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {stagedSharedPreset && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[var(--text-primary)]">
                  <span>
                    Shared Look staged: <strong>{stagedSharedPreset.name}</strong> (applies to your next project)
                  </span>
                  <button
                    type="button"
                    onClick={() => setStagedSharedPreset(null)}
                    className="text-[var(--status-success-text)] hover:text-[var(--text-primary)] text-xs underline underline-offset-4 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid gap-[22px] sm:gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-center lg:gap-6 xl:grid-cols-[minmax(0,446px)_minmax(0,1fr)]">
            <div className="min-w-0">
              <h1
                id="hero-heading"
                className="text-[clamp(1.8125rem,8.75vw,2.5rem)] leading-[1.03] tracking-[-0.055em] font-medium text-[var(--text-primary)] text-balance sm:max-w-[17ch] sm:text-[clamp(2.35rem,4vw,3.75rem)] lg:max-w-none lg:text-[clamp(2.35rem,3.65vw,2.9375rem)]"
              >
                Make every recording worth watching.
              </h1>
              <p className="mt-3 sm:mt-6 max-w-[36ch] text-base sm:text-[17px] leading-relaxed text-[var(--text-secondary)]">
                {supportsDisplayCapture
                  ? 'Record your screen, camera, or voice, edit and polish in Studio, and export MP4 or WebM locally without watermarks.'
                  : capabilities.canRecordCamera
                  ? 'Record your camera or voice, import device screen captures, edit in Studio, and export locally without watermarks.'
                  : 'Try the interactive demo or import a video to cut, zoom, caption, and polish locally in your browser.'}
              </p>
              <div data-testid={isMobileShowcase ? 'mobile-showcase-cta' : undefined} className="mt-4 sm:mt-7 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  {supportsDisplayCapture ? (
                    <Button variant="primary" size="lg" className="min-h-11" onClick={handleStartRecording}>
                      Start recording
                    </Button>
                  ) : capabilities.canRecordCamera ? (
                    <Button
                      variant="primary"
                      size="lg"
                      data-testid="mobile-record-camera-btn"
                      className="min-h-11"
                      onClick={handleStartRecording}
                    >
                      Record camera
                    </Button>
                  ) : capabilities.canRecordMicrophone ? (
                    <Button
                      variant="primary"
                      size="lg"
                      data-testid="mobile-record-audio-btn"
                      className="min-h-11"
                      onClick={handleStartRecording}
                    >
                      Record voice
                    </Button>
                  ) : null}
                  <Button
                    variant={supportsDisplayCapture || capabilities.canRecordAny ? 'secondary' : 'primary'}
                    size="lg"
                    className="min-h-11"
                    loading={isGeneratingDemo}
                    onClick={() => void handleLaunchDemo()}
                  >
                    {isGeneratingDemo ? 'Preparing demo...' : 'Try the demo'}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    ref={importButtonRef}
                    id="import-video-btn"
                    variant="secondary"
                    size="md"
                    className="min-h-11 bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-hover)]"
                    iconLeft={<FolderOpen className="w-4 h-4" />}
                    loading={isImporting}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {isImporting ? 'Importing...' : 'Import video'}
                  </Button>
                  {isMobileShowcase && !supportsDisplayCapture && (
                    <Button
                      variant="ghost"
                      size="lg"
                      data-testid="mobile-copy-link-btn"
                      onClick={handleCopyDesktopLink}
                      iconLeft={copiedDesktopLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    >
                      {copiedDesktopLink ? 'Copied' : 'Copy desktop link'}
                    </Button>
                  )}
                </div>
                <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {supportsDisplayCapture
                    ? 'Free, ad-free, and open source.'
                    : capabilities.canRecordCamera
                    ? 'Record your camera directly here, or record your screen with your device’s built-in screen recorder and import the video into Framely.'
                    : 'Try the demo or import a clip here. Browser capture is unavailable in this environment.'}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*,.framely"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.target.value = '';
                }}
              />
            </div>

            <HeroProof />
          </div>
        </section>

        <ShowcaseGallery onLaunchDemo={() => void handleLaunchDemo()} demoLoading={isGeneratingDemo} />

        {/* Returning-User Local Projects Library (Hidden for First-Time Visitors) */}
        {!isLoading && (projects.length > 0 || orphanedSessions.length > 0 || Boolean(loadError)) && (
          <Suspense fallback={null}>
            <ProjectLibrary
              projects={projects}
              isLoading={isLoading}
              loadError={loadError}
              orphanedSessions={orphanedSessions}
              isRecovering={isRecovering}
              storageInfo={storageInfo}
              storageBreakdown={storageBreakdown}
              supportsDisplayCapture={supportsDisplayCapture}
              onRetryLoad={() => void refreshProjectsAndStorage()}
              onStartRecording={handleStartRecording}
              onImportClick={() => fileInputRef.current?.click()}
              onLaunchDemo={() => void handleLaunchDemo()}
              onOpenProject={handleOpenProject}
              onRenameProject={handleRenameProject}
              onDuplicateProject={handleDuplicateProject}
              onTogglePinProject={handleTogglePinProject}
              onExportArchive={(e, proj) => void handleExportProjectArchive(e, proj)}
              onDeleteProject={handleDelete}
              onRecoverSession={(id) => void handleRecoverSession(id)}
              onDiscardSession={(id) => void handleDiscardSession(id)}
              onCleanupOrphans={() => void handleCleanupOrphans()}
            />
          </Suspense>
        )}

        {/* Band 5 — Privacy & Local-First Section */}
        <section
          id="privacy"
          aria-labelledby="privacy-heading"
          className="scroll-mt-24 bg-[var(--bg-panel)] text-[var(--text-primary)] border-y border-[var(--border-subtle)] py-10 sm:py-20"
        >
          <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-10 lg:gap-14 items-start">
            <div className="lg:col-span-5 space-y-4">
              <h2
                id="privacy-heading"
                className="text-[28px] sm:text-[40px] leading-[1.1] tracking-[-0.024em] font-medium text-[var(--text-primary)]"
              >
                Your work. Your device.
              </h2>
              <p className="text-[16px] leading-[1.6] text-[var(--text-secondary)] max-w-[42ch]">
                Framely processes your recordings on your device, without sending your video to a
                processing server.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => openInfoModal('privacy')}
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-accent)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
                >
                  <span>Privacy &amp; network summary</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <a
                  href="/privacy/"
                  className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4"
                >
                  Full privacy &amp; storage guide
                </a>
              </div>
            </div>

            <dl className="lg:col-span-7 divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[var(--text-primary)]">Local storage &amp; export</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                  Captured tracks stay in browser storage on this device and export straight to files on your
                  computer. Save a portable <code>.framely</code> archive as a backup.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[var(--text-primary)]">Permissions on demand</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                  Screen, camera, and microphone prompts appear only when you explicitly enable a device preview/test or start recording.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[var(--text-primary)]">Optional companions</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                  Browser-tab cursor tracking uses our optional extension; native desktop tracking
                  uses a local loopback bridge when run explicitly.
                </dd>
              </div>
              <div className="py-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                <dt className="text-[14px] font-medium text-[var(--text-primary)]">On-device AI downloads</dt>
                <dd className="sm:col-span-2 text-[14px] leading-[1.55] text-[var(--text-secondary)]">
                  Standard page assets load when visiting the site; optional transcription,
                  background cutout, or Optical Character Recognition (OCR) fetch public weights once on first use.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Band 6 — Final Editorial Call to Action (Obsidian) */}
      </main>

      {/* Mature Editorial Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-10 sm:py-14">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-8 lg:px-14 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-7 sm:gap-10">
            <div className="md:col-span-5 space-y-3">
              <BrandLockup variant="compact" height={28} theme="dark" />
              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)] max-w-[38ch]">
                Free, open-source, local-first screen, camera, and voice recorder with a browser
                video editor.
              </p>
              <button
                type="button"
                data-testid="upload-audit-badge"
                onClick={() => setDiagnosticsOpen(true)}
                title="Runtime audit of fetch, XMLHttpRequest, and sendBeacon payloads in this session — click for diagnostics"
                aria-label={
                  networkAudit.uploadedBytes > 0
                    ? `Local processing (${isOnline ? 'online' : 'offline'}) · ${networkAudit.uploadedBytes} B request payload logged — Engine Status`
                    : `Local processing (${isOnline ? 'online' : 'offline'}) · No video uploads — Engine Status`
                }
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] underline underline-offset-4 cursor-pointer"
              >
                Local processing ({isOnline ? 'online' : 'offline'}) ·{' '}
                {networkAudit.uploadedBytes > 0
                  ? `${networkAudit.uploadedBytes} B request payload logged`
                  : 'No video uploads'}
              </button>
            </div>

            <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8 text-[13px]">
              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Product</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      disabled={!capabilities.canRecordAny}
                      title={
                        capabilities.canRecordAny
                          ? 'Open recording setup'
                          : 'Media recording is unavailable in this browser'
                      }
                      className="hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left"
                    >
                      {supportsDisplayCapture ? 'Recording Studio' : capabilities.canRecordCamera ? 'Camera Studio' : 'Studio'}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => void handleLaunchDemo()}
                      className="hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Interactive Demo
                    </button>
                  </li>
                  <li>
                    <a href="/screen-recorder/" className="hover:text-[var(--text-primary)]">
                      Screen Recorder
                    </a>
                  </li>
                  <li>
                    <a href="/video-editor/" className="hover:text-[var(--text-primary)]">
                      Video Editor
                    </a>
                  </li>
                  <li>
                    <a href="/auto-captions/" className="hover:text-[var(--text-primary)]">
                      Auto Captions
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Use Cases</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <a href="/for-developers/" className="hover:text-[var(--text-primary)]">
                      For Developers
                    </a>
                  </li>
                  <li>
                    <a href="/for-educators/" className="hover:text-[var(--text-primary)]">
                      For Educators
                    </a>
                  </li>
                  <li>
                    <a href="/for-creators/" className="hover:text-[var(--text-primary)]">
                      For Creators
                    </a>
                  </li>
                  <li>
                    <a href="/loom-alternative/" className="hover:text-[var(--text-primary)]">
                      Loom Alternative
                    </a>
                  </li>
                  <li>
                    <a href="/screen-studio-alternative/" className="hover:text-[var(--text-primary)]">
                      Screen Studio Alternative
                    </a>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Documentation</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <a href="/docs/" className="hover:text-[var(--text-primary)]">
                      User guide
                    </a>
                  </li>
                  <li>
                    <a href="/tools/" className="hover:text-[var(--text-primary)]">
                      Tools directory
                    </a>
                  </li>
                  <li>
                    <a href="/compatibility/" className="hover:text-[var(--text-primary)]">
                      Browser compatibility
                    </a>
                  </li>
                  <li>
                    <a href="/privacy/" className="hover:text-[var(--text-primary)]">
                      Privacy &amp; storage
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => openInfoModal('compatibility')}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Quick support check
                    </button>
                  </li>
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="font-medium text-[var(--text-primary)]">Open Source</h3>
                <ul className="space-y-2 text-[var(--text-secondary)]">
                  <li>
                    <a
                      href={SUPPORT_CONFIG.githubRepoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      GitHub repository
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${SUPPORT_CONFIG.githubRepoUrl}/releases`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      Releases
                    </a>
                  </li>
                  <li>
                    <a
                      href={buildGitHubIssueUrl('bug')}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      Report an issue
                    </a>
                  </li>
                  <li>
                    <a
                      href={`${SUPPORT_CONFIG.githubRepoUrl}/blob/main/LICENSE`}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[var(--text-primary)]"
                    >
                      MIT License
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      data-testid="footer-support-btn"
                      onClick={(event) => {
                        event.currentTarget.focus({ preventScroll: true });
                        setSupportModalOpen(true);
                      }}
                      className="hover:text-[var(--text-primary)] cursor-pointer text-left"
                    >
                      Donate / Support Framely
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <span>framely.works · MIT License</span>
            <div className="flex flex-wrap items-center gap-4">
              <a href="https://x.com/framelyworks" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">X</a>
              <a href="https://bsky.app/profile/framely.bsky.social" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">Bluesky</a>
              <a href="https://youtube.com/@framelyworks" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">YouTube</a>
              <a href="https://instagram.com/framelyworks" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">Instagram</a>
              <a href="https://www.threads.com/@framelyworks" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">Threads</a>
              <a href="https://reddit.com/user/framelyworks/" target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)]">Reddit</a>
            </div>
          </div>
        </div>
      </footer>

      {diagnosticsOpen && (
        <Suspense fallback={null}>
          <DiagnosticsModal open={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} />
        </Suspense>
      )}
      {infoModalOpen && (
        <Suspense fallback={null}>
          <ProductInfoModal
            open={infoModalOpen}
            initialTab={infoModalTab}
            onClose={() => setInfoModalOpen(false)}
          />
        </Suspense>
      )}
      {pendingArchiveProject && (
        <Suspense fallback={null}>
          <ArchiveDisclosureDialog
            open={Boolean(pendingArchiveProject)}
            projectTitle={pendingArchiveProject?.title}
            loading={isExportingArchive}
            onCancel={() => setPendingArchiveProject(null)}
            onConfirm={() => {
              if (pendingArchiveProject) void performArchiveDownload(pendingArchiveProject);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
