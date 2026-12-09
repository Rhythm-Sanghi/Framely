import { APP_LABEL } from './appVersion';

/**
 * Centralized voluntary support, donation, and community links for Framely.
 * Single source of truth used across Homepage nav/footer, Editor Help, Support modal,
 * and the Export Complete screen.
 */
export const SUPPORT_CONFIG = {
  supportHeadline: 'Good tools should be accessible to everyone.',
  supportDescription:
    'Framely is free to use. No subscriptions, no watermarks. If it makes your work a little better, consider supporting its development.',
  voluntaryNote:
    'Support is 100% voluntary. Core recording, editing, and MP4/GIF/PNG export work locally with zero paywalls.',
  headline:
    'Framely is free to use. No subscriptions, no watermarks. If it makes your work a little better, consider supporting development.',
  buyMeACoffeeUrl: 'https://buymeacoffee.com/framely',
  upiId: 'rhythmsanghi06@pingpay',
  upiRecipientName: 'RHYTHM SANGHI',
  upiDisplayName: 'RHYTHM SANGHI',
  upiNote: 'Support Framely',
  upiQrImagePath: '/upi-qr.png',
  githubRepoUrl: 'https://github.com/framely-studio/framely',
} as const;

/**
 * Builds an NPCI-standard UPI payment URI aligned with the verified local QR payload
 * (`upi://pay?pa=rhythmsanghi06@pingpay&pn=RHYTHM+SANGHI`).
 */
export function buildUpiPayUri(): string {
  const params = new URLSearchParams({
    pa: SUPPORT_CONFIG.upiId,
    pn: SUPPORT_CONFIG.upiRecipientName,
    tn: SUPPORT_CONFIG.upiNote,
  });
  return `upi://pay?${params.toString()}`;
}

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
