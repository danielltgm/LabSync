'use no memo';
// The widget library calls these components as plain functions, outside React. React Compiler
// would add a memo-cache hook to each, which throws there ("Invalid hook call") and leaves the
// widget blank, so the compiler is off for this file.

import { FlexWidget, ImageWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';

import type { WidgetData, WidgetSession } from './data';
import { DEFAULT_WIDGET_PREFS, DOCK_CATALOG, type WidgetPrefs } from './prefs';
import { iconSvg, patternSvg, progressBarSvg, radialGaugeSvg, type PatternKind, type WidgetIconName } from './svg';
import {
  CLASS_GRADIENTS,
  resolveSurface,
  statusColors,
  WIDGET_FONTS,
  type ColorProp,
  type HexColor,
  type ResolvedSurface,
} from './theme';

/*
 * Android home-screen widgets (react-native-android-widget renders these to an image).
 * Only widget primitives here: no app components, hooks or Firebase.
 */

const MASCOT_ART = {
  hello: require('../../assets/mascot/labi-hello.png'),
  front: require('../../assets/mascot/labi-front.png'),
  happy: require('../../assets/mascot/labi-happy.png'),
  success: require('../../assets/mascot/labi-success.png'),
  waiting: require('../../assets/mascot/labi-waiting.png'),
  oops: require('../../assets/mascot/labi-oops.png'),
  determined: require('../../assets/mascot/labi-determined.png'),
  scan: require('../../assets/mascot/labi-scan.png'),
  clipboard: require('../../assets/mascot/labi-clipboard.png'),
  reading: require('../../assets/mascot/labi-reading.png'),
} as const;

type MascotKey = keyof typeof MASCOT_ART;

export interface WidgetRenderOptions {
  prefs?: WidgetPrefs;
  width?: number;
  height?: number;
  sessionOffset?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}.${pad(d.getMinutes())}`;
};
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID').replace(/,/g, '.')}`;

function upcomingSessions(data: WidgetData | null, now: number): WidgetSession[] {
  return data?.sessions.filter((s) => s.endsAt > now) ?? [];
}

/** The meeting to show: one going on now, else the next one that hasn't ended. */
export function currentSession(data: WidgetData | null, now: number, offset = 0): WidgetSession | null {
  const list = upcomingSessions(data, now);
  if (!list.length) return null;
  const idx = ((offset % list.length) + list.length) % list.length;
  return list[idx] ?? null;
}

function isLiveSession(s: WidgetSession, now: number) {
  return s.status === 'DIBUKA' || (now >= s.startsAt && now < s.endsAt);
}

function dayTag(s: WidgetSession, now: number) {
  if (isLiveSession(s, now)) return 'LIVE';
  const day = (ms: number) => new Date(new Date(ms).toDateString()).getTime();
  const diff = Math.round((day(s.startsAt) - day(now)) / 86_400_000);
  if (diff === 0) return 'HARI INI';
  if (diff === 1) return 'BESOK';
  return `${DAYS[new Date(s.startsAt).getDay()].toUpperCase()} ${new Date(s.startsAt).getDate()}`;
}

function countdownText(s: WidgetSession, now: number) {
  const mins = (ms: number) => Math.max(1, Math.round(ms / 60_000));
  if (isLiveSession(s, now)) {
    const left = Math.max(0, Math.round((s.endsAt - now) / 60_000));
    if (left <= 0) return 'waktu habis';
    if (left < 60) return `sisa ${left} mnt`;
    const h = Math.floor(left / 60);
    const rem = left % 60;
    return rem ? `sisa ${h}j ${rem}m` : `sisa ${h} jam`;
  }
  const m = mins(s.startsAt - now);
  if (m < 60) return `mulai ${m} mnt lagi`;
  if (m < 24 * 60) return `mulai ${Math.floor(m / 60)} jam lagi`;
  return `mulai ${hhmm(s.startsAt)}`;
}

function sessionProgressPct(s: WidgetSession, now: number): number {
  if (s.role === 'ASISTEN' && s.rosterSize && s.rosterSize > 0) {
    return Math.round(((s.checkedInCount ?? 0) / s.rosterSize) * 100);
  }
  const total = Math.max(1, s.endsAt - s.startsAt);
  const elapsed = Math.max(0, Math.min(total, now - s.startsAt));
  return Math.round((elapsed / total) * 100);
}

function resolvePattern(prefs: WidgetPrefs, fallback: PatternKind): PatternKind {
  return prefs.pattern === 'auto' ? fallback : prefs.pattern;
}

function WidgetCard({
  surface,
  pattern,
  uri,
  width,
  height,
  padding = 14,
  children,
}: {
  surface: ResolvedSurface;
  pattern: PatternKind;
  uri: string;
  width: number;
  height: number;
  padding?: number;
  children: unknown;
}) {
  const svg = patternSvg(pattern, width, height, surface.patternHex, surface.patternOpacity);
  return (
    <OverlapWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      style={{
        width: 'match_parent',
        height: 'match_parent',
        borderRadius: surface.radius,
        overflow: 'hidden',
        ...(surface.gradient ? { backgroundGradient: surface.gradient } : { backgroundColor: surface.bg }),
        ...(surface.border ? { borderWidth: 1, borderColor: surface.border } : {}),
      }}
    >
      {svg ? <SvgWidget svg={svg} style={{ width: 'match_parent', height: 'match_parent' }} /> : null}
      <FlexWidget
        style={{
          width: 'match_parent',
          height: 'match_parent',
          padding,
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        {children}
      </FlexWidget>
    </OverlapWidget>
  );
}

function PillBadge({
  text,
  bg,
  fg,
  dotColor,
}: {
  text: string;
  bg: ColorProp;
  fg: HexColor;
  dotColor?: HexColor;
}) {
  return (
    <FlexWidget
      style={{
        backgroundColor: bg,
        borderRadius: 999,
        paddingHorizontal: 9,
        paddingVertical: 4,
        flexDirection: 'row',
        alignItems: 'center',
        flexGap: 5,
      }}
    >
      {dotColor ? <FlexWidget style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: dotColor }} /> : null}
      <TextWidget
        text={text}
        style={{
          fontSize: 10,
          fontWeight: 'bold',
          fontFamily: WIDGET_FONTS.mono,
          color: fg,
          letterSpacing: 0.6,
        }}
        maxLines={1}
      />
    </FlexWidget>
  );
}

/* ============================================================================
 * WIDGET 1: LabSyncNext (4x2 default, auto-expands at 4x3 / 4x4)
 * ========================================================================== */

export function NextSessionWidget({
  data,
  now,
  prefs = DEFAULT_WIDGET_PREFS,
  mode = 'dark',
  width = 320,
  height = 156,
  sessionOffset = 0,
}: {
  data: WidgetData | null;
  now: number;
  prefs?: WidgetPrefs;
  mode?: 'light' | 'dark';
  width?: number;
  height?: number;
  sessionOffset?: number;
}) {
  const list = upcomingSessions(data, now);
  const s = currentSession(data, now, sessionOffset);
  const live = !!s && isLiveSession(s, now);
  const overdue = !!s && s.status === 'DIBUKA' && now >= s.endsAt;

  const surface = resolveSurface(prefs, mode, {
    kind: 'next',
    live,
    overdue,
    classColor: s?.themeColor,
  });
  const pattern = resolvePattern(prefs, s ? s.themePattern : 'cincin');
  const tall = height >= 205;

  if (!data) {
    return (
      <WidgetCard surface={surface} pattern={pattern} uri="labsync://" width={width} height={height}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent' }}>
          <PillBadge text="LABSYNC" bg={surface.chipBg} fg={surface.chipFg} dotColor={surface.accent} />
          <PillBadge text="SIAP" bg={surface.ctaBg} fg={surface.ctaFg} />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 10 }}>
          <FlexWidget style={{ flex: 1, width: 0, flexDirection: 'column', flexGap: 3 }}>
            <TextWidget
              text="MASUK KE LABSYNC"
              style={{ fontSize: 22, fontWeight: 'bold', fontFamily: WIDGET_FONTS.display, color: surface.fg }}
              maxLines={1}
            />
            <TextWidget
              text="Jadwal praktikum & tombol presensi cepat muncul di sini."
              style={{ fontSize: 12, fontFamily: WIDGET_FONTS.sans, color: surface.muted }}
              maxLines={2}
            />
          </FlexWidget>
          {prefs.showMascot ? (
            <ImageWidget image={MASCOT_ART.hello} imageWidth={62} imageHeight={62} resizeMode="contain" />
          ) : null}
        </FlexWidget>
      </WidgetCard>
    );
  }

  if (!s) {
    return (
      <WidgetCard surface={surface} pattern={pattern} uri="labsync://jadwal" width={width} height={height}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent' }}>
          <PillBadge text={`HALO, ${data.name.toUpperCase()}`} bg={surface.chipBg} fg={surface.chipFg} dotColor={surface.accent} />
          {data.rate !== null ? (
            <PillBadge text={`HADIR ${data.rate}%`} bg={surface.chipBg} fg={surface.chipFg} />
          ) : null}
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 10 }}>
          <FlexWidget style={{ flex: 1, width: 0, flexDirection: 'column', flexGap: 2 }}>
            <TextWidget
              text="TIDAK ADA PRAKTIKUM"
              style={{ fontSize: 21, fontWeight: 'bold', fontFamily: WIDGET_FONTS.display, color: surface.fg }}
              maxLines={1}
            />
            <TextWidget
              text="Santai dulu — ketuk untuk cek jadwal atau buka aplikasi."
              style={{ fontSize: 12, fontFamily: WIDGET_FONTS.sans, color: surface.muted }}
              maxLines={2}
            />
          </FlexWidget>
          {prefs.showMascot ? (
            <ImageWidget image={MASCOT_ART.waiting} imageWidth={60} imageHeight={60} resizeMode="contain" />
          ) : null}
        </FlexWidget>
      </WidgetCard>
    );
  }

  const isOpen = s.status === 'DIBUKA';
  const activeIndex = ((sessionOffset % list.length) + list.length) % list.length;
  const tag = dayTag(s, now);
  const cd = countdownText(s, now);

  const action =
    !prefs.nextShowAction
      ? null
      : s.role === 'ASISTEN'
        ? isOpen
          ? { text: 'QR', icon: 'scan' as WidgetIconName, uri: `labsync://qr/${s.id}` }
          : { text: 'Detail', icon: 'jadwal' as WidgetIconName, uri: `labsync://sesi/${s.id}` }
        : isOpen && !s.checkedIn
          ? { text: 'Presensi', icon: 'scan' as WidgetIconName, uri: `labsync://presensi/${s.id}` }
          : s.checkedIn
            ? null
            : { text: 'Detail', icon: 'jadwal' as WidgetIconName, uri: `labsync://sesi/${s.id}` };

  const mascotMood: MascotKey = live
    ? s.role === 'ASISTEN'
      ? 'clipboard'
      : s.checkedIn
        ? 'happy'
        : 'scan'
    : tag === 'HARI INI'
      ? 'determined'
      : 'reading';

  const mainTitle = prefs.nextTitle === 'topic' ? s.topic : s.course;
  const subTitle =
    prefs.nextTitle === 'topic'
      ? `${s.course} · P${s.meetingNo}`
      : `P${s.meetingNo} · ${s.topic}`;

  const showProgress = prefs.nextShowProgress && (live || (s.role === 'ASISTEN' && !!s.rosterSize));
  const pct = sessionProgressPct(s, now);
  const progressBarW = Math.max(120, width - (prefs.showMascot ? 110 : 34));
  const extraSessions = tall ? list.filter((item) => item.id !== s.id).slice(0, 2) : [];

  return (
    <WidgetCard surface={surface} pattern={pattern} uri={`labsync://sesi/${s.id}`} width={width} height={height} padding={14}>
      {/* Top Row: Status badge + Class label + Interactive Pager */}
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 6 }}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 6 }}>
          <PillBadge
            text={live ? `LIVE · ${cd.toUpperCase()}` : tag}
            bg={live ? '#1B1B1B' : surface.chipBg}
            fg={live ? '#F8F5EE' : surface.chipFg}
            dotColor={live ? '#A6E4EF' : surface.accent}
          />
          {s.label ? (
            <PillBadge text={s.role === 'ASISTEN' ? `ASPRAK · ${s.label}` : s.label} bg={surface.chipBg} fg={surface.chipFg} />
          ) : null}
        </FlexWidget>

        {prefs.nextShowPager && list.length > 1 ? (
          <FlexWidget
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: surface.chipBg,
              borderRadius: 999,
              paddingHorizontal: 5,
              paddingVertical: 3,
              flexGap: 4,
            }}
          >
            <FlexWidget
              clickAction="PREV_SESSION"
              style={{ paddingHorizontal: 3, paddingVertical: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <SvgWidget svg={iconSvg('chevronLeft', 12, surface.chipFg, 2.6)} style={{ width: 12, height: 12 }} />
            </FlexWidget>
            <TextWidget
              text={`${activeIndex + 1}/${list.length}`}
              style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: surface.chipFg }}
            />
            <FlexWidget
              clickAction="NEXT_SESSION"
              style={{ paddingHorizontal: 3, paddingVertical: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <SvgWidget svg={iconSvg('chevronRight', 12, surface.chipFg, 2.6)} style={{ width: 12, height: 12 }} />
            </FlexWidget>
          </FlexWidget>
        ) : (
          <PillBadge text={s.checkInMode === 'QR' ? 'QR' : s.checkInMode === 'LOKASI' ? 'GPS' : 'LAB'} bg={surface.chipBg} fg={surface.chipFg} />
        )}
      </FlexWidget>

      {/* Center Hero Row: Display Title + Subtitle + Labi Mascot */}
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 8 }}>
        {/* width 0 + flex: the column takes only the space left next to the mascot (LinearLayout weight). */}
        <FlexWidget style={{ flex: 1, width: 0, flexDirection: 'column', flexGap: 2 }}>
          <TextWidget
            text={mainTitle.toUpperCase()}
            style={{
              fontSize: 22,
              fontWeight: 'bold',
              fontFamily: WIDGET_FONTS.display,
              color: surface.fg,
              letterSpacing: 0.3,
            }}
            maxLines={1}
            truncate="END"
          />
          <TextWidget
            text={subTitle}
            style={{ fontSize: 12, fontFamily: WIDGET_FONTS.sans, color: surface.muted }}
            maxLines={1}
            truncate="END"
          />
          {showProgress ? (
            <FlexWidget style={{ flexDirection: 'column', flexGap: 3, marginTop: 4 }}>
              <SvgWidget
                svg={progressBarSvg({
                  percent: pct,
                  width: progressBarW,
                  height: 7,
                  fillHex: live ? surface.accent : surface.ctaBg,
                  trackHex: surface.trackHex,
                  trackOpacity: surface.trackOpacity,
                  dotHex: surface.fg,
                })}
                style={{ width: progressBarW, height: 7 }}
              />
              {s.role === 'ASISTEN' && s.rosterSize ? (
                <TextWidget
                  text={`${s.checkedInCount ?? 0}/${s.rosterSize} praktikan hadir (${pct}%)`}
                  style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: surface.muted }}
                  maxLines={1}
                />
              ) : null}
            </FlexWidget>
          ) : null}
        </FlexWidget>

        {prefs.showMascot ? (
          <ImageWidget image={MASCOT_ART[mascotMood]} imageWidth={62} imageHeight={62} resizeMode="contain" />
        ) : null}
      </FlexWidget>

      {/* Footer Row: Time & Lab Room + Action Pill. The text column gets width 0 + flex so a long room
          name is cut ("Lab Informat…") instead of pushing the button past the card's edge. */}
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 8 }}>
        <FlexWidget style={{ flex: 1, width: 0, flexDirection: 'column', flexGap: 2 }}>
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 5, width: 'match_parent' }}>
            <SvgWidget svg={iconSvg('clock', 12, surface.fg, 2.3)} style={{ width: 12, height: 12 }} />
            <TextWidget
              text={`${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`}
              style={{ fontSize: 12, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: surface.fg }}
            />
            <TextWidget text="·" style={{ fontSize: 12, color: surface.muted }} />
            <SvgWidget svg={iconSvg('pin', 12, surface.fg, 2.3)} style={{ width: 12, height: 12 }} />
            <FlexWidget style={{ flex: 1, width: 0 }}>
              <TextWidget
                text={s.room}
                style={{ fontSize: 12, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.fg }}
                maxLines={1}
                truncate="END"
              />
            </FlexWidget>
          </FlexWidget>
          {s.checkedIn ? (
            <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', flexGap: 4 }}>
              <SvgWidget svg={iconSvg('check', 12, surface.accent, 2.8)} style={{ width: 12, height: 12 }} />
              <TextWidget
                text={s.attendanceStatus === 'TERLAMBAT' ? 'Sudah presensi (Terlambat)' : 'Sudah presensi · Hadir'}
                style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.accent }}
                maxLines={1}
              />
            </FlexWidget>
          ) : (
            <TextWidget
              text={live ? `Berakhir ${hhmm(s.endsAt)}` : cd}
              style={{ fontSize: 11, fontFamily: WIDGET_FONTS.sans, color: surface.muted }}
              maxLines={1}
            />
          )}
        </FlexWidget>

        {action ? (
          <FlexWidget
            clickAction="OPEN_URI"
            clickActionData={{ uri: action.uri }}
            style={{
              backgroundColor: surface.ctaBg,
              borderRadius: 999,
              paddingHorizontal: 13,
              paddingVertical: 8,
              flexDirection: 'row',
              alignItems: 'center',
              flexGap: 6,
            }}
          >
            <SvgWidget svg={iconSvg(action.icon, 13, surface.ctaFg, 2.4)} style={{ width: 13, height: 13 }} />
            <TextWidget
              text={action.text}
              style={{ fontSize: 12, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.ctaFg }}
            />
          </FlexWidget>
        ) : null}
      </FlexWidget>

      {/* Auto-expanded upcoming agenda when resized tall (4x3+) */}
      {extraSessions.length > 0 ? (
        <FlexWidget
          style={{
            width: 'match_parent',
            backgroundColor: surface.innerBg,
            borderRadius: 14,
            paddingHorizontal: 10,
            paddingVertical: 8,
            flexDirection: 'column',
            flexGap: 5,
            marginTop: 4,
          }}
        >
          <TextWidget
            text="BERIKUTNYA LAGI"
            style={{ fontSize: 9, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: surface.muted, letterSpacing: 0.8 }}
          />
          {extraSessions.map((item) => (
            <FlexWidget
              key={item.id}
              clickAction="OPEN_URI"
              clickActionData={{ uri: `labsync://sesi/${item.id}` }}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 6 }}
            >
              <FlexWidget style={{ flex: 1, width: 0 }}>
                <TextWidget
                  text={`${item.course} · P${item.meetingNo}`}
                  style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.fg }}
                  maxLines={1}
                  truncate="END"
                />
              </FlexWidget>
              <TextWidget
                text={`${dayTag(item, now)} ${hhmm(item.startsAt)}`}
                style={{ fontSize: 10, fontFamily: WIDGET_FONTS.mono, color: surface.muted }}
              />
            </FlexWidget>
          ))}
        </FlexWidget>
      ) : null}
    </WidgetCard>
  );
}

/* ============================================================================
 * WIDGET 2: LabSyncSummary (2x2 default, expands into 2-column dashboard at 4x2)
 * ========================================================================== */

export function SummaryWidget({
  data,
  prefs = DEFAULT_WIDGET_PREFS,
  mode = 'dark',
  width = 165,
  height = 165,
}: {
  data: WidgetData | null;
  prefs?: WidgetPrefs;
  mode?: 'light' | 'dark';
  width?: number;
  height?: number;
}) {
  const surface = resolveSurface(prefs, mode, { kind: 'summary' });
  const pattern = resolvePattern(prefs, 'cincin');
  const isWide = width >= 245;

  if (!data) {
    return (
      <WidgetCard surface={surface} pattern={pattern} uri="labsync://" width={width} height={height} padding={13}>
        <PillBadge text="LABSYNC" bg={surface.chipBg} fg={surface.chipFg} dotColor={surface.accent} />
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent' }}>
          <TextWidget
            text="MASUK DULU"
            style={{ fontSize: 20, fontWeight: 'bold', fontFamily: WIDGET_FONTS.display, color: surface.fg }}
          />
          {prefs.showMascot ? (
            <ImageWidget image={MASCOT_ART.hello} imageWidth={44} imageHeight={44} resizeMode="contain" />
          ) : null}
        </FlexWidget>
      </WidgetCard>
    );
  }

  const rate = data.rate;
  const st = statusColors(rate);
  const owes = data.fines.count > 0;
  const lowest = data.perClass[0];
  const mascotMood: MascotKey =
    rate === null
      ? 'front'
      : rate < 75 || owes
        ? 'oops'
        : rate >= 85
          ? 'success'
          : 'happy';

  // Ring color stays legible even on vibrant coral/mustard surfaces.
  const ringHex: HexColor =
    prefs.theme === 'coral' && rate !== null && rate < 75
      ? '#FFE082'
      : prefs.theme === 'mustard' && rate !== null && rate >= 75 && rate < 80
        ? '#1B1B1B'
        : st.ring;

  const renderSlot = () => {
    if (prefs.summarySlot === 'breakdown' && data.tally.total > 0) {
      return (
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'labsync://riwayat' }}
          style={{
            backgroundColor: surface.innerBg,
            borderRadius: 12,
            paddingHorizontal: 8,
            paddingVertical: 6,
            width: 'match_parent',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <TextWidget text={`H:${data.tally.hadir}`} style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: '#4CC38A' }} />
          <TextWidget text={`T:${data.tally.terlambat}`} style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: '#F5C443' }} />
          <TextWidget text={`I:${data.tally.izin}`} style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: '#6FCFE2' }} />
          <TextWidget text={`A:${data.tally.alpha}`} style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: '#F46143' }} />
        </FlexWidget>
      );
    }

    if (prefs.summarySlot === 'lowest' && lowest) {
      return (
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'labsync://riwayat' }}
          style={{
            backgroundColor: surface.innerBg,
            borderRadius: 12,
            paddingHorizontal: 9,
            paddingVertical: 6,
            width: 'match_parent',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexGap: 6,
          }}
        >
          <FlexWidget style={{ flex: 1, width: 0 }}>
            <TextWidget
              text={lowest.course}
              style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.fg }}
              maxLines={1}
              truncate="END"
            />
          </FlexWidget>
          <TextWidget
            text={`${lowest.rate}%`}
            style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: lowest.rate < 75 ? '#F46143' : surface.accent }}
          />
        </FlexWidget>
      );
    }

    if (prefs.summarySlot === 'streak') {
      return (
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'labsync://riwayat' }}
          style={{
            backgroundColor: surface.innerBg,
            borderRadius: 12,
            paddingHorizontal: 9,
            paddingVertical: 6,
            width: 'match_parent',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            flexGap: 5,
          }}
        >
          <SvgWidget svg={iconSvg('flame', 13, '#F5C443', 2.4)} style={{ width: 13, height: 13 }} />
          <TextWidget
            text={data.streak > 0 ? `${data.streak}× beruntun` : 'Mulai streak'}
            style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.fg }}
            maxLines={1}
          />
        </FlexWidget>
      );
    }

    // Default 'fines' slot
    return (
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'labsync://tagihan' }}
        style={{
          backgroundColor: owes ? '#F46143' : surface.innerBg,
          borderRadius: 12,
          paddingHorizontal: 9,
          paddingVertical: 6,
          width: 'match_parent',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          flexGap: 5,
        }}
      >
        <SvgWidget
          svg={iconSvg(owes ? 'tagihan' : 'check', 12, owes ? '#1B1B1B' : '#4CC38A', 2.5)}
          style={{ width: 12, height: 12 }}
        />
        <TextWidget
          text={owes ? rupiah(data.fines.total) : 'Bebas denda'}
          style={{
            fontSize: 11,
            fontWeight: 'bold',
            fontFamily: WIDGET_FONTS.sansBold,
            color: owes ? '#1B1B1B' : surface.fg,
          }}
          maxLines={1}
          truncate="END"
        />
      </FlexWidget>
    );
  };

  const gaugeSize = isWide ? 94 : 82;
  const gaugeBlock =
    prefs.summaryGauge === 'ring' ? (
      <OverlapWidget style={{ width: gaugeSize, height: gaugeSize }}>
        <SvgWidget
          svg={radialGaugeSvg({
            percent: rate,
            size: gaugeSize,
            ringHex,
            trackHex: surface.trackHex,
            trackOpacity: surface.trackOpacity,
            thresholdHex: surface.fg,
          })}
          style={{ width: gaugeSize, height: gaugeSize }}
        />
        <FlexWidget
          style={{
            width: gaugeSize,
            height: gaugeSize,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
          }}
        >
          <TextWidget
            text={rate === null ? '–' : `${rate}%`}
            style={{
              fontSize: isWide ? 28 : 25,
              fontWeight: 'bold',
              fontFamily: WIDGET_FONTS.display,
              color: surface.fg,
            }}
          />
          <TextWidget
            text={rate === null ? 'kosong' : rate < 75 ? '< 75%' : rate < 80 ? 'batas' : 'aman'}
            style={{
              fontSize: 9,
              fontWeight: 'bold',
              fontFamily: WIDGET_FONTS.mono,
              color: surface.muted,
            }}
          />
        </FlexWidget>
      </OverlapWidget>
    ) : (
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', flexGap: 4 }}>
        <TextWidget
          text={rate === null ? '–' : `${rate}%`}
          style={{
            fontSize: 38,
            fontWeight: 'bold',
            fontFamily: WIDGET_FONTS.display,
            color: ringHex,
          }}
        />
        <SvgWidget
          svg={progressBarSvg({
            percent: rate ?? 0,
            width: Math.max(90, isWide ? 115 : width - 30),
            height: 7,
            fillHex: ringHex,
            trackHex: surface.trackHex,
            trackOpacity: surface.trackOpacity,
          })}
          style={{ width: Math.max(90, isWide ? 115 : width - 30), height: 7 }}
        />
        <TextWidget
          text={st.label}
          style={{ fontSize: 11, fontFamily: WIDGET_FONTS.sans, color: surface.muted }}
          maxLines={1}
        />
      </FlexWidget>
    );

  // Expanded 4x2 Dashboard Layout
  if (isWide) {
    return (
      <WidgetCard surface={surface} pattern={pattern} uri="labsync://riwayat" width={width} height={height} padding={14}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent' }}>
          <PillBadge text="KEHADIRAN & STATUS" bg={surface.chipBg} fg={surface.chipFg} dotColor={ringHex} />
          {data.openQuizzes > 0 ? (
            <PillBadge text={`${data.openQuizzes} KUIS LIVE`} bg="#F5C443" fg="#1B1B1B" />
          ) : data.streak > 1 ? (
            <PillBadge text={`${data.streak}× STREAK`} bg={surface.chipBg} fg={surface.chipFg} dotColor="#F5C443" />
          ) : null}
        </FlexWidget>

        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent', flexGap: 12, flex: 1, marginTop: 6 }}>
          {/* Left: Gauge + Mascot */}
          <FlexWidget style={{ flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGap: 4 }}>
            {gaugeBlock}
          </FlexWidget>

          {/* Right: Per-class breakdown + bottom pill */}
          <FlexWidget style={{ flex: 1, width: 0, flexDirection: 'column', justifyContent: 'space-between', height: 'match_parent', flexGap: 6 }}>
            <FlexWidget
              style={{
                backgroundColor: surface.innerBg,
                borderRadius: 14,
                paddingHorizontal: 10,
                paddingVertical: 8,
                flexDirection: 'column',
                flexGap: 5,
              }}
            >
              {data.perClass.slice(0, 3).map((cls, idx) => (
                <FlexWidget key={`${cls.course}-${idx}`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', flexGap: 6 }}>
                  <FlexWidget style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: CLASS_GRADIENTS[cls.color].from }} />
                  <FlexWidget style={{ flex: 1, width: 0 }}>
                    <TextWidget
                      text={cls.course}
                      style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.sansBold, color: surface.fg }}
                      maxLines={1}
                      truncate="END"
                    />
                  </FlexWidget>
                  <TextWidget
                    text={`${cls.rate}%`}
                    style={{ fontSize: 11, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: cls.rate < 75 ? '#F46143' : surface.fg }}
                  />
                </FlexWidget>
              ))}
              {data.perClass.length === 0 ? (
                <TextWidget text="Belum ada kelas aktif" style={{ fontSize: 11, color: surface.muted }} />
              ) : null}
            </FlexWidget>
            {renderSlot()}
          </FlexWidget>
        </FlexWidget>
      </WidgetCard>
    );
  }

  // Standard 2x2 Compact Layout
  return (
    <WidgetCard surface={surface} pattern={pattern} uri="labsync://riwayat" width={width} height={height} padding={12}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent' }}>
        <TextWidget
          text="KEHADIRAN"
          style={{ fontSize: 10, fontWeight: 'bold', fontFamily: WIDGET_FONTS.mono, color: surface.muted, letterSpacing: 0.9 }}
        />
        {prefs.showMascot ? (
          <ImageWidget image={MASCOT_ART[mascotMood]} imageWidth={26} imageHeight={26} resizeMode="contain" />
        ) : (
          <FlexWidget style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: ringHex }} />
        )}
      </FlexWidget>

      <FlexWidget style={{ width: 'match_parent', alignItems: 'center', justifyContent: 'center' }}>
        {gaugeBlock}
      </FlexWidget>

      {renderSlot()}
    </WidgetCard>
  );
}

/* ============================================================================
 * WIDGET 3: LabSyncQuick (4x1 sleek Quick Action Dock)
 * ========================================================================== */

export function QuickDockWidget({
  data,
  now,
  prefs = DEFAULT_WIDGET_PREFS,
  mode = 'dark',
  width = 320,
  height = 74,
}: {
  data: WidgetData | null;
  now: number;
  prefs?: WidgetPrefs;
  mode?: 'light' | 'dark';
  width?: number;
  height?: number;
}) {
  const s = currentSession(data, now, 0);
  const live = !!s && isLiveSession(s, now);
  const surface = resolveSurface(prefs, mode, {
    kind: 'quick',
    live,
    classColor: s?.themeColor,
  });
  const pattern = resolvePattern(prefs, 'titik');
  const actions = prefs.dockActions;

  return (
    <WidgetCard surface={surface} pattern={pattern} uri="labsync://" width={width} height={height} padding={10}>
      <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: 'match_parent', height: 'match_parent', flexGap: 7 }}>
        {/* Left brand / live status pill */}
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: live && s ? `labsync://sesi/${s.id}` : 'labsync://' }}
          style={{
            backgroundColor: live ? '#F46143' : surface.innerBg,
            borderRadius: 16,
            paddingHorizontal: 9,
            height: 'match_parent',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            flexGap: 2,
          }}
        >
          {prefs.showMascot ? (
            <ImageWidget
              image={MASCOT_ART[live ? 'scan' : 'front']}
              imageWidth={28}
              imageHeight={28}
              resizeMode="contain"
            />
          ) : (
            <SvgWidget svg={iconSvg('sparkle', 18, live ? '#1B1B1B' : surface.accent, 2.4)} style={{ width: 18, height: 18 }} />
          )}
          <TextWidget
            text={live ? 'LIVE' : 'LAB'}
            style={{
              fontSize: 9,
              fontWeight: 'bold',
              fontFamily: WIDGET_FONTS.mono,
              color: live ? '#1B1B1B' : surface.fg,
            }}
          />
        </FlexWidget>

        {/* 4 Customizable Quick Action Buttons */}
        {actions.map((key) => {
          const item = DOCK_CATALOG[key];
          // Smart override: if 'presensi' or 'scan' tapped during an open session, jump straight to it.
          const uri =
            (key === 'presensi' || key === 'scan') && live && s && s.status === 'DIBUKA'
              ? s.role === 'ASISTEN'
                ? `labsync://qr/${s.id}`
                : `labsync://presensi/${s.id}`
              : item.uri;
          return (
            <FlexWidget
              key={key}
              clickAction="OPEN_URI"
              clickActionData={{ uri }}
              style={{
                flex: 1,
                width: 0,
                height: 'match_parent',
                backgroundColor: surface.innerBg,
                borderRadius: 16,
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                flexGap: 3,
                paddingHorizontal: 4,
              }}
            >
              <FlexWidget
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 9,
                  backgroundColor: item.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <SvgWidget svg={iconSvg(key, 14, item.fg, 2.4)} style={{ width: 14, height: 14 }} />
              </FlexWidget>
              <TextWidget
                text={item.short}
                style={{
                  fontSize: 10,
                  fontWeight: 'bold',
                  fontFamily: WIDGET_FONTS.sansBold,
                  color: surface.fg,
                }}
                maxLines={1}
              />
            </FlexWidget>
          );
        })}
      </FlexWidget>
    </WidgetCard>
  );
}

/* ============================================================================
 * Widget Registry
 * ========================================================================== */

export const WIDGETS = {
  LabSyncNext: (data: WidgetData | null, now: number, opts: WidgetRenderOptions = {}) => {
    const prefs = opts.prefs ?? DEFAULT_WIDGET_PREFS;
    return {
      light: (
        <NextSessionWidget
          data={data}
          now={now}
          prefs={prefs}
          mode="light"
          width={opts.width}
          height={opts.height}
          sessionOffset={opts.sessionOffset}
        />
      ),
      dark: (
        <NextSessionWidget
          data={data}
          now={now}
          prefs={prefs}
          mode="dark"
          width={opts.width}
          height={opts.height}
          sessionOffset={opts.sessionOffset}
        />
      ),
    };
  },
  LabSyncSummary: (data: WidgetData | null, _now: number, opts: WidgetRenderOptions = {}) => {
    const prefs = opts.prefs ?? DEFAULT_WIDGET_PREFS;
    return {
      light: (
        <SummaryWidget
          data={data}
          prefs={prefs}
          mode="light"
          width={opts.width}
          height={opts.height}
        />
      ),
      dark: (
        <SummaryWidget
          data={data}
          prefs={prefs}
          mode="dark"
          width={opts.width}
          height={opts.height}
        />
      ),
    };
  },
  LabSyncQuick: (data: WidgetData | null, now: number, opts: WidgetRenderOptions = {}) => {
    const prefs = opts.prefs ?? DEFAULT_WIDGET_PREFS;
    return {
      light: (
        <QuickDockWidget
          data={data}
          now={now}
          prefs={prefs}
          mode="light"
          width={opts.width}
          height={opts.height}
        />
      ),
      dark: (
        <QuickDockWidget
          data={data}
          now={now}
          prefs={prefs}
          mode="dark"
          width={opts.width}
          height={opts.height}
        />
      ),
    };
  },
};

export type WidgetName = keyof typeof WIDGETS;
