import React from 'react';
import {
  BRAND_COLORS,
  BRAND_FAVICON_COMPOUND,
  BRAND_LOCKUP_SPECS,
  BRAND_MASTER_COMPOUND,
  BRAND_WORDMARK_COMPOUND,
  type BrandLockupVariant,
  type BrandThemeMode,
} from './tokens';

export interface BrandLockupProps {
  variant?: BrandLockupVariant;
  height?: number;
  theme?: BrandThemeMode;
  className?: string;
  label?: string;
}

const THEME_FILLS: Record<BrandThemeMode, { symbol: string; wordmark: string }> = {
  dark: { symbol: BRAND_COLORS.periwinkle, wordmark: BRAND_COLORS.porcelain },
  light: { symbol: BRAND_COLORS.periwinkle, wordmark: BRAND_COLORS.obsidian },
  'mono-white': { symbol: BRAND_COLORS.pureWhite, wordmark: BRAND_COLORS.pureWhite },
  'mono-obsidian': { symbol: BRAND_COLORS.obsidian, wordmark: BRAND_COLORS.obsidian },
};

export const BrandLockup: React.FC<BrandLockupProps> = ({
  variant = 'compact',
  height = 32,
  theme = 'dark',
  className,
  label = 'Framely',
}) => {
  const spec = BRAND_LOCKUP_SPECS[variant];
  const width = (height * spec.width) / spec.height;
  const fills = THEME_FILLS[theme];
  const useFavicon = height <= 24;
  const symbolPath = useFavicon ? BRAND_FAVICON_COMPOUND : BRAND_MASTER_COMPOUND;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${spec.width} ${spec.height}`}
      width={width}
      height={height}
      fill="none"
      className={className}
      role="img"
      aria-label={label}
    >
      <g transform={spec.symbolTransform}>
        <path d={symbolPath} fill={fills.symbol} />
      </g>
      <g transform={spec.wordmarkTransform}>
        <path d={BRAND_WORDMARK_COMPOUND} fill={fills.wordmark} fillRule="nonzero" />
      </g>
    </svg>
  );
};
