import React from 'react';
import {
  BRAND_COLORS,
  BRAND_WORDMARK_COMPOUND,
  BRAND_WORDMARK_HEIGHT,
  BRAND_WORDMARK_VIEWBOX,
  BRAND_WORDMARK_WIDTH,
} from './tokens';

export type BrandWordmarkTone = 'dark' | 'light' | 'currentColor';

export interface BrandWordmarkProps {
  height?: number;
  tone?: BrandWordmarkTone;
  className?: string;
  label?: string;
  'aria-hidden'?: boolean;
}

const TONE_FILL: Record<BrandWordmarkTone, string> = {
  dark: BRAND_COLORS.porcelain,
  light: BRAND_COLORS.obsidian,
  currentColor: 'currentColor',
};

export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  height = 20,
  tone = 'dark',
  className,
  label = 'Framely',
  'aria-hidden': ariaHidden,
}) => {
  const width = (height * BRAND_WORDMARK_WIDTH) / BRAND_WORDMARK_HEIGHT;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={BRAND_WORDMARK_VIEWBOX}
      width={width}
      height={height}
      fill="none"
      className={className}
      role={ariaHidden ? undefined : 'img'}
      aria-label={ariaHidden ? undefined : label}
      aria-hidden={ariaHidden || undefined}
    >
      <path d={BRAND_WORDMARK_COMPOUND} fill={TONE_FILL[tone]} fillRule="nonzero" />
    </svg>
  );
};
