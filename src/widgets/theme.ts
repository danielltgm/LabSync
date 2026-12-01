import type { ThemeColor } from '@/data/types';

import type { WidgetPrefs, WidgetRadius, WidgetThemeId } from './prefs';

export type HexColor = `#${string}`;
export type RgbaColor = `rgba(${number}, ${number}, ${number}, ${number})`;
export type ColorProp = HexColor | RgbaColor;
export type GradientOrientation =
  | 'TOP_BOTTOM'
  | 'TR_BL'
  | 'RIGHT_LEFT'
  | 'BR_TL'
  | 'BOTTOM_TOP'
  | 'BL_TR'
  | 'LEFT_RIGHT'
  | 'TL_BR';

export interface WidgetGradient {
  from: ColorProp;
  to: ColorProp;
  orientation: GradientOrientation;
}

export interface ResolvedSurface {
  bg?: ColorProp;
  gradient?: WidgetGradient;
  border?: ColorProp;
  fg: HexColor;
  muted: HexColor;
  chipBg: ColorProp;
  chipFg: HexColor;
  innerBg: ColorProp;
  ctaBg: HexColor;
  ctaFg: HexColor;
  accent: HexColor;
  trackHex: HexColor;
  trackOpacity: number;
  patternHex: HexColor;
  patternOpacity: number;
  isDarkSurface: boolean;
  radius: number;
}

export const WIDGET_FONTS = {
  display: 'BarlowCondensed_800ExtraBold',
  sans: 'SpaceGrotesk_500Medium',
  sansBold: 'SpaceGrotesk_700Bold',
  mono: 'SpaceMono_700Bold',
} as const;

export const WIDGET_THEME_CATALOG: {
  id: WidgetThemeId;
  label: string;
  hint: string;
  swatch: [HexColor, HexColor];
  textOnSwatch: HexColor;
}[] = [
  { id: 'auto-class', label: 'Ikuti kelas', hint: 'Warna berubah otomatis ikut tema kelas & status LIVE', swatch: ['#F46143', '#6B66F0'], textOnSwatch: '#FFFFFF' },
  { id: 'signature', label: 'Klasik', hint: 'Krem hangat & tinta gelap khas LabSync', swatch: ['#F8F5EE', '#1E1E1E'], textOnSwatch: '#1B1B1B' },
  { id: 'ultraviolet', label: 'Ultraviolet', hint: 'Gradasi ungu lab yang bold dan kontras', swatch: ['#6B66F0', '#3F37C9'], textOnSwatch: '#FFFFFF' },
  { id: 'coral', label: 'Koral', hint: 'Oranye-koral energik yang menonjol di home screen', swatch: ['#F46143', '#D63854'], textOnSwatch: '#FFFFFF' },
  { id: 'sage', label: 'Hutan Lab', hint: 'Hijau sage dalam yang tenang dan segar', swatch: ['#2F7D5B', '#184331'], textOnSwatch: '#FFFFFF' },
  { id: 'cyber', label: 'Cyber Ink', hint: 'Gelap futuristik dengan aksen violet & aqua', swatch: ['#1A1B26', '#2D2758'], textOnSwatch: '#FFFFFF' },
  { id: 'mustard', label: 'Mustard Pop', hint: 'Kuning mustard cerah bergaya poster cetak', swatch: ['#F5C443', '#EE8B36'], textOnSwatch: '#1B1B1B' },
  { id: 'aqua', label: 'Aqua Pulse', hint: 'Gradasi cyan ke ungu yang segar', swatch: ['#3FA7C0', '#5E5CE6'], textOnSwatch: '#FFFFFF' },
  { id: 'glass', label: 'Kaca', hint: 'Transparan tembus wallpaper dengan bingkai tipis', swatch: ['#2E323D', '#6B66F0'], textOnSwatch: '#FFFFFF' },
];

export const CLASS_GRADIENTS: Record<
  ThemeColor,
  { from: HexColor; to: HexColor; dark: boolean; accent: HexColor }
> = {
  violet: { from: '#7570F5', to: '#4B45C6', dark: true, accent: '#F5C443' },
  coral: { from: '#F66D50', to: '#D84334', dark: true, accent: '#FFE082' },
  mustard: { from: '#F7CC52', to: '#E6A623', dark: false, accent: '#1E1E1E' },
  aqua: { from: '#B0E9F3', to: '#6BC7DC', dark: false, accent: '#1E1E1E' },
  sage: { from: '#ABD4BC', to: '#72AE8E', dark: false, accent: '#1B1B1B' },
  rose: { from: '#F7B4CA', to: '#E07AA0', dark: false, accent: '#1B1B1B' },
  forest: { from: '#368964', to: '#1D523A', dark: true, accent: '#A6E4EF' },
  ink: { from: '#242429', to: '#141418', dark: true, accent: '#F5C443' },
};

export function resolveRadius(radius: WidgetRadius): number {
  if (radius === 'sharp') return 12;
  if (radius === 'medium') return 18;
  return 26;
}

export function statusColors(rate: number | null): { ring: HexColor; badgeBg: HexColor; badgeFg: HexColor; label: string } {
  if (rate === null) {
    return { ring: '#8A86FF', badgeBg: '#2E2E36', badgeFg: '#F3F0E8', label: 'Belum ikut kelas' };
  }
  if (rate < 75) {
    return { ring: '#F46143', badgeBg: '#F46143', badgeFg: '#1B1B1B', label: 'Di bawah 75%' };
  }
  if (rate < 80) {
    return { ring: '#F5C443', badgeBg: '#F5C443', badgeFg: '#1B1B1B', label: 'Mendekati batas' };
  }
  return { ring: '#4CC38A', badgeBg: '#9FD8B4', badgeFg: '#1B1B1B', label: 'Aman' };
}

function makeRichSurface(
  from: HexColor,
  to: HexColor,
  dark: boolean,
  accent: HexColor,
  radius: number,
): ResolvedSurface {
  if (dark) {
    return {
      gradient: { from, to, orientation: 'TL_BR' },
      border: 'rgba(255, 255, 255, 0.16)',
      fg: '#FFFFFF',
      muted: '#E6E4F0',
      chipBg: 'rgba(0, 0, 0, 0.28)',
      chipFg: '#FFFFFF',
      innerBg: 'rgba(0, 0, 0, 0.22)',
      ctaBg: '#F8F5EE',
      ctaFg: '#1B1B1B',
      accent,
      trackHex: '#FFFFFF',
      trackOpacity: 0.22,
      patternHex: '#FFFFFF',
      patternOpacity: 0.12,
      isDarkSurface: true,
      radius,
    };
  }
  return {
    gradient: { from, to, orientation: 'TL_BR' },
    border: 'rgba(27, 27, 27, 0.12)',
    fg: '#1B1B1B',
    muted: '#383630',
    chipBg: 'rgba(27, 27, 27, 0.12)',
    chipFg: '#1B1B1B',
    innerBg: 'rgba(255, 255, 255, 0.34)',
    ctaBg: '#1B1B1B',
    ctaFg: '#F8F5EE',
    accent,
    trackHex: '#1B1B1B',
    trackOpacity: 0.18,
    patternHex: '#1B1B1B',
    patternOpacity: 0.08,
    isDarkSurface: false,
    radius,
  };
}

export function resolveSurface(
  prefs: WidgetPrefs,
  systemMode: 'light' | 'dark',
  context?: {
    live?: boolean;
    overdue?: boolean;
    classColor?: ThemeColor;
    kind?: 'next' | 'summary' | 'quick';
  },
): ResolvedSurface {
  const effectiveMode = prefs.appearance === 'system' ? systemMode : prefs.appearance;
  const radius = resolveRadius(prefs.radius);
  const kind = context?.kind ?? 'next';

  if (prefs.theme === 'auto-class') {
    if (kind === 'next') {
      if (context?.overdue) {
        return makeRichSurface('#F7CC52', '#E59A24', false, '#1B1B1B', radius);
      }
      if (context?.live) {
        return makeRichSurface('#F5684A', '#D63E32', true, '#FFE082', radius);
      }
      if (context?.classColor) {
        const c = CLASS_GRADIENTS[context.classColor];
        return makeRichSurface(c.from, c.to, c.dark, c.accent, radius);
      }
    }
    // For Summary, Quick, or empty Next in auto-class mode: rich Signature LabSync surface.
    return resolveSignature(effectiveMode, radius);
  }

  switch (prefs.theme) {
    case 'signature':
      return resolveSignature(effectiveMode, radius);
    case 'ultraviolet':
      return makeRichSurface('#7570F5', '#3F37C9', true, '#F5C443', radius);
    case 'coral':
      return makeRichSurface('#F46143', '#CC3352', true, '#FFE082', radius);
    case 'sage':
      return makeRichSurface('#2F7D5B', '#174030', true, '#A6E4EF', radius);
    case 'cyber':
      return makeRichSurface('#191B26', '#2D2659', true, '#A6E4EF', radius);
    case 'mustard':
      return makeRichSurface('#F6C94C', '#ED8D34', false, '#1B1B1B', radius);
    case 'aqua':
      return makeRichSurface('#3FA7C0', '#5E5CE6', true, '#FFE082', radius);
    case 'glass': {
      const alpha = prefs.glassOpacity === 45 ? 0.45 : prefs.glassOpacity === 85 ? 0.84 : 0.65;
      if (effectiveMode === 'light') {
        return {
          bg: `rgba(248, 245, 238, ${alpha})` as RgbaColor,
          border: 'rgba(255, 255, 255, 0.72)',
          fg: '#18181B',
          muted: '#4B4942',
          chipBg: 'rgba(27, 27, 27, 0.1)',
          chipFg: '#18181B',
          innerBg: 'rgba(255, 255, 255, 0.42)',
          ctaBg: '#1B1B1B',
          ctaFg: '#F8F5EE',
          accent: '#6B66F0',
          trackHex: '#1B1B1B',
          trackOpacity: 0.15,
          patternHex: '#1B1B1B',
          patternOpacity: 0.06,
          isDarkSurface: false,
          radius,
        };
      }
      return {
        bg: `rgba(20, 21, 28, ${alpha})` as RgbaColor,
        border: 'rgba(255, 255, 255, 0.22)',
        fg: '#F6F2E9',
        muted: '#C3C0B8',
        chipBg: 'rgba(255, 255, 255, 0.14)',
        chipFg: '#F6F2E9',
        innerBg: 'rgba(255, 255, 255, 0.09)',
        ctaBg: '#F46143',
        ctaFg: '#1B1B1B',
        accent: '#A6E4EF',
        trackHex: '#FFFFFF',
        trackOpacity: 0.2,
        patternHex: '#FFFFFF',
        patternOpacity: 0.08,
        isDarkSurface: true,
        radius,
      };
    }
  }
}

function resolveSignature(mode: 'light' | 'dark', radius: number): ResolvedSurface {
  if (mode === 'light') {
    return {
      gradient: { from: '#FAF7F0', to: '#EAE4D5', orientation: 'TOP_BOTTOM' },
      border: 'rgba(27, 27, 27, 0.1)',
      fg: '#1B1B1B',
      muted: '#615F56',
      chipBg: '#E3DDD0',
      chipFg: '#1B1B1B',
      innerBg: 'rgba(27, 27, 27, 0.05)',
      ctaBg: '#1E1E1E',
      ctaFg: '#F8F5EE',
      accent: '#6B66F0',
      trackHex: '#1B1B1B',
      trackOpacity: 0.12,
      patternHex: '#1B1B1B',
      patternOpacity: 0.06,
      isDarkSurface: false,
      radius,
    };
  }
  return {
    gradient: { from: '#242429', to: '#151519', orientation: 'TOP_BOTTOM' },
    border: 'rgba(255, 255, 255, 0.12)',
    fg: '#F6F2E9',
    muted: '#ABA79E',
    chipBg: 'rgba(255, 255, 255, 0.11)',
    chipFg: '#F6F2E9',
    innerBg: 'rgba(255, 255, 255, 0.06)',
    ctaBg: '#F46143',
    ctaFg: '#1B1B1B',
    accent: '#8A86FF',
    trackHex: '#FFFFFF',
    trackOpacity: 0.16,
    patternHex: '#FFFFFF',
    patternOpacity: 0.07,
    isDarkSurface: true,
    radius,
  };
}
