import { useState } from 'react';
import {
  Download,
  Film,
  Layers,
  MoreHorizontal,
  Play,
  Plus,
  Scissors,
  Settings,
  Video,
} from 'lucide-react';
import { BrandIcon, BrandLockup, BrandSymbol, BrandWordmark } from '../brand';
import {
  Accordion,
  Button,
  Checkbox,
  ContextMenu,
  Dialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  NumberInput,
  Panel,
  Popover,
  Progress,
  RadioGroup,
  SearchInput,
  SectionHeading,
  SegmentedControl,
  Select,
  Separator,
  Skeleton,
  Slider,
  StatusIndicator,
  Switch,
  Tabs,
  TextInput,
  Toast,
  Toolbar,
  Tooltip,
} from '../ui';
import {
  DESIGN_PALETTE,
  ICON_SIZES,
  RADIUS_SCALE,
  SPACING_SCALE,
} from '../../styles/tokens';

const COLOR_SWATCHES = [
  { name: 'Periwinkle (Brand)', hex: DESIGN_PALETTE.brand.periwinkle, ratio: '4.62:1 w/ #FFF' },
  { name: 'Obsidian (Canvas)', hex: DESIGN_PALETTE.surface.canvas, ratio: '18.22:1 w/ #F7F7F5' },
  { name: 'Panel Surface', hex: DESIGN_PALETTE.surface.panel, ratio: '17.15:1 w/ #F7F7F5' },
  { name: 'Elevated Surface', hex: DESIGN_PALETTE.surface.elevated, ratio: '16.01:1 w/ #F7F7F5' },
  { name: 'Graphite (Interactive)', hex: DESIGN_PALETTE.surface.interactive, ratio: '8.30:1 w/ #A8A8B3' },
  { name: 'Porcelain (Primary Text)', hex: DESIGN_PALETTE.text.primary, ratio: '18.22:1 on Canvas' },
  { name: 'Titanium (Secondary)', hex: DESIGN_PALETTE.text.secondary, ratio: '8.30:1 on Canvas' },
  { name: 'Accessible Accent Text', hex: DESIGN_PALETTE.text.accent, ratio: '8.02:1 on Canvas' },
  { name: 'Control Border', hex: DESIGN_PALETTE.border.control, ratio: '>3.0:1 on Panel' },
  { name: 'Recording Danger', hex: DESIGN_PALETTE.action.danger, ratio: '6.29:1 w/ #FFF' },
];

export function DesignSystemPage() {
  const [search, setSearch] = useState('');
  const [textVal, setTextVal] = useState('Product Launch v2');
  const [numVal, setNumVal] = useState('60');
  const [codecVal, setCodecVal] = useState('h264');
  const [checkedA, setCheckedA] = useState(true);
  const [switchA, setSwitchA] = useState(true);
  const [radioVal, setRadioVal] = useState<'snappy' | 'smooth'>('snappy');
  const [sliderVal, setSliderVal] = useState(1.6);
  const [segVal, setSegVal] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [tabVal, setTabVal] = useState<'tokens' | 'controls' | 'signature'>('tokens');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toastVisible, setToastVisible] = useState(true);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Dev Reference Bar */}
      <header className="sticky top-0 z-30 h-14 border-b border-[var(--divider-subtle)] bg-[var(--bg-canvas)]/92 backdrop-blur-md px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <BrandLockup variant="compact" height={28} theme="dark" />
          <Separator orientation="vertical" className="h-5" />
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            Design System Reference (Development Only)
          </span>
        </div>
        <div className="flex items-center gap-3">
          <StatusIndicator tone="info" label="B03-R3.1 Locked" />
          <Button variant="subtle" size="sm" onClick={() => (window.location.href = '/')}>
            Exit to App
          </Button>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-6 sm:px-12 py-12 space-y-16">
        {/* 1. Canonical Brand Assets */}
        <section className="space-y-6">
          <SectionHeading
            eyebrow="01 · Brand Identity (Frozen)"
            title="Canonical B03-R3.1 System"
            description="Master SVG paths, optically widened <=24px favicon geometry, outlined Inter Medium wordmark, and square app icons."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <Panel title="Dark Studio Surface">
              <div className="flex items-center justify-between py-4">
                <BrandLockup variant="standard" height={34} theme="dark" />
                <BrandIcon size={40} tone="obsidian" />
              </div>
            </Panel>
            <Panel title="Porcelain Light Surface">
              <div className="rounded-[var(--radius-md)] bg-[#F7F7F5] p-4 flex items-center justify-between">
                <BrandLockup variant="standard" height={34} theme="light" />
                <BrandSymbol size={32} variant="obsidian" />
              </div>
            </Panel>
            <Panel title="Icon Optical Scaling">
              <div className="flex items-center gap-4 py-3">
                <BrandIcon size={16} tone="periwinkle" />
                <BrandIcon size={24} tone="periwinkle" />
                <BrandIcon size={32} tone="obsidian" />
                <BrandIcon size={48} tone="obsidian" />
                <BrandWordmark height={18} tone="dark" />
              </div>
            </Panel>
          </div>
        </section>

        {/* 2. Colour & Surface Hierarchy */}
        <section className="space-y-6">
          <SectionHeading
            eyebrow="02 · Palette & WCAG Contrast"
            title="Colour System & Surface Elevation"
            description="Canvas (#0C0C0E) -> Panel (#141416) -> Elevated (#1B1B1F) -> Interactive (#242429) with verified WCAG 2.2 AA/AAA contrast ratios."
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {COLOR_SWATCHES.map((s) => (
              <div
                key={s.name}
                className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
              >
                <div className="h-16 border-b border-[var(--divider-subtle)]" style={{ backgroundColor: s.hex }} />
                <div className="p-3 space-y-1">
                  <div className="text-xs font-medium text-[var(--text-primary)]">{s.name}</div>
                  <div className="font-mono text-xs text-[var(--text-secondary)]">{s.hex}</div>
                  <div className="text-xs text-[var(--text-accent)]">{s.ratio}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Local Inter Typography, Spacing & Radius Scales */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Panel title="03 · Local Inter Typography Scale" className="lg:col-span-7">
            <div className="space-y-4">
              <div>
                <div className="text-xs text-[var(--text-muted)]">Display Headline (64px / 600 / -0.03em)</div>
                <div className="text-5xl font-semibold tracking-[-0.03em] leading-[1.05]">
                  Record clearly.
                </div>
              </div>
              <Separator />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-xs text-[var(--text-muted)]">Section Heading (36px / 500)</span>
                  <p className="text-3xl font-medium tracking-[-0.02em]">Studio precision</p>
                </div>
                <div>
                  <span className="text-xs text-[var(--text-muted)]">Workspace Heading (24px / 500)</span>
                  <p className="text-2xl font-medium tracking-[-0.015em]">Interactive Demo</p>
                </div>
                <div>
                  <span className="text-xs text-[var(--text-muted)]">Body Copy (16px / 400)</span>
                  <p className="text-base text-[var(--text-secondary)]">
                    Clean local recording with deterministic frame compositing.
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--text-muted)]">Timecode Mono + Tabular (13px)</span>
                  <p className="font-mono tabular-nums text-[13px] text-[var(--text-primary)]">
                    00:04.850 / 00:12.000 · 60fps
                  </p>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="04 · Spacing, Radius & Icons" className="lg:col-span-5">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Spacing Scale (px)</div>
                <div className="flex flex-wrap gap-1.5">
                  {SPACING_SCALE.map((px) => (
                    <span
                      key={px}
                      className="px-2 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono text-xs tabular-nums text-[var(--text-secondary)]"
                    >
                      {px}
                    </span>
                  ))}
                </div>
              </div>
              <Separator />
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Corner Radius Scale</div>
                <div className="flex flex-wrap items-center gap-3">
                  {Object.entries(RADIUS_SCALE).map(([k, v]) => (
                    <div key={k} className="flex items-center gap-1.5">
                      <span
                        className="w-6 h-6 bg-[var(--bg-interactive)] border border-[var(--border-control)] inline-block"
                        style={{ borderRadius: Math.min(v, 16) }}
                      />
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {k} ({v === 9999 ? 'full' : `${v}px`})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <Separator />
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  Icon Scale ({ICON_SIZES.meta}/{ICON_SIZES.control}/{ICON_SIZES.toolbar}/{ICON_SIZES.prominent}px)
                </div>
                <div className="flex items-center gap-4 text-[var(--text-primary)]">
                  <Video width={ICON_SIZES.meta} height={ICON_SIZES.meta} />
                  <Video width={ICON_SIZES.control} height={ICON_SIZES.control} />
                  <Video width={ICON_SIZES.toolbar} height={ICON_SIZES.toolbar} />
                  <Video width={ICON_SIZES.prominent} height={ICON_SIZES.prominent} />
                </div>
              </div>
            </div>
          </Panel>
        </section>

        {/* 4. Interactive Shared Primitives Showcase */}
        <section className="space-y-6">
          <SectionHeading
            eyebrow="05 · Shared Component Primitives"
            title="Interactive States & Accessibility"
            description="Every control rendered below comes directly from src/components/ui with native keyboard focus, ARIA state, hover, pressed, error, and disabled styling."
          />

          <Tabs
            value={tabVal}
            onChange={setTabVal}
            tabs={[
              { value: 'tokens', label: 'Buttons & Inputs', icon: <Layers className="w-4 h-4" /> },
              { value: 'controls', label: 'Overlays & Feedback', icon: <Settings className="w-4 h-4" /> },
              { value: 'signature', label: 'Optional 64.5° Signature', icon: <Film className="w-4 h-4" /> },
            ]}
          />

          {tabVal === 'tokens' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Panel title="Buttons & Toolbars" className="lg:col-span-6 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" iconLeft={<Download className="w-4 h-4" />}>
                    Primary Action
                  </Button>
                  <Button variant="secondary" iconLeft={<Plus className="w-4 h-4" />}>
                    Secondary
                  </Button>
                  <Button variant="subtle">Subtle</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="danger">Stop Recording</Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" loading>
                    Saving
                  </Button>
                  <Button variant="secondary" size="sm" selected>
                    Selected (16:9)
                  </Button>
                  <Button variant="secondary" size="sm" disabled>
                    Disabled
                  </Button>
                  <Tooltip content="Trim clip at playhead" shortcut="S">
                    <IconButton aria-label="Split clip" variant="secondary">
                      <Scissors className="w-4 h-4" />
                    </IconButton>
                  </Tooltip>
                  <IconButton aria-label="Play preview" variant="primary">
                    <Play className="w-4 h-4" />
                  </IconButton>
                </div>
                <Toolbar className="rounded-[var(--radius-md)] border border-[var(--divider-subtle)]">
                  <SegmentedControl
                    ariaLabel="Aspect ratio"
                    value={segVal}
                    onChange={setSegVal}
                    options={[
                      { value: '16:9', label: '16:9' },
                      { value: '9:16', label: '9:16' },
                      { value: '1:1', label: '1:1' },
                    ]}
                  />
                  <Separator orientation="vertical" className="h-5 mx-1" />
                  <DropdownMenu
                    trigger={({ toggle }) => (
                      <IconButton aria-label="More options" variant="subtle" size="sm" onClick={toggle}>
                        <MoreHorizontal className="w-4 h-4" />
                      </IconButton>
                    )}
                    items={[
                      { id: 'dup', label: 'Duplicate Project', shortcut: '⌘D', onSelect: () => {} },
                      { id: 'del', label: 'Delete Project', shortcut: '⌫', danger: true, onSelect: () => {} },
                    ]}
                  />
                </Toolbar>
              </Panel>

              <Panel title="Inputs & Studio Controls" className="lg:col-span-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <TextInput
                    label="Project Name"
                    value={textVal}
                    onChange={(e) => setTextVal(e.target.value)}
                  />
                  <NumberInput
                    label="Frame Rate"
                    unit="fps"
                    value={numVal}
                    onChange={(e) => setNumVal(e.target.value)}
                  />
                  <SearchInput
                    placeholder="Search commands..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onClear={() => setSearch('')}
                  />
                  <Select
                    label="Video Codec"
                    value={codecVal}
                    onChange={(e) => setCodecVal(e.target.value)}
                  >
                    <option value="h264">H.264 / MP4 (WebCodecs)</option>
                    <option value="webm">VP9 / WebM Fallback</option>
                  </Select>
                  <TextInput
                    label="Validation Error State"
                    defaultValue="invalid/path?"
                    error="Filenames cannot contain control characters."
                    readOnly
                  />
                  <div className="space-y-3 pt-1">
                    <Switch
                      label="Motion Blur Trail"
                      checked={switchA}
                      onChange={setSwitchA}
                    />
                    <Checkbox
                      label="Keep original mic track"
                      checked={checkedA}
                      onChange={setCheckedA}
                    />
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t border-[var(--divider-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Slider
                    label="Spring Zoom Scale"
                    value={sliderVal}
                    min={1}
                    max={3}
                    step={0.1}
                    unit="x"
                    onChange={setSliderVal}
                  />
                  <RadioGroup
                    name="Spring Preset"
                    value={radioVal}
                    onChange={setRadioVal}
                    options={[
                      { value: 'snappy', label: 'Snappy Curve', description: 'Tight overshoot for clicks' },
                      { value: 'smooth', label: 'Smooth Ease', description: 'Gentle studio glide' },
                    ]}
                  />
                </div>
              </Panel>
            </div>
          )}

          {tabVal === 'controls' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Panel title="Dialogs, Popovers & Context Menus" className="lg:col-span-6 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => setDialogOpen(true)}>
                    Open Accessible Dialog
                  </Button>
                  <Popover
                    trigger={({ toggle }) => (
                      <Button variant="secondary" onClick={toggle}>
                        Toggle Popover
                      </Button>
                    )}
                    content={
                      <div className="space-y-1">
                        <p className="text-xs font-medium">Canvas Framing Guide</p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Uses shared elevation tokens cleanly.
                        </p>
                      </div>
                    }
                  />
                </div>
                <ContextMenu
                  items={[
                    { id: 'split', label: 'Split Clip Here', shortcut: 'S', onSelect: () => {} },
                    { id: 'freeze', label: 'Insert Freeze Frame', shortcut: 'F', onSelect: () => {} },
                  ]}
                >
                  <div className="p-4 rounded-[var(--radius-md)] border border-dashed border-[var(--border-control)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]">
                    Right-click inside this box to inspect the custom accessible ContextMenu.
                  </div>
                </ContextMenu>
                <Accordion title="Advanced Encoder Disclosure">
                  Falls back from hardware WebCodecs H.264 to Main/Constrained profiles cleanly.
                </Accordion>
              </Panel>

              <Panel title="Status, Progress, Toasts, Skeleton & Empty/Error States" className="lg:col-span-6 space-y-4">
                <div className="flex flex-wrap gap-2">
                  <StatusIndicator tone="recording" label="REC 00:14" />
                  <StatusIndicator tone="success" label="Saved locally" />
                  <StatusIndicator tone="warning" label="Low storage" />
                  <StatusIndicator tone="error" label="Capture denied" />
                </div>
                <Progress value={68} label="Rendering 60fps MP4 frames" />
                {toastVisible && (
                  <Toast
                    tone="success"
                    message="Exported launch-demo.mp4 locally (0 bytes uploaded)"
                    onDismiss={() => setToastVisible(false)}
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <EmptyState
                    icon={<Film className="w-4 h-4" />}
                    title="No Clips Loaded"
                    description="Start a recording or open the built-in interactive demo."
                    actionLabel="Open Demo"
                    onAction={() => {}}
                  />
                  <ErrorState
                    title="IndexedDB Read Blocked"
                    description="Browser private mode restricted local media storage."
                    onRetry={() => {}}
                  />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </Panel>
            </div>
          )}

          {tabVal === 'signature' && (
            <Panel title="Optional Visual Signature Exploration — 64.5° Diagonal Geometry (Pending Review)">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <div className="h-44 rounded-[var(--radius-media)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] overflow-hidden relative flex items-center justify-center">
                    <div
                      className="absolute inset-0 bg-[var(--brand-periwinkle)]/18"
                      style={{ clipPath: 'polygon(0 0, 56% 0, 26% 100%, 0 100%)' }}
                    />
                    <span className="relative text-xs font-mono text-[var(--text-primary)]">
                      64.5° Editorial Crop Wedge
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Derived directly from the B03-R3.1 diagonal cut for hero promotional media only.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="h-44 rounded-[var(--radius-media)] bg-[#141418] border border-[var(--border-subtle)] overflow-hidden relative flex items-center justify-center">
                    <div
                      className="w-0.5 h-56 bg-[var(--brand-periwinkle)]"
                      style={{ transform: 'rotate(25.5deg)' }}
                    />
                    <span className="ml-6 text-xs font-mono text-[var(--text-secondary)]">
                      Video Title Wipe Axis
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Single diagonal transition seam for product video intro cards.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="h-44 rounded-[var(--radius-media)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-5 flex flex-col justify-between">
                    <BrandSymbol size={24} variant="periwinkle" />
                    <div className="space-y-1">
                      <div className="text-sm font-medium">Restraint Guardrail</div>
                      <p className="text-xs text-[var(--text-muted)]">
                        Never injected into functional editor controls, inputs, or timeline clip blocks.
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Keeps workspace chrome orthogonal and calm while giving brand launch cards a recognizable motif.
                  </p>
                </div>
              </div>
            </Panel>
          )}
        </section>
      </main>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Accessible Studio Dialog"
        description="Manages Escape dismissal, focus restoration, and tokenized elevation."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>
              Confirm
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
          Dialog content renders using Inter 13px primary text and Graphite/Obsidian contrast boundaries.
        </p>
      </Dialog>
    </div>
  );
}
