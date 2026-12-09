import React from 'react';
import {
  BRAND_COLORS,
  BRAND_FAVICON_COMPOUND,
  BRAND_MASTER_COMPOUND,
  BRAND_SYMBOL_VIEWBOX,
} from './tokens';

export type BrandSymbolVariant =
  | 'periwinkle'
  | 'white'
  | 'obsidian'
  | 'porcelain'
  | 'currentColor';

export interface BrandSymbolProps {
  size?: number;
  variant?: BrandSymbolVariant;
  optical?: 'auto' | 'master' | 'favicon';
  className?: string;
  title?: string;
  'aria-hidden'?: boolean;
}

const VARIANT_FILL: Record<BrandSymbolVariant, string> = {
  periwinkle: BRAND_COLORS.periwinkle,
  white: BRAND_COLORS.pureWhite,
  obsidian: BRAND_COLORS.obsidian,
  porcelain: BRAND_COLORS.porcelain,
  currentColor: 'currentColor',
};

export const BrandSymbol: React.FC<BrandSymbolProps> = ({
  size = 24,
  variant = 'periwinkle',
  optical = 'auto',
  className,
  title,
  'aria-hidden': ariaHidden,
}) => {
  const useFavicon = optical === 'favicon' || (optical === 'auto' && size <= 24);
  const pathData = useFavicon ? BRAND_FAVICON_COMPOUND : BRAND_MASTER_COMPOUND;
  const hidden = ariaHidden ?? !title;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={BRAND_SYMBOL_VIEWBOX}
      width={size}
      height={size}
      fill="none"
      className={className}
      role={hidden ? undefined : 'img'}
      aria-label={hidden ? undefined : title}
      aria-hidden={hidden || undefined}
    >
      <path d={pathData} fill={VARIANT_FILL[variant]} />
    </svg>
  );
};
