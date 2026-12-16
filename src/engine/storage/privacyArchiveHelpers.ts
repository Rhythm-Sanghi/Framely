import type { Project } from '../../types/project';

export const UNREDACTED_ARCHIVE_WARNING =
  'This editable project archive contains original, unredacted source media. Share a rendered video instead if you need to hide sensitive information.';

export function projectHasPrivacyOverlays(project: Project | null | undefined): boolean {
  if (!project) return false;
  return (project.annotations ?? []).some(
    (a) => a.type === 'privacy-solid' || a.type === 'privacy-blur' || a.type === 'privacy-mosaic'
  );
}
