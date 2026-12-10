import React from 'react';
import { Check } from 'lucide-react';

export function ShortcutKey({
  keys,
  className = '',
}: {
  keys: readonly string[];
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      {keys.map((k, i) => (
        <kbd
          key={`${k}-${i}`}
          className="px-1.5 py-0.5 min-w-[20px] text-center rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] leading-tight"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

export function ColorSwatchPicker({
  label,
  value,
  presets,
  onChange,
}: {
  label?: string;
  value: string;
  presets: readonly string[];
  onChange: (hex: string) => void;
}) {
  return (
    <div className="space-y-2">
      {label && (
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-secondary)]">{label}</span>
          <span className="font-mono tabular-nums text-[var(--text-primary)] uppercase">
            {value}
          </span>
        </div>
      )}
      <div className="flex items-center gap-1.5 flex-wrap">
        {presets.map((hex) => {
          const active = hex.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              onClick={() => onChange(hex)}
              aria-label={`Select color ${hex}`}
              aria-pressed={active}
              className={`w-6 h-6 rounded-[var(--radius-xs)] border flex items-center justify-center transition-transform cursor-pointer ${
                active
                  ? 'border-[var(--brand-white)] ring-2 ring-[var(--action-primary)] scale-105'
                  : 'border-[var(--border-default)] hover:scale-105'
              }`}
              style={{ backgroundColor: hex }}
            >
              {active && <Check className="w-3 h-3 text-white drop-shadow" />}
            </button>
          );
        })}
        <label
          title="Custom color"
          className="h-6 px-2 rounded-[var(--radius-xs)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--border-default)] text-[11px] font-mono text-[var(--text-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label="Custom color picker"
            className="w-3.5 h-3.5 bg-transparent border-0 p-0 cursor-pointer"
          />
          <span>Custom</span>
        </label>
      </div>
    </div>
  );
}

export function PresetThumbnail({
  name,
  subtitle,
  swatchStyle,
  preview,
  selected = false,
  onClick,
}: {
  name: string;
  subtitle?: string;
  swatchStyle: React.CSSProperties;
  preview?: React.ReactNode;
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`p-2 rounded-[var(--radius-sm)] border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
        preview ? 'flex flex-col gap-1.5' : 'flex items-center gap-2.5'
      } ${
        selected
          ? 'bg-[var(--bg-selected)] border-[var(--brand-periwinkle)] text-[var(--text-primary)]'
          : 'bg-[var(--bg-canvas)]/70 hover:bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-default)] text-[var(--text-secondary)]'
      }`}
    >
      {preview ? (
        preview
      ) : (
        <span
          className="w-7 h-7 rounded-[var(--radius-xs)] shrink-0 border border-white/15"
          style={swatchStyle}
        />
      )}
      <span className="min-w-0 w-full">
        <span className="block text-xs font-medium text-[var(--text-primary)] truncate">
          {name}
        </span>
        {subtitle && (
          <span className="block text-[11px] text-[var(--text-muted)] truncate">{subtitle}</span>
        )}
      </span>
    </button>
  );
}
