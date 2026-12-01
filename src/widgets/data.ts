import AsyncStorage from '@react-native-async-storage/async-storage';

import { FEATURES } from '@/config/features';
import type { DemoState } from '@/data/demo-seed';
import { isOpenFine } from '@/data/fines';
import { attendanceFor, sessionRoster, studentStats, viewSession } from '@/data/selectors';
import type { AttendanceStatus, CheckInMode, Role, SessionStatus, ThemeColor, ThemeIcon, ThemePattern, User } from '@/data/types';
import { themeOf } from '@/lib/class-theme';

/*
 * What the Android home-screen widgets show, saved by the app whenever its data changes. Widgets
 * run without the app (and without Firebase), so they read this snapshot and recompute only the
 * time-dependent bits (live / next, countdown, elapsed progress) on each refresh.
 */

export const WIDGET_KEY = 'labsync.widget.v2';
const LEGACY_WIDGET_KEY = 'labsync.widget.v1';

export interface WidgetSession {
  id: string;
  course: string;
  courseCode: string;
  label: string;
  meetingNo: number;
  topic: string;
  startsAt: number;
  endsAt: number;
  room: string;
  labCode: string;
  status: SessionStatus;
  /** This account runs it (asprak) or takes it (praktikan). */
  role: 'PRAKTIKAN' | 'ASISTEN';
  checkedIn: boolean;
  attendanceStatus?: AttendanceStatus;
  checkInMode: CheckInMode;
  themeColor: ThemeColor;
  themeIcon: ThemeIcon;
  themePattern: ThemePattern;
  checkedInCount?: number;
  rosterSize?: number;
}

export interface WidgetClassStat {
  course: string;
  label: string;
  rate: number;
  color: ThemeColor;
}

export interface WidgetTally {
  hadir: number;
  terlambat: number;
  izin: number;
  alpha: number;
  total: number;
}

export interface WidgetData {
  v: 2;
  name: string;
  role: Role;
  updatedAt: number;
  /** Next meetings (live first), so the widget can move on or cycle through them by itself. */
  sessions: WidgetSession[];
  /** Attendance rate as praktikan, or null when the account takes no class. */
  rate: number | null;
  tally: WidgetTally;
  /** Consecutive finished sessions where the student was HADIR or TERLAMBAT. */
  streak: number;
  /** Per-class attendance sorted ascending by rate (lowest / at-risk first). */
  perClass: WidgetClassStat[];
  fines: { count: number; total: number };
  openQuizzes: number;
  pendingLeaves: number;
  unreadNotifs: number;
}

function computeStreak(state: DemoState, nim: string): number {
  const studentClassIds = new Set(state.classes.filter((c) => c.studentNims.includes(nim)).map((c) => c.id));
  const finished = state.sessions
    .filter((s) => studentClassIds.has(s.classId) && s.status === 'SELESAI')
    .sort((a, b) => b.startsAt - a.startsAt);
  let streak = 0;
  for (const s of finished) {
    const rec = attendanceFor(state, s.id, nim);
    if (rec && (rec.status === 'HADIR' || rec.status === 'TERLAMBAT')) streak += 1;
    else break;
  }
  return streak;
}

export function buildWidgetData(state: DemoState, me: User, now = Date.now()): WidgetData {
  // Only classes this account runs or takes (an aslab sees every class, but the widget is personal).
  const myClasses = state.classes.filter((c) => c.assistantNims.includes(me.nim) || c.studentNims.includes(me.nim));
  const mine = new Set(myClasses.map((c) => c.id));
  const taughtIds = new Set(state.classes.filter((c) => c.assistantNims.includes(me.nim)).map((c) => c.id));

  const sessions = state.sessions
    .filter((s) => mine.has(s.classId) && s.endsAt > now && s.status !== 'DIBATALKAN' && s.status !== 'SELESAI')
    .map((s) => viewSession(state, s))
    .sort((a, b) => {
      const aLive = a.status === 'DIBUKA' ? 0 : 1;
      const bLive = b.status === 'DIBUKA' ? 0 : 1;
      if (aLive !== bLive) return aLive - bLive;
      return a.startsAt - b.startsAt;
    })
    .slice(0, 6)
    .map<WidgetSession>((s) => {
      const role = s.cls.assistantNims.includes(me.nim) ? 'ASISTEN' : 'PRAKTIKAN';
      const rec = attendanceFor(state, s.id, me.nim);
      const theme = themeOf(s.cls);
      let checkedInCount: number | undefined;
      let rosterSize: number | undefined;
      if (role === 'ASISTEN') {
        const roster = sessionRoster(state, s);
        rosterSize = roster.length;
        checkedInCount = roster.filter((r) => r.status === 'HADIR' || r.status === 'TERLAMBAT').length;
      }
      return {
        id: s.id,
        course: s.course.name,
        courseCode: s.course.code,
        label: s.cls.label,
        meetingNo: s.meetingNo,
        topic: s.topic,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        room: s.lab.name.replace(/^Lab\s+/i, 'Lab '),
        labCode: s.lab.code,
        status: s.status,
        role,
        checkedIn: !!rec,
        attendanceStatus: rec?.status,
        checkInMode: s.checkInMode ?? s.cls.checkInMode ?? 'BEBAS',
        themeColor: theme.color,
        themeIcon: theme.icon,
        themePattern: theme.pattern,
        checkedInCount,
        rosterSize,
      };
    });

  const takes = state.classes.some((c) => c.studentNims.includes(me.nim));
  const stats = takes ? studentStats(state, me.nim) : null;
  const openFines = state.fines.filter((f) => f.nim === me.nim && isOpenFine(f));
  const openQuizzes = !FEATURES.quizzes ? 0 : state.quizzes.filter((q) => mine.has(q.classId) && q.status === 'DIBUKA').length;
  const pendingLeaves =
    taughtIds.size > 0
      ? state.leaves.filter((l) => {
          if (l.decision !== 'pending') return false;
          const sess = state.sessions.find((s) => s.id === l.sessionId);
          return !!sess && taughtIds.has(sess.classId);
        }).length
      : state.leaves.filter((l) => l.nim === me.nim && l.decision === 'pending').length;
  const unreadNotifs = state.notifications.filter((n) => n.nim === me.nim && !n.readAt).length;

  const perClass: WidgetClassStat[] = stats
    ? stats.perClass
        .map((p) => ({
          course: p.course.name,
          label: p.cls.label,
          rate: p.tally.rate,
          color: themeOf(p.cls).color,
        }))
        .sort((a, b) => a.rate - b.rate)
        .slice(0, 4)
    : [];

  return {
    v: 2,
    name: me.name.replace(/^Dr\.\s*/, '').split(' ')[0],
    role: me.role,
    updatedAt: now,
    sessions,
    rate: stats ? stats.overall.rate : null,
    tally: stats
      ? {
          hadir: stats.overall.HADIR,
          terlambat: stats.overall.TERLAMBAT,
          izin: stats.overall.IZIN,
          alpha: stats.overall.ALPHA,
          total: stats.overall.total,
        }
      : { hadir: 0, terlambat: 0, izin: 0, alpha: 0, total: 0 },
    streak: takes ? computeStreak(state, me.nim) : 0,
    perClass,
    fines: { count: openFines.length, total: openFines.reduce((sum, f) => sum + f.amount, 0) },
    openQuizzes,
    pendingLeaves,
    unreadNotifs,
  };
}

export async function saveWidgetData(data: WidgetData | null) {
  if (data) await AsyncStorage.setItem(WIDGET_KEY, JSON.stringify(data));
  else await AsyncStorage.multiRemove([WIDGET_KEY, LEGACY_WIDGET_KEY]);
}

export async function loadWidgetData(): Promise<WidgetData | null> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_KEY);
    if (raw) {
      const data = JSON.parse(raw) as WidgetData;
      if (data?.v === 2) return data;
    }
    // Seamless migration if only v1 exists right after an update.
    const legacyRaw = await AsyncStorage.getItem(LEGACY_WIDGET_KEY);
    if (!legacyRaw) return null;
    const legacy = JSON.parse(legacyRaw) as {
      v: number;
      name: string;
      updatedAt: number;
      sessions: {
        id: string;
        course: string;
        label: string;
        meetingNo: number;
        topic: string;
        startsAt: number;
        endsAt: number;
        room: string;
        status: SessionStatus;
        role: 'PRAKTIKAN' | 'ASISTEN';
        checkedIn: boolean;
      }[];
      rate: number | null;
      fines: { count: number; total: number };
    };
    if (legacy?.v !== 1) return null;
    return {
      v: 2,
      name: legacy.name,
      role: 'PRAKTIKAN',
      updatedAt: legacy.updatedAt,
      sessions: legacy.sessions.map((s) => ({
        ...s,
        courseCode: '',
        labCode: s.room,
        checkInMode: 'BEBAS',
        themeColor: 'violet',
        themeIcon: 'flask',
        themePattern: 'cincin',
      })),
      rate: legacy.rate,
      tally: { hadir: 0, terlambat: 0, izin: 0, alpha: 0, total: 0 },
      streak: 0,
      perClass: [],
      fines: legacy.fines,
      openQuizzes: 0,
      pendingLeaves: 0,
      unreadNotifs: 0,
    };
  } catch {
    return null;
  }
}
