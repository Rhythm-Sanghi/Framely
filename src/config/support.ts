import { APP_LABEL } from './appVersion';

/**
 * Centralized support & donation links shown on the Export Complete card.
 * Update these values in one place before deploying to Cloudflare Pages.
 */
export const SUPPORT_CONFIG = {
  headline:
    '100% free, zero servers, zero watermarks. If Framely saved you time, consider supporting development.',
  buyMeACoffeeUrl: 'https://buymeacoffee.com/framely',
  upiId: 'rhythmsanghi06@pingpay',
  upiDisplayName: 'Framely',
  upiNote: 'Chai for Framely',
  githubRepoUrl: 'https://github.com/framely-studio/framely',
} as const;

export function buildGitHubIssueUrl(
  kind: 'bug' | 'feature',
  diagnosticsSummary?: string
): string {
  const title =
    kind === 'bug' ? '[Bug]: ' : '[Feature Request]: ';
  const bodyLines =
    kind === 'bug'
      ? [
          '### What happened?',
          '',
          '### Steps to reproduce',
          '1. ',
          '',
          '### Framely Engine Diagnostics',
          '```json',
          diagnosticsSummary || JSON.stringify({ app: APP_LABEL }),
          '```',
        ]
      : ['### Feature description', '', '### Use case / workflow', ''];

  const params = new URLSearchParams({
    title,
    body: bodyLines.join('\n'),
    labels: kind === 'bug' ? 'bug' : 'enhancement',
  });
  return `${SUPPORT_CONFIG.githubRepoUrl}/issues/new?${params.toString()}`;
}
