import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  Flame,
  GraduationCap,
  History,
  MapPin,
  QrCode,
  ScanLine,
  Sparkles,
} from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { Mascot, type MascotMood } from '@/components/app/mascot';
import { Text } from '@/components/ui/text';

import type { WidgetData } from './data';
import type { WidgetName } from './labsync-widgets';
import { DOCK_CATALOG, type WidgetDockAction, type WidgetPrefs } from './prefs';
import { CLASS_GRADIENTS, resolveSurface, statusColors, type ResolvedSurface } from './theme';

export interface LiveWidgetPreviewProps {
  widget: WidgetName;
  data: WidgetData | null;
  prefs: WidgetPrefs;
  mode: 'light' | 'dark';
  width: number;
  height: number;
  now: number;
  sessionOffset: number;
  onStepOffset: (delta: -1 | 1) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}.${pad(d.getMinutes())}`;
};
const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID').replace(/,/g, '.')}`;

const DOCK_ICONS: Record<WidgetDockAction, typeof QrCode> = {
  scan: ScanLine,
  jadwal: Calendar,
  presensi: Check,
  izin: FileText,
  tagihan: CreditCard,
  peta: MapPin,
  riwayat: History,
  kelas: GraduationCap,
};

function PreviewPattern({
  pattern,
  width,
  height,
  hex,
  opacity,
}: {
  pattern: 'cincin' | 'titik' | 'garis' | 'grid' | 'polos';
  width: number;
  height: number;
  hex: string;
  opacity: number;
}) {
  if (pattern === 'polos') return null;
  if (pattern === 'cincin') {
    const cx = width * 0.88;
    const cy = height * 0.88;
    const m = Math.min(width, height);
    return (
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
        <Svg width={width} height={height}>
          <Circle cx={cx} cy={cy} r={m * 1.05} fill="none" stroke={hex} strokeOpacity={opacity * 0.65} strokeWidth={16} />
          <Circle cx={cx} cy={cy} r={m * 0.7} fill="none" stroke={hex} strokeOpacity={opacity} strokeWidth={12} />
          <Circle cx={cx} cy={cy} r={m * 0.36} fill="none" stroke={hex} strokeOpacity={opacity} strokeWidth={8} />
        </Svg>
      </View>
    );
  }
  if (pattern === 'titik') {
    const dots: { x: number; y: number }[] = [];
    for (let y = 12; y < height; y += 20) for (let x = 12; x < width; x += 20) dots.push({ x, y });
    return (
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
        <Svg width={width} height={height}>
          {dots.map((d, i) => (
            <Circle key={i} cx={d.x} cy={d.y} r={2} fill={hex} fillOpacity={opacity} />
          ))}
        </Svg>
      </View>
    );
  }
  if (pattern === 'garis') {
    const xs: number[] = [];
    for (let x = -height; x < width + height; x += 22) xs.push(x);
    return (
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
        <Svg width={width} height={height}>
          {xs.map((x, i) => (
            <Line key={i} x1={x} y1={height + 10} x2={x + height + 10} y2={-10} stroke={hex} strokeOpacity={opacity} strokeWidth={6} />
          ))}
        </Svg>
      </View>
    );
  }
  const cols: number[] = [];
  const rows: number[] = [];
  for (let x = 24; x < width; x += 24) cols.push(x);
  for (let y = 24; y < height; y += 24) rows.push(y);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
      <Svg width={width} height={height}>
        {cols.map((x) => (
          <Line key={`c${x}`} x1={x} y1={0} x2={x} y2={height} stroke={hex} strokeOpacity={opacity * 0.7} strokeWidth={1} />
        ))}
        {rows.map((y) => (
          <Line key={`r${y}`} x1={0} y1={y} x2={width} y2={y} stroke={hex} strokeOpacity={opacity * 0.7} strokeWidth={1} />
        ))}
      </Svg>
    </View>
  );
}

function CardShell({
  surface,
  pattern,
  width,
  height,
  padding = 14,
  children,
}: {
  surface: ResolvedSurface;
  pattern: 'cincin' | 'titik' | 'garis' | 'grid' | 'polos';
  width: number;
  height: number;
  padding?: number;
  children: React.ReactNode;
}) {
  const bg = surface.gradient ? surface.gradient.from : surface.bg;
  return (
    <View
      style={{
        width,
        height,
        borderRadius: surface.radius,
        backgroundColor: bg,
        borderWidth: surface.border ? 1 : 0,
        borderColor: surface.border,
        overflow: 'hidden',
        padding,
        justifyContent: 'space-between',
      }}
    >
      <PreviewPattern pattern={pattern} width={width} height={height} hex={surface.patternHex} opacity={surface.patternOpacity} />
      {children}
    </View>
  );
}

function RadialGaugePreview({
  percent,
  size,
  ringHex,
  trackHex,
  trackOpacity,
  fg,
  muted,
}: {
  percent: number | null;
  size: number;
  ringHex: string;
  trackHex: string;
  trackOpacity: number;
  fg: string;
  muted: string;
}) {
  const cx = size / 2;
  const cy = size / 2;
  const stroke = Math.max(7, Math.round(size * 0.11));
  const r = cx - stroke / 2 - 2;
  const pct = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const polar = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return { x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) };
  };
  const arc = (span: number) => {
    const clamped = Math.max(0.5, Math.min(359.5, span));
    const p0 = polar(135);
    const p1 = polar(135 + clamped);
    return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${clamped > 180 ? 1 : 0} 1 ${p1.x} ${p1.y}`;
  };
  const tIn = polar(135 + 270 * 0.75, r - stroke * 0.65);
  const tOut = polar(135 + 270 * 0.75, r + stroke * 0.65);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Path d={arc(270)} fill="none" stroke={trackHex} strokeOpacity={trackOpacity} strokeWidth={stroke} strokeLinecap="round" />
        {pct > 0 && <Path d={arc((270 * pct) / 100)} fill="none" stroke={ringHex} strokeWidth={stroke} strokeLinecap="round" />}
        <Line x1={tIn.x} y1={tIn.y} x2={tOut.x} y2={tOut.y} stroke={fg} strokeOpacity={0.55} strokeWidth={2} strokeLinecap="round" />
      </Svg>
      <Text className="font-display font-extrabold" style={{ fontSize: 24, lineHeight: 26, color: fg }}>
        {percent === null ? '–' : `${percent}%`}
      </Text>
      <Text className="font-mono font-bold" style={{ fontSize: 9, color: muted }}>
        {percent === null ? 'kosong' : percent < 75 ? '< 75%' : percent < 80 ? 'batas' : 'aman'}
      </Text>
    </View>
  );
}

/** Faithful React Native preview for Web and iOS (Android uses native WidgetPreview in preview.android.tsx). */
export function LiveWidgetPreview({
  widget,
  data,
  prefs,
  mode,
  width,
  height,
  now,
  sessionOffset,
  onStepOffset,
}: LiveWidgetPreviewProps) {
  const list = data?.sessions.filter((s) => s.endsAt > now) ?? [];
  const activeIdx = list.length ? ((sessionOffset % list.length) + list.length) % list.length : 0;
  const s = list[activeIdx] ?? null;
  const live = !!s && (s.status === 'DIBUKA' || (now >= s.startsAt && now < s.endsAt));

  if (widget === 'LabSyncNext') {
    const surface = resolveSurface(prefs, mode, { kind: 'next', live, classColor: s?.themeColor });
    const pattern = prefs.pattern === 'auto' ? (s ? s.themePattern : 'cincin') : prefs.pattern;
    const tall = height >= 205;
    const mood: MascotMood = !s ? 'waiting' : live ? (s.role === 'ASISTEN' ? 'clipboard' : s.checkedIn ? 'happy' : 'scan') : 'determined';

    return (
      <CardShell surface={surface} pattern={pattern} width={width} height={height}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ backgroundColor: live ? '#1B1B1B' : surface.chipBg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: live ? '#A6E4EF' : surface.accent }} />
              <Text className="font-mono font-bold" style={{ fontSize: 10, color: live ? '#F8F5EE' : surface.chipFg }}>
                {s ? (live ? 'LIVE' : 'SEGERA') : 'LABSYNC'}
              </Text>
            </View>
            {s?.label ? (
              <View style={{ backgroundColor: surface.chipBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text className="font-mono font-bold" style={{ fontSize: 10, color: surface.chipFg }}>{s.label}</Text>
              </View>
            ) : null}
          </View>
          {prefs.nextShowPager && list.length > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: surface.chipBg, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 3 }}>
              <Pressable onPress={() => onStepOffset(-1)} hitSlop={8}>
                <ChevronLeft size={12} color={surface.chipFg} strokeWidth={2.6} />
              </Pressable>
              <Text className="font-mono font-bold" style={{ fontSize: 10, color: surface.chipFg }}>
                {activeIdx + 1}/{list.length}
              </Text>
              <Pressable onPress={() => onStepOffset(1)} hitSlop={8}>
                <ChevronRight size={12} color={surface.chipFg} strokeWidth={2.6} />
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text className="font-display font-extrabold uppercase" style={{ fontSize: 22, lineHeight: 24, color: surface.fg }} numberOfLines={1}>
              {s ? (prefs.nextTitle === 'topic' ? s.topic : s.course) : 'Tidak ada praktikum'}
            </Text>
            <Text style={{ fontSize: 12, color: surface.muted }} numberOfLines={1}>
              {s ? (prefs.nextTitle === 'topic' ? `${s.course} · P${s.meetingNo}` : `P${s.meetingNo} · ${s.topic}`) : 'Jadwal muncul otomatis di sini.'}
            </Text>
            {s && prefs.nextShowProgress && live ? (
              <View style={{ height: 6, borderRadius: 999, backgroundColor: surface.innerBg, marginTop: 4, overflow: 'hidden' }}>
                <View style={{ width: '58%', height: '100%', borderRadius: 999, backgroundColor: surface.accent }} />
              </View>
            ) : null}
          </View>
          {prefs.showMascot && <Mascot mood={mood} size={58} float={false} />}
        </View>

        {s ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Clock size={11} color={surface.fg} />
                <Text className="font-mono font-bold" style={{ fontSize: 11, color: surface.fg }}>
                  {hhmm(s.startsAt)}–{hhmm(s.endsAt)}
                </Text>
                <Text style={{ fontSize: 11, color: surface.muted }}>·</Text>
                <MapPin size={11} color={surface.fg} />
                <Text className="font-semibold" style={{ fontSize: 11, color: surface.fg }} numberOfLines={1}>
                  {s.room}
                </Text>
              </View>
              <Text style={{ fontSize: 11, color: surface.muted }}>
                {s.checkedIn ? 'Sudah presensi' : live ? `Berakhir ${hhmm(s.endsAt)}` : `Mulai ${hhmm(s.startsAt)}`}
              </Text>
            </View>
            {prefs.nextShowAction && (
              <View style={{ backgroundColor: surface.ctaBg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <ScanLine size={12} color={surface.ctaFg} />
                <Text className="font-bold" style={{ fontSize: 12, color: surface.ctaFg }}>
                  {live && s.status === 'DIBUKA' ? (s.role === 'ASISTEN' ? 'QR' : 'Presensi') : 'Detail'}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {tall && list.length > 1 && (
          <View style={{ backgroundColor: surface.innerBg, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 7, gap: 4 }}>
            <Text className="font-mono font-bold" style={{ fontSize: 9, color: surface.muted }}>BERIKUTNYA LAGI</Text>
            {list
              .filter((item) => item.id !== s?.id)
              .slice(0, 2)
              .map((item) => (
                <View key={item.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
                  <Text className="font-semibold" style={{ fontSize: 11, color: surface.fg, flex: 1 }} numberOfLines={1}>
                    {item.course} · P{item.meetingNo}
                  </Text>
                  <Text className="font-mono" style={{ fontSize: 10, color: surface.muted }}>{hhmm(item.startsAt)}</Text>
                </View>
              ))}
          </View>
        )}
      </CardShell>
    );
  }

  if (widget === 'LabSyncSummary') {
    const surface = resolveSurface(prefs, mode, { kind: 'summary' });
    const pattern = prefs.pattern === 'auto' ? 'cincin' : prefs.pattern;
    const rate = data?.rate ?? null;
    const st = statusColors(rate);
    const owes = (data?.fines.count ?? 0) > 0;
    const isWide = width >= 245;
    const mood: MascotMood = rate === null ? 'front' : rate < 75 || owes ? 'oops' : rate >= 85 ? 'success' : 'happy';

    const slot =
      prefs.summarySlot === 'breakdown' ? (
        <View style={{ backgroundColor: surface.innerBg, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 6, flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text className="font-mono font-bold" style={{ fontSize: 10, color: '#4CC38A' }}>H:{data?.tally.hadir ?? 0}</Text>
          <Text className="font-mono font-bold" style={{ fontSize: 10, color: '#F5C443' }}>T:{data?.tally.terlambat ?? 0}</Text>
          <Text className="font-mono font-bold" style={{ fontSize: 10, color: '#6FCFE2' }}>I:{data?.tally.izin ?? 0}</Text>
          <Text className="font-mono font-bold" style={{ fontSize: 10, color: '#F46143' }}>A:{data?.tally.alpha ?? 0}</Text>
        </View>
      ) : prefs.summarySlot === 'lowest' && data?.perClass[0] ? (
        <View style={{ backgroundColor: surface.innerBg, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
          <Text className="font-semibold" style={{ fontSize: 11, color: surface.fg, flex: 1 }} numberOfLines={1}>{data.perClass[0].course}</Text>
          <Text className="font-mono font-bold" style={{ fontSize: 11, color: data.perClass[0].rate < 75 ? '#F46143' : surface.accent }}>{data.perClass[0].rate}%</Text>
        </View>
      ) : prefs.summarySlot === 'streak' ? (
        <View style={{ backgroundColor: surface.innerBg, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
          <Flame size={12} color="#F5C443" />
          <Text className="font-semibold" style={{ fontSize: 11, color: surface.fg }}>
            {(data?.streak ?? 0) > 0 ? `${data?.streak}× beruntun` : 'Mulai streak'}
          </Text>
        </View>
      ) : (
        <View style={{ backgroundColor: owes ? '#F46143' : surface.innerBg, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
          {owes ? <CreditCard size={12} color="#1B1B1B" /> : <Check size={12} color="#4CC38A" />}
          <Text className="font-bold" style={{ fontSize: 11, color: owes ? '#1B1B1B' : surface.fg }} numberOfLines={1}>
            {owes ? rupiah(data?.fines.total ?? 0) : 'Bebas denda'}
          </Text>
        </View>
      );

    const gauge =
      prefs.summaryGauge === 'ring' ? (
        <RadialGaugePreview
          percent={rate}
          size={isWide ? 90 : 80}
          ringHex={st.ring}
          trackHex={surface.trackHex}
          trackOpacity={surface.trackOpacity}
          fg={surface.fg}
          muted={surface.muted}
        />
      ) : (
        <View style={{ width: '100%', gap: 4 }}>
          <Text className="font-display font-extrabold" style={{ fontSize: 36, lineHeight: 38, color: st.ring }}>
            {rate === null ? '–' : `${rate}%`}
          </Text>
          <View style={{ height: 6, borderRadius: 999, backgroundColor: surface.innerBg, overflow: 'hidden' }}>
            <View style={{ width: `${rate ?? 0}%`, height: '100%', borderRadius: 999, backgroundColor: st.ring }} />
          </View>
          <Text style={{ fontSize: 11, color: surface.muted }}>{st.label}</Text>
        </View>
      );

    if (isWide) {
      return (
        <CardShell surface={surface} pattern={pattern} width={width} height={height} padding={14}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text className="font-mono font-bold" style={{ fontSize: 10, color: surface.muted }}>KEHADIRAN & STATUS</Text>
            {prefs.showMascot && <Mascot mood={mood} size={26} float={false} />}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, marginTop: 6 }}>
            <View style={{ alignItems: 'center', justifyContent: 'center' }}>{gauge}</View>
            <View style={{ flex: 1, justifyContent: 'space-between', height: '100%', gap: 6 }}>
              <View style={{ backgroundColor: surface.innerBg, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7, gap: 4 }}>
                {(data?.perClass ?? []).slice(0, 3).map((cls, idx) => (
                  <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: CLASS_GRADIENTS[cls.color].from }} />
                    <Text className="font-semibold" style={{ fontSize: 11, color: surface.fg, flex: 1 }} numberOfLines={1}>{cls.course}</Text>
                    <Text className="font-mono font-bold" style={{ fontSize: 11, color: cls.rate < 75 ? '#F46143' : surface.fg }}>{cls.rate}%</Text>
                  </View>
                ))}
              </View>
              {slot}
            </View>
          </View>
        </CardShell>
      );
    }

    return (
      <CardShell surface={surface} pattern={pattern} width={width} height={height} padding={12}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text className="font-mono font-bold" style={{ fontSize: 10, color: surface.muted }}>KEHADIRAN</Text>
          {prefs.showMascot ? <Mascot mood={mood} size={24} float={false} /> : <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: st.ring }} />}
        </View>
        <View style={{ alignItems: 'center', justifyContent: 'center' }}>{gauge}</View>
        {slot}
      </CardShell>
    );
  }

  // LabSyncQuick (4x1 dock)
  const surface = resolveSurface(prefs, mode, { kind: 'quick', live, classColor: s?.themeColor });
  const pattern = prefs.pattern === 'auto' ? 'titik' : prefs.pattern;
  return (
    <CardShell surface={surface} pattern={pattern} width={width} height={height} padding={10}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
        <View
          style={{
            backgroundColor: live ? '#F46143' : surface.innerBg,
            borderRadius: 16,
            paddingHorizontal: 9,
            height: '100%',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >
          {prefs.showMascot ? (
            <Mascot mood={live ? 'scan' : 'front'} size={26} float={false} />
          ) : (
            <Sparkles size={16} color={live ? '#1B1B1B' : surface.accent} />
          )}
          <Text className="font-mono font-bold" style={{ fontSize: 9, color: live ? '#1B1B1B' : surface.fg }}>
            {live ? 'LIVE' : 'LAB'}
          </Text>
        </View>
        {prefs.dockActions.map((key) => {
          const item = DOCK_CATALOG[key];
          const Glyph = DOCK_ICONS[key];
          return (
            <View
              key={key}
              style={{
                flex: 1,
                height: '100%',
                backgroundColor: surface.innerBg,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
              }}
            >
              <View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: item.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Glyph size={13} color={item.fg} strokeWidth={2.4} />
              </View>
              <Text className="font-bold" style={{ fontSize: 10, color: surface.fg }} numberOfLines={1}>
                {item.short}
              </Text>
            </View>
          );
        })}
      </View>
    </CardShell>
  );
}
