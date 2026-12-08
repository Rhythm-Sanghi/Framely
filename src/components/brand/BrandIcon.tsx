import React from 'react';
import { BrandSymbol, type BrandSymbolVariant } from './BrandSymbol';
import { BRAND_COLORS } from './tokens';

export interface BrandIconProps {
  size?: number;
  tone?: 'obsidian' | 'graphite' | 'periwinkle';
  symbolVariant?: BrandSymbolVariant;
  className?: string;
  title?: string;
}

export const BrandIcon: React.FC<BrandIconProps> = ({
  size = 32,
  tone = 'obsidian',
  symbolVariant,
  className = '',
  title,
}) => {
  const radius = Math.max(4, Math.round(size * 0.22));
  const markSize = Math.round(size * 0.66);

  const bgColor =
    tone === 'periwinkle'
      ? BRAND_COLORS.periwinkle
      : tone === 'graphite'
        ? BRAND_COLORS.graphite
        : BRAND_COLORS.obsidian;

  const borderColor =
    tone === 'periwinkle'
      ? 'rgba(255, 255, 255, 0.16)'
      : 'rgba(168, 168, 179, 0.18)';

  const effectiveSymbol: BrandSymbolVariant =
    symbolVariant ?? (tone === 'periwinkle' ? 'white' : 'periwinkle');

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: bgColor,
        border: `1px solid ${borderColor}`,
      }}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <BrandSymbol
        size={markSize}
        variant={effectiveSymbol}
        optical={size <= 28 ? 'favicon' : 'master'}
        aria-hidden
      />
    </span>
  );
};
