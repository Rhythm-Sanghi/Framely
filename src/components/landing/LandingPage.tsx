import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  FolderOpen,
  AlertTriangle,
  X,
  Copy,
  Check,
  Menu,
  Moon,
  Sun,
  Wrench,
  Puzzle,
  Activity,
  LaptopMinimal,
  LockKeyhole,
  CircleDot,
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
import './homepage.css';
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
  const [choice, setChoice] = useState(() => {
    try { return localStorage.getItem('framely.homeTheme'); } catch { return null; }
  });
  const [system] = useState(() => matchMedia('(prefers-color-scheme: dark)'));
  const prefersDark = useSyncExternalStore(
    (notify) => {
      system.addEventListener('change', notify);
      return () => system.removeEventListener('change', notify);
    },
    () => system.matches,
  );
  const dark = choice === 'dark' || (choice !== 'light' && prefersDark);
  const theme = dark ? 'dark' : 'light';
  useLayoutEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const previous = meta.content;
    meta.content = dark ? '#101014' : '#faf9f6';
    return () => { meta.content = previous; };
  }, [dark]);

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
      importButtonRef.current?.focus();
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
    { label: 'Features', href: '#features' },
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
  const mobileLink = (link: (typeof headerLinks)[number]) => (
    <a key={link.href} href={link.href}
      onClick={() => {
        setMobileMenuOpen(false);
        if (link.href.startsWith('#')) {
          const destination = document.getElementById(link.href.slice(1));
          destination?.setAttribute('tabindex', '-1');
          destination?.focus({ preventScroll: true });
        } else {
          mobileTriggerRef.current?.focus();
        }
      }}
      className="flex min-h-11 items-center px-3 rounded-md text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
      {link.label}
    </a>
  );

  const startButton = capabilities.canRecordAny ? (
    <button className="record-action" onClick={handleStartRecording}
      data-testid={supportsDisplayCapture ? undefined : capabilities.canRecordCamera ? 'mobile-record-camera-btn' : 'mobile-record-audio-btn'}>
      <CircleDot size={17} aria-hidden="true" />
      {supportsDisplayCapture ? 'Start recording' : capabilities.canRecordCamera ? 'Record camera' : 'Record voice'}
    </button>
  ) : (
    <a className="record-action" href="#import-video-btn">Import video</a>
  );

  return (
    <div
      data-theme={theme}
      className={`home-page min-h-screen flex flex-col ${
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

      <header className="home-head">
        <div className="home-width">
          <a href="#top"><BrandLockup height={34} theme={theme} /></a>
          <nav aria-label="Primary navigation">
            <a href="#features">Features</a>
            <button title="Voluntary financial support for Framely" data-testid="nav-support-btn" onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setSupportModalOpen(true);
            }}>Support</button>
          </nav>
          <div className="head-actions" data-testid={isMobileShowcase ? 'mobile-showcase-cta' : undefined}>
            <button className="home-theme" type="button"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => {
                const next = dark ? 'light' : 'dark';
                setChoice(next);
                try { localStorage.setItem('framely.homeTheme', next); } catch { /* Session only */ }
              }}>
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            {startButton}
            <button ref={mobileTriggerRef} type="button" onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation"
              className="inline-flex size-11 items-center justify-center rounded-[var(--radius-sm)] border hover:bg-[var(--panel)] md:hidden">
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav id="mobile-navigation" ref={mobileNavRef} aria-label="Mobile navigation"
            className="text-[var(--text-primary)] absolute inset-x-3 top-full mt-1 max-h-[calc(100dvh-5rem)] space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-menu)] md:hidden">
            {headerLinks.map(mobileLink)}
            <button className="px-3 min-h-11 text-sm" onClick={() => {
              mobileTriggerRef.current?.focus();
              setMobileMenuOpen(false);
              setSupportModalOpen(true);
            }}>Support</button>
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
        <section aria-labelledby="hero-heading" className="home-hero home-width">
          {!isLoading && projects.length > 0 && (
            <div
              data-testid="returning-user-bar"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0 max-w-full">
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

          <h1 id="hero-heading">Great recordings.<br /><span>Even better results.</span></h1>
          <p className="intro">Record, refine and create beautiful videos. <span>Right in your browser.</span></p>
          {!supportsDisplayCapture && (
            <p className="text-sm mt-4">Use your device’s built-in screen recorder and import the video here.</p>
          )}
          <HeroProof />
          <p className="local-note"><LockKeyhole size={15} />Private by design. No downloads required.</p>
          <div className="home-utilities">
            <button disabled={isGeneratingDemo} onClick={() => void handleLaunchDemo()}>
              {isGeneratingDemo ? 'Preparing demo…' : 'Try the demo'}
            </button>
            <button id="import-video-btn" ref={importButtonRef} disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}>
              {isImporting ? 'Importing...' : 'Import video'}
            </button>
            {isMobileShowcase && !supportsDisplayCapture &&
              <button data-testid="mobile-copy-link-btn" onClick={handleCopyDesktopLink}>
                {copiedDesktopLink ? <Check size={16} /> : <Copy size={16} />}
                {copiedDesktopLink ? 'Copied' : 'Copy desktop link'}
              </button>}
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
        </section>

        {/* Returning-User Local Projects Library (Hidden for First-Time Visitors) */}
        {!isLoading && (projects.length > 0 || orphanedSessions.length > 0 || Boolean(loadError)) && (
          <div className="bg-[var(--bg-canvas)] text-[var(--text-primary)] mt-8">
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
          </div>
        )}

        <ShowcaseGallery />
        <section id="privacy" className="home-privacy">
          <LockKeyhole size={34} />
          <h2>Your footage. Your device.</h2>
          <p>Framely edits and exports video in your browser. Your recordings stay on this device.
            Camera and microphone access starts only when you choose to use them.</p>
          <button onClick={() => openInfoModal('privacy')}>How local storage works</button>
          <button onClick={() => openInfoModal('compatibility')}>Browser support</button>
        </section>
        <section className="home-close">
          <h2>Create something great.</h2>
          <a className="record-action w-fit" href={capabilities.canRecordAny ? '/?intent=record' : '/?intent=import'}>
            {capabilities.canRecordAny && <CircleDot size={18} aria-hidden="true" />}
            {capabilities.canRecordAny ? 'Start recording' : 'Import video'}
          </a>
        </section>
      </main>
      <footer className="home-foot home-width">
        <div className="foot-row">
          <BrandLockup height={26} theme={theme} />
          <a href="/privacy/">Privacy</a>
          <a href={SUPPORT_CONFIG.githubRepoUrl + '/blob/main/LICENSE'} title="MIT software license terms">Terms</a>
          <a href={SUPPORT_CONFIG.githubRepoUrl}>GitHub</a>
          <button data-testid="footer-support-btn" onClick={() => setSupportModalOpen(true)}>Donate / Support Framely</button>
        </div>
        <div className="foot-row">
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
            className="text-xs underline underline-offset-4 cursor-pointer"
          >
            Local processing ({isOnline ? 'online' : 'offline'}) ·{' '}
            {networkAudit.uploadedBytes > 0
              ? `${networkAudit.uploadedBytes} B request payload logged`
              : 'No video uploads'}
          </button>
          <div className="tools-button">
            <DropdownMenu label="Tools" items={toolsMenuItems}
              trigger={({ open, toggle }) => (
                <Button variant="secondary" size="lg" onClick={toggle} aria-label="Studio tools and companion options"
                  aria-expanded={open} aria-haspopup="menu" className="min-h-10"
                  iconLeft={<Wrench className="size-4" />} iconRight={<ChevronDown className={`size-3.5 motion-safe:transition-transform ${open ? 'rotate-180' : ''}`} />}>
                  Tools
                </Button>
              )} />
          </div>
        </div>
        <details>
          <summary>More from Framely</summary>
          <nav aria-label="Resources">
            {headerLinks.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}
            <a href="/auto-captions/">Auto Captions</a>
            <a href="/tools/">Tools</a>
            <a href="/compatibility/">Compatibility</a>
            <a href="/for-developers/">For developers</a>
            <a href="/for-educators/">For educators</a>
            <a href="/for-creators/">For creators</a>
            <a href="/loom-alternative/">Loom alternative</a>
            <a href="/screen-studio-alternative/">Screen Studio alternative</a>
            <a href={SUPPORT_CONFIG.githubRepoUrl + '/releases'}>Releases</a>
            <a href={buildGitHubIssueUrl('bug')}>Report an issue</a>
            <a href={SHOWCASE_ARCHIVE} download>Download sample project</a>
            <a href="https://x.com/framelyworks">X</a>
            <a href="https://bsky.app/profile/framely.bsky.social">Bluesky</a>
            <a href="https://youtube.com/@framelyworks">YouTube</a>
            <a href="https://instagram.com/framelyworks">Instagram</a>
            <a href="https://www.threads.com/@framelyworks">Threads</a>
            <a href="https://reddit.com/user/framelyworks/">Reddit</a>
          </nav>
        </details>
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
