import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { ChevronDown, RotateCcw, Undo2 } from 'lucide-react';
import {
  getLookThumbnailSourceId,
  renderLookThumbnailDataUrl,
  subscribeToLookThumbnailSource,
} from '../../engine/compositor/lookThumbnailRenderer';
import { findLookRecipe, LOOK_RECIPES, PURPOSE_LOOKS, type LookRecipe } from '../../engine/presets/lookRecipes';
import { useProjectStore } from '../../store/useProjectStore';
import { Button } from '../ui';

function LookCardThumbnail({ recipe, frameKey }: { recipe: LookRecipe; frameKey: string | null }) {
  const project = useProjectStore((s) => s.project);
  const [thumbnail, setThumbnail] = useState('');

  useEffect(() => {
    if (!project || !frameKey?.startsWith(project.media.screenBlobId + ':')) return;
    setThumbnail(renderLookThumbnailDataUrl(project, recipe));
  }, [project, frameKey, recipe]);

  return thumbnail ? (
    <img src={thumbnail} alt="" className="h-12 w-[84px] shrink-0 rounded-md border border-white/10 bg-[var(--bg-stage)] object-contain" />
  ) : (
    <span aria-hidden="true" style={{ background: recipe.swatchCss }}
      className="h-12 w-[84px] shrink-0 rounded-md border border-white/10" />
  );
}

const original = LOOK_RECIPES[0];
const classicLooks = LOOK_RECIPES.filter((recipe) => recipe !== original && !recipe.preserveBackdrop);

export function LookBrowser() {
  const project = useProjectStore((s) => s.project);
  const previewLookId = useProjectStore((s) => s.previewLookId);
  const setPreviewLookId = useProjectStore((s) => s.setPreviewLookId);
  const applyLook = useProjectStore((s) => s.applyLook);
  const removeLook = useProjectStore((s) => s.removeLook);
  const restorePreviousAppearance = useProjectStore((s) => s.restorePreviousAppearance);
  const resetVisualAppearance = useProjectStore((s) => s.resetVisualAppearance);
  const frameKey = useSyncExternalStore(subscribeToLookThumbnailSource, getLookThumbnailSourceId);

  useEffect(() => () => setPreviewLookId(null), [setPreviewLookId]);

  if (!project) return null;
  const applied = project.appliedLook;
  const active = applied ? findLookRecipe(applied.lookId) : null;
  const originalFraming = !applied && project.canvasStyle.paddingPercent === 0
    && project.canvasStyle.deviceFrame === 'none' && !project.canvasStyle.macWindowChrome;

  const handleKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape') {
      setPreviewLookId(null);
      return;
    }
    const options = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
    const index = options.indexOf(event.currentTarget);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    options[(index + step + options.length) % options.length]?.focus();
  };

  const card = (recipe: LookRecipe, featured = false) => {
    const selected = recipe === original ? originalFraming : applied?.lookId === recipe.id;
    return (
      <button key={recipe.id} type="button" data-testid={`look-card-${recipe.id}`}
        role="option" aria-selected={selected} title={recipe.tagline}
        onMouseEnter={() => setPreviewLookId(recipe.id)}
        onFocus={() => setPreviewLookId(recipe.id)}
        onBlur={() => setPreviewLookId(null)}
        onKeyDown={handleKeys}
        onClick={() => applyLook(recipe.id)}
        className={`flex w-full min-h-9 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left font-medium cursor-pointer motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${selected
          ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'}`}>
        {featured && <LookCardThumbnail recipe={recipe} frameKey={frameKey} />}
        <span className="min-w-0">
          <span className="block text-xs text-[var(--text-primary)]">{recipe.shortName}</span>
          {featured && <span className="mt-0.5 block text-[11px] font-normal leading-snug">{recipe.tagline}</span>}
        </span>
      </button>
    );
  };

  return (
    <div data-testid="studio-looks-browser" className="space-y-3" onMouseLeave={() => setPreviewLookId(null)}>
      <div className="min-h-7 flex flex-wrap items-center justify-between gap-1 text-xs">
        {previewLookId ? (
          <>
            <span data-testid="look-preview-banner" className="text-[var(--text-accent)]">
              Previewing {findLookRecipe(previewLookId)?.name}
            </span>
            <button type="button" data-testid="cancel-look-preview-btn"
              onClick={() => setPreviewLookId(null)} className="text-[var(--text-secondary)] underline underline-offset-4">
              Cancel preview
            </button>
          </>
        ) : (
          <>
            <span className="text-[var(--text-secondary)]">{active?.name ?? (originalFraming ? 'Original' : 'Custom framing')}</span>
            {applied && (
              <span data-testid="applied-look-badge" className="rounded bg-[var(--bg-selected)] px-1.5 py-0.5 text-[var(--text-accent)]">
                {applied.customized ? 'Customized' : 'Applied'}
              </span>
            )}
          </>
        )}
      </div>
      <div role="listbox" aria-label="Studio Looks" className="grid gap-2">
        {PURPOSE_LOOKS.map((recipe) => card(recipe, true))}
        {card(original)}
      </div>
      <details className="group rounded-lg border border-[var(--border-subtle)]">
        <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between px-2.5 text-xs text-[var(--text-secondary)] focus-visible:outline-[var(--border-focus)] [&::-webkit-details-marker]:hidden">
          Classic Looks <ChevronDown className="size-3.5 motion-safe:transition-transform group-open:rotate-180" />
        </summary>
        <div role="listbox" aria-label="Classic Looks" className="grid grid-cols-2 gap-1.5 p-2">
          {classicLooks.map((recipe) => card(recipe))}
        </div>
      </details>
      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
        Original removes Look styling. Undo reverses the last edit.
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {applied && (
          <Button variant="subtle" size="sm" data-testid="remove-look-btn"
            onClick={removeLook}>
            Remove Look
          </Button>
        )}
        {applied?.previousAppearance && (
          <Button variant="subtle" size="sm" data-testid="restore-previous-appearance-btn"
            iconLeft={<Undo2 className="size-3.5" />} onClick={restorePreviousAppearance}>
            Restore pre-Look style
          </Button>
        )}
        <Button variant="ghost" size="sm" data-testid="reset-visual-appearance-btn"
          iconLeft={<RotateCcw className="size-3.5" />} onClick={resetVisualAppearance}
          title="Restore default background and framing">
          Reset styling
        </Button>
      </div>
    </div>
  );
}
