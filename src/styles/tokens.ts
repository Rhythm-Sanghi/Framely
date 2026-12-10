/**
 * Framely Signature Studio — Typed Design System Constants & Scale Definitions.
 * Mirrors CSS custom properties in `src/styles/tokens.css`.
 */

import { BRAND_COLORS } from '../components/brand/tokens';

export const DESIGN_PALETTE = {
  brand: BRAND_COLORS,
  surface: {
    canvas: '#0C0C0E',
    stage: '#09090B',
    chrome: '#111114',
    panel: '#151519',
    elevated: '#1D1D22',
    interactive: '#242429',
    hover: '#2C2C34',
    active: '#34343D',
    selected: 'rgba(89, 111, 201, 0.16)',
  },
  text: {
    primary: '#F7F7F5',
    secondary: '#A8A8B3',
    muted: '#848494',
    disabled: '#646470',
    accent: '#8FA2F2',
    onBrand: '#FFFFFF',
  },
  border: {
    divider: 'rgba(255, 255, 255, 0.065)',
    subtle: 'rgba(255, 255, 255, 0.085)',
    default: 'rgba(255, 255, 255, 0.14)',
    control: '#52525E',
    focus: '#8FA2F2',
  },
  action: {
    primary: '#596FC9',
    primaryHover: '#4E62BA',
    primaryPressed: '#4356AC',
    danger: '#BE123C',
    dangerHover: '#9F1239',
  },
  status: {
    recording: '#BE123C',
    recordingDot: '#F43F5E',
    success: '#10B981',
    successText: '#6EE7B7',
    warning: '#F59E0B',
    warningText: '#FCD34D',
    error: '#F43F5E',
    errorText: '#FDA4AF',
    info: '#8FA2F2',
  },
  tracks: {
    videoBg: '#1B1D24',
    audioWave: 'rgba(143, 162, 242, 0.72)',
    zoomBg: 'rgba(89, 111, 201, 0.20)',
    layoutBg: 'rgba(16, 185, 129, 0.14)',
    overlayBg: 'rgba(245, 158, 11, 0.14)',
    playhead: '#F43F5E',
  },
} as const;

export const SPACING_SCALE = [
  2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128, 144,
] as const;

export const RADIUS_SCALE = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  media: 14,
  pill: 9999,
} as const;

export const ICON_SIZES = {
  meta: 14,
  control: 16,
  toolbar: 18,
  prominent: 24,
} as const;

export const MOTION_TIMING = {
  pressMs: 100,
  hoverMs: 140,
  menuMs: 150,
  dialogMs: 200,
  panelMs: 220,
  pageMs: 240,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

export const TYPE_SCALE = {
  marketing: {
    displayDesktop: { size: 'clamp(44px, 5vw, 68px)', lineHeight: '1.05', letterSpacing: '-0.03em', weight: 600 },
    displayMobile: { size: '34px–42px', lineHeight: '1.08', letterSpacing: '-0.025em', weight: 600 },
    sectionHeading: { size: 'clamp(28px, 3vw, 40px)', lineHeight: '1.15', letterSpacing: '-0.02em', weight: 500 },
    featureHeading: { size: '24px–28px', lineHeight: '1.22', letterSpacing: '-0.015em', weight: 500 },
    body: { size: '16px–18px', lineHeight: '1.6', letterSpacing: '0em', weight: 400 },
    supporting: { size: '14px–16px', lineHeight: '1.5', letterSpacing: '0em', weight: 400 },
    meta: { size: '12px', lineHeight: '1.4', letterSpacing: '0.01em', weight: 500 },
  },
  application: {
    workspaceHeading: { size: '20px', lineHeight: '1.25', letterSpacing: '-0.015em', weight: 600 },
    panelHeading: { size: '13px', lineHeight: '1.35', letterSpacing: '-0.005em', weight: 600 },
    controlLabel: { size: '12px–13px', lineHeight: '1.35', letterSpacing: '0em', weight: 500 },
    body: { size: '13px–14px', lineHeight: '1.45', letterSpacing: '0em', weight: 400 },
    meta: { size: '12px', lineHeight: '1.35', letterSpacing: '0em', weight: 400 },
  },
} as const;
