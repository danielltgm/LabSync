import type { HexColor } from './theme';

/*
 * Pure inline-SVG builders for Android home-screen widgets (com.caverock.androidsvg).
 * Always emit explicit width, height, viewBox, and hex + *-opacity attributes (never CSS4 rgba)
 * so AndroidSVG renders identically across Android 8–16.
 */

export type PatternKind = 'cincin' | 'titik' | 'garis' | 'grid' | 'polos';

export function patternSvg(
  kind: PatternKind,
  width: number,
  height: number,
  hex: HexColor,
  opacity: number,
): string | null {
  if (kind === 'polos') return null;
  const w = Math.max(120, Math.round(width));
  const h = Math.max(60, Math.round(height));
  const op = opacity.toFixed(2);
  const opSoft = (opacity * 0.65).toFixed(2);

  if (kind === 'cincin') {
    const cx = Math.round(w * 0.88);
    const cy = Math.round(h * 0.88);
    const r1 = Math.round(Math.min(w, h) * 0.38);
    const r2 = Math.round(Math.min(w, h) * 0.72);
    const r3 = Math.round(Math.min(w, h) * 1.08);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <circle cx="${cx}" cy="${cy}" r="${r3}" fill="none" stroke="${hex}" stroke-opacity="${opSoft}" stroke-width="18"/>
      <circle cx="${cx}" cy="${cy}" r="${r2}" fill="none" stroke="${hex}" stroke-opacity="${op}" stroke-width="14"/>
      <circle cx="${cx}" cy="${cy}" r="${r1}" fill="none" stroke="${hex}" stroke-opacity="${op}" stroke-width="9"/>
      <circle cx="${cx}" cy="${cy}" r="5" fill="${hex}" fill-opacity="${op}"/>
    </svg>`;
  }

  if (kind === 'titik') {
    const step = 20;
    const dots: string[] = [];
    for (let y = 12; y < h; y += step) {
      for (let x = 12; x < w; x += step) {
        dots.push(`<circle cx="${x}" cy="${y}" r="2.1" fill="${hex}" fill-opacity="${op}"/>`);
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${dots.join('')}</svg>`;
  }

  if (kind === 'garis') {
    const lines: string[] = [];
    const span = w + h;
    for (let x = -h; x < span; x += 22) {
      lines.push(
        `<line x1="${x}" y1="${h + 10}" x2="${x + h + 10}" y2="-10" stroke="${hex}" stroke-opacity="${op}" stroke-width="7"/>`,
      );
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${lines.join('')}</svg>`;
  }

  // 'grid' (campus lab blueprint grid)
  const grid: string[] = [];
  const step = 24;
  for (let x = step; x < w; x += step) {
    grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="${hex}" stroke-opacity="${opSoft}" stroke-width="1"/>`);
  }
  for (let y = step; y < h; y += step) {
    grid.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${hex}" stroke-opacity="${opSoft}" stroke-width="1"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${grid.join('')}</svg>`;
}

/**
 * Circular radial gauge with 75% attendance threshold marker tick.
 * Uses pure path arcs so stroke-dasharray quirks in older AndroidSVG never occur.
 */
export function radialGaugeSvg({
  percent,
  size,
  ringHex,
  trackHex,
  trackOpacity,
  thresholdHex,
}: {
  percent: number | null;
  size: number;
  ringHex: HexColor;
  trackHex: HexColor;
  trackOpacity: number;
  thresholdHex: HexColor;
}): string {
  const s = Math.round(size);
  const cx = s / 2;
  const cy = s / 2;
  const stroke = Math.max(7, Math.round(s * 0.11));
  const r = cx - stroke / 2 - 2;
  const pct = percent === null ? 0 : Math.max(0, Math.min(100, percent));

  // Arc from 135deg (bottom-left) clockwise by 270deg to 45deg (bottom-right).
  const startAngle = 135;
  const sweep = 270;
  const polar = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return { x: +(cx + rad * Math.cos(a)).toFixed(2), y: +(cy + rad * Math.sin(a)).toFixed(2) };
  };
  const arcPath = (fromDeg: number, spanDeg: number) => {
    const clamped = Math.max(0.5, Math.min(359.5, spanDeg));
    const p0 = polar(fromDeg);
    const p1 = polar(fromDeg + clamped);
    const large = clamped > 180 ? 1 : 0;
    return `M ${p0.x} ${p0.y} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} 1 ${p1.x} ${p1.y}`;
  };

  // 75% threshold marker tick along the 270deg arc.
  const tickAngle = startAngle + sweep * 0.75;
  const tIn = polar(tickAngle, r - stroke * 0.65);
  const tOut = polar(tickAngle, r + stroke * 0.65);

  const trackD = arcPath(startAngle, sweep);
  const fillD = pct > 0 ? arcPath(startAngle, (sweep * pct) / 100) : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    <path d="${trackD}" fill="none" stroke="${trackHex}" stroke-opacity="${trackOpacity.toFixed(2)}" stroke-width="${stroke}" stroke-linecap="round"/>
    ${fillD ? `<path d="${fillD}" fill="none" stroke="${ringHex}" stroke-width="${stroke}" stroke-linecap="round"/>` : ''}
    <line x1="${tIn.x}" y1="${tIn.y}" x2="${tOut.x}" y2="${tOut.y}" stroke="${thresholdHex}" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

/** Smooth pill progress bar with an illuminated endpoint dot. */
export function progressBarSvg({
  percent,
  width,
  height = 8,
  fillHex,
  trackHex,
  trackOpacity,
  dotHex,
}: {
  percent: number;
  width: number;
  height?: number;
  fillHex: HexColor;
  trackHex: HexColor;
  trackOpacity: number;
  dotHex?: HexColor;
}): string {
  const w = Math.max(40, Math.round(width));
  const h = Math.max(6, Math.round(height));
  const r = h / 2;
  const clamped = Math.max(0, Math.min(100, percent));
  const fillW = clamped > 0 ? Math.max(h, Math.round((w * clamped) / 100)) : 0;
  const dotX = Math.max(r, Math.min(w - r, fillW - r));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${trackHex}" fill-opacity="${trackOpacity.toFixed(2)}"/>
    ${fillW > 0 ? `<rect x="0" y="0" width="${fillW}" height="${h}" rx="${r}" ry="${r}" fill="${fillHex}"/>` : ''}
    ${dotHex && clamped > 3 && clamped < 99 ? `<circle cx="${dotX}" cy="${r}" r="${Math.max(2, r - 1.5)}" fill="${dotHex}"/>` : ''}
  </svg>`;
}

export type WidgetIconName =
  | 'scan'
  | 'jadwal'
  | 'presensi'
  | 'izin'
  | 'tagihan'
  | 'peta'
  | 'riwayat'
  | 'kelas'
  | 'clock'
  | 'pin'
  | 'check'
  | 'flame'
  | 'chevronLeft'
  | 'chevronRight'
  | 'sparkle';

const ICON_PATHS: Record<WidgetIconName, string> = {
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/>',
  jadwal: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  presensi: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  izin: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  tagihan: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>',
  peta: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  riwayat: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  kelas: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
};

export function iconSvg(name: WidgetIconName, size: number, color: HexColor, strokeWidth = 2.3): string {
  const s = Math.round(size);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
}
