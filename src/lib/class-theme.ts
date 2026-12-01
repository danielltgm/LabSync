import type { ClassGroup, ClassTheme, ThemeColor, ThemeIcon, ThemePattern } from '@/data/types';

/*
 * Class themes (no UI imports: the server validates themes with this too): a small curated set so every class stays readable and on-brand in light and dark.
 * Colours are the app's bright accents plus two extra; each carries the text colour that reads on it.
 */

/** `fgClass` is the matching text class (class names must be literal for the style compiler). */
export const THEME_COLORS: Record<ThemeColor, { label: string; bg: string; fg: string; fgClass: string; dark: boolean }> = {
  violet: { label: 'Ungu', bg: '#6B66F0', fg: '#FFFFFF', fgClass: 'text-white', dark: true },
  coral: { label: 'Koral', bg: '#F2684D', fg: '#1B1B1B', fgClass: 'text-on-bright', dark: false },
  mustard: { label: 'Mustard', bg: '#F5C443', fg: '#1B1B1B', fgClass: 'text-on-bright', dark: false },
  aqua: { label: 'Aqua', bg: '#A6E4EF', fg: '#1B1B1B', fgClass: 'text-on-bright', dark: false },
  sage: { label: 'Sage', bg: '#9CC4AE', fg: '#1B1B1B', fgClass: 'text-on-bright', dark: false },
  rose: { label: 'Mawar', bg: '#F4A6C0', fg: '#1B1B1B', fgClass: 'text-on-bright', dark: false },
  forest: { label: 'Hutan', bg: '#2F7D5B', fg: '#FFFFFF', fgClass: 'text-white', dark: true },
  ink: { label: 'Tinta', bg: '#1E1E1E', fg: '#F6F2E9', fgClass: 'text-ink-foreground', dark: true },
};

/** Icon names and labels; the glyphs live in src/components/app/class-theme.tsx (this file is shared with the server). */
export const THEME_ICONS: Record<ThemeIcon, { label: string }> = {
  flask: { label: 'Lab' },
  code: { label: 'Kode' },
  cpu: { label: 'Hardware' },
  database: { label: 'Data' },
  network: { label: 'Jaringan' },
  smartphone: { label: 'Mobile' },
  globe: { label: 'Web' },
  brain: { label: 'AI' },
  bot: { label: 'Robotik' },
  terminal: { label: 'Sistem' },
  palette: { label: 'Desain' },
  shield: { label: 'Aman' },
};

export const THEME_PATTERNS: { value: ThemePattern; label: string }[] = [
  { value: 'cincin', label: 'Cincin' },
  { value: 'titik', label: 'Titik' },
  { value: 'garis', label: 'Garis' },
  { value: 'polos', label: 'Polos' },
];

export const DEFAULT_THEME: ClassTheme = { color: 'violet', icon: 'flask', pattern: 'cincin' };

const isColor = (v: unknown): v is ThemeColor => typeof v === 'string' && v in THEME_COLORS;
const isIcon = (v: unknown): v is ThemeIcon => typeof v === 'string' && v in THEME_ICONS;
const isPattern = (v: unknown): v is ThemePattern => THEME_PATTERNS.some((p) => p.value === v);

/** A class's theme with every field valid (unknown values fall back to the default). */
export function themeOf(cls: Pick<ClassGroup, 'theme'> | undefined | null): ClassTheme {
  const t = cls?.theme;
  if (!t) return DEFAULT_THEME;
  return {
    color: isColor(t.color) ? t.color : DEFAULT_THEME.color,
    icon: isIcon(t.icon) ? t.icon : DEFAULT_THEME.icon,
    pattern: isPattern(t.pattern) ? t.pattern : DEFAULT_THEME.pattern,
    ...(t.coverAt ? { coverAt: t.coverAt } : {}),
  };
}

/** Validates a theme from untrusted input (the server action). */
export function cleanTheme(t: unknown): Omit<ClassTheme, 'coverAt'> | null {
  if (!t || typeof t !== 'object') return null;
  const { color, icon, pattern } = t as Record<string, unknown>;
  if (!isColor(color) || !isIcon(icon) || !isPattern(pattern)) return null;
  return { color, icon, pattern };
}

/** Cover photos: JPEG/PNG/WebP data URIs, small enough for one Firestore document. */
export const MAX_COVER_CHARS = 600_000;
export const isCoverDataUrl = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_COVER_CHARS && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
