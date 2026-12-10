import type { SVGProps } from 'react';

export type StudioIconProps = SVGProps<SVGSVGElement> & {
  size?: number;
};

/**
 * Custom Framely domain-specific vector icons calibrated to 1.75px stroke,
 * 24x24 optical viewBox, and rounded caps matching Lucide icons.
 */

export function FramelyPipLayoutIcon({ size = 16, ...rest }: StudioIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <rect x="12.5" y="11.5" width="6" height="5.5" rx="1.25" fill="currentColor" fillOpacity="0.22" />
    </svg>
  );
}

export function FramelySplitScreenIcon({ size = 16, ...rest }: StudioIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  );
}

export function FramelySnapMagnetIcon({ size = 16, ...rest }: StudioIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d="M6 15v-5a6 6 0 1 1 12 0v5" />
      <path d="M6 15h3v4H6z" />
      <path d="M15 15h3v4h-3z" />
    </svg>
  );
}

export function FramelyKeystrokeIcon({ size = 16, ...rest }: StudioIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M7.5 12h2M12 10v4M10 12h4M16.5 12h.01" />
    </svg>
  );
}

export function FramelySpotlightIcon({ size = 16, ...rest }: StudioIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <circle cx="12" cy="12" r="8" strokeDasharray="3 2.5" />
      <circle cx="12" cy="12" r="3.25" />
    </svg>
  );
}
