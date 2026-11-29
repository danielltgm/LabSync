import type { DemoState } from './demo-seed';
import { sessionRoster, tally, userByNim, viewSession, type SessionView, type Tally } from './selectors';
import type { Fine, FineStatus, Lab, PaymentStatus, PaymentTransaction, Session } from './types';
import { addMonths, DAY, formatDate, formatTimeRange, monthName, relativeDay, startOfDay, startOfMonth } from '@/lib/format';

export type DashboardPeriod = 'day' | 'week' | 'month';

export interface PeriodRange {
  period: DashboardPeriod;
  start: number;
  end: number;
  shortLabel: string;
  rangeLabel: string;
}

export type LabActivityStatus = 'BERLANGSUNG' | 'TERJADWAL' | 'KOSONG';

export interface LabStatusItem {
  lab: Lab;
  status: LabActivityStatus;
  activeSession?: SessionView;
  nextSession?: SessionView;
  periodSessionCount: number;
  locationText: string;
  timeText: string;
}

export interface LabHistoryItem {
  session: SessionView;
  tally: Tally;
  rosterCount: number;
  presentCount: number;
}

export type FinanceDisplayStatus = 'paid' | 'pending' | 'unpaid' | 'failed' | 'waived';

export interface FinanceTransactionItem {
  id: string;
  fineId: string;
  orderId?: string;
  nim: string;
  studentName: string;
  sessionId: string;
  sessionTitle: string;
  sessionSubtitle: string;
  labName: string;
  amount: number;
  fineStatus: FineStatus;
  paymentStatus?: PaymentStatus;
  displayStatus: FinanceDisplayStatus;
  paymentType?: string;
  timestamp: number;
}

export interface FinanceSummary {
  paidAmount: number;
  paidCount: number;
  pendingAmount: number;
  pendingCount: number;
  unpaidAmount: number;
  unpaidCount: number;
  waivedAmount: number;
  waivedCount: number;
  totalBilledAmount: number;
  totalCount: number;
  transactions: FinanceTransactionItem[];
}

export interface DashboardSnapshot {
  period: DashboardPeriod;
  range: PeriodRange;
  stats: {
    totalLabs: number;
    activeLabsCount: number;
    totalPraktikan: number;
    totalAsprak: number;
    totalClasses: number;
    liveCount: number;
    upcomingCount: number;
    completedCount: number;
  };
  labStatuses: LabStatusItem[];
  liveSessions: SessionView[];
  upcomingSessions: SessionView[];
  historySessions: LabHistoryItem[];
  finance: FinanceSummary;
}

export function periodRange(period: DashboardPeriod, now: number): PeriodRange {
  const dayStart = startOfDay(now);
  if (period === 'day') {
    return {
      period,
      start: dayStart,
      end: dayStart + DAY - 1,
      shortLabel: 'Hari ini',
      rangeLabel: formatDate(now, { weekday: true, short: true, year: true }),
    };
  }
  if (period === 'week') {
    const mondayOffset = (new Date(dayStart).getDay() + 6) % 7;
    const start = dayStart - mondayOffset * DAY;
    const end = start + 7 * DAY - 1;
    return {
      period,
      start,
      end,
      shortLabel: 'Minggu ini',
      rangeLabel: `${formatDate(start, { short: true })} – ${formatDate(end, { short: true, year: true })}`,
    };
  }
  const start = startOfMonth(now);
  const end = addMonths(now, 1) - 1;
  return {
    period,
    start,
    end,
    shortLabel: 'Bulan ini',
    rangeLabel: monthName(now, { year: true }),
  };
}

export function inPeriod(ms: number, range: Pick<PeriodRange, 'start' | 'end'>): boolean {
  return ms >= range.start && ms <= range.end;
}

export function formatRupiah(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}Rp${digits}`;
}

function safeViewSession(state: DemoState, session: Session): SessionView | null {
  const cls = state.classes.find((c) => c.id === session.classId);
  if (!cls) return null;
  const course = state.courses.find((c) => c.id === cls.courseId);
  if (!course) return null;
  const lab = state.labs.find((l) => l.id === session.labId) ?? state.labs[0];
  if (!lab) return null;
  return viewSession(state, session);
}

function resolveDisplayStatus(fineStatus: FineStatus, payment?: PaymentTransaction): FinanceDisplayStatus {
  if (fineStatus === 'paid' || payment?.status === 'success') return 'paid';
  if (fineStatus === 'waived') return 'waived';
  if (fineStatus === 'pending' || payment?.status === 'pending') return 'pending';
  if (payment?.status === 'failed') return 'failed';
  return 'unpaid';
}

function sessionMeta(state: DemoState, sessionId: string, classId: string) {
  const session = state.sessions.find((s) => s.id === sessionId);
  const cls = state.classes.find((c) => c.id === (session?.classId ?? classId));
  const course = cls ? state.courses.find((c) => c.id === cls.courseId) : undefined;
  const lab = session ? state.labs.find((l) => l.id === session.labId) : cls ? state.labs.find((l) => l.id === cls.labId) : undefined;
  return {
    title: course ? `${course.name} · ${cls?.label ?? ''}`.replace(/ · $/, '') : classId,
    subtitle: session ? `P${session.meetingNo} · ${session.topic}` : sessionId,
    labName: lab?.name ?? 'Lab',
  };
}

function buildFinanceSummary(state: DemoState, range: PeriodRange): FinanceSummary {
  const latestPaymentByFine = new Map<string, PaymentTransaction>();
  const paymentById = new Map<string, PaymentTransaction>();
  for (const p of state.payments) {
    paymentById.set(p.id, p);
    const prev = latestPaymentByFine.get(p.fineId);
    if (!prev || (p.updatedAt ?? p.createdAt) >= (prev.updatedAt ?? prev.createdAt)) {
      latestPaymentByFine.set(p.fineId, p);
    }
  }

  const matchedFines: Fine[] = state.fines.filter((f) => {
    const linked = (f.latestOrderId ? paymentById.get(f.latestOrderId) : undefined) ?? latestPaymentByFine.get(f.id);
    return (
      inPeriod(f.createdAt, range) ||
      (f.paidAt !== undefined && inPeriod(f.paidAt, range)) ||
      (f.waivedAt !== undefined && inPeriod(f.waivedAt, range)) ||
      (linked !== undefined && inPeriod(linked.paidAt ?? linked.updatedAt ?? linked.createdAt, range))
    );
  });

  let paidAmount = 0;
  let paidCount = 0;
  let pendingAmount = 0;
  let pendingCount = 0;
  let unpaidAmount = 0;
  let unpaidCount = 0;
  let waivedAmount = 0;
  let waivedCount = 0;

  const coveredFineIds = new Set<string>();
  const transactions: FinanceTransactionItem[] = [];

  for (const fine of matchedFines) {
    coveredFineIds.add(fine.id);
    const payment = (fine.latestOrderId ? paymentById.get(fine.latestOrderId) : undefined) ?? latestPaymentByFine.get(fine.id);
    const displayStatus = resolveDisplayStatus(fine.status, payment);

    if (displayStatus === 'paid') {
      paidAmount += fine.amount;
      paidCount += 1;
    } else if (displayStatus === 'pending') {
      pendingAmount += fine.amount;
      pendingCount += 1;
    } else if (displayStatus === 'waived') {
      waivedAmount += fine.amount;
      waivedCount += 1;
    } else {
      unpaidAmount += fine.amount;
      unpaidCount += 1;
    }

    const student = userByNim(state, fine.nim);
    const meta = sessionMeta(state, fine.sessionId, fine.classId);
    const timestamp = payment?.paidAt ?? payment?.updatedAt ?? fine.paidAt ?? fine.waivedAt ?? fine.createdAt;
    transactions.push({
      id: payment?.id ?? fine.id,
      fineId: fine.id,
      orderId: payment?.id ?? fine.latestOrderId,
      nim: fine.nim,
      studentName: student?.name ?? fine.nim,
      sessionId: fine.sessionId,
      sessionTitle: meta.title,
      sessionSubtitle: meta.subtitle,
      labName: meta.labName,
      amount: fine.amount,
      fineStatus: fine.status,
      paymentStatus: payment?.status,
      displayStatus,
      paymentType: payment?.paymentType,
      timestamp,
    });
  }

  // Include standalone payment records in period if their fine document is not yet loaded.
  for (const payment of state.payments) {
    if (coveredFineIds.has(payment.fineId)) continue;
    const ts = payment.paidAt ?? payment.updatedAt ?? payment.createdAt;
    if (!inPeriod(ts, range)) continue;
    const displayStatus: FinanceDisplayStatus =
      payment.status === 'success' ? 'paid' : payment.status === 'pending' ? 'pending' : 'failed';
    if (displayStatus === 'paid') {
      paidAmount += payment.amount;
      paidCount += 1;
    } else if (displayStatus === 'pending') {
      pendingAmount += payment.amount;
      pendingCount += 1;
    } else {
      unpaidAmount += payment.amount;
      unpaidCount += 1;
    }
    const student = userByNim(state, payment.nim);
    const meta = sessionMeta(state, payment.sessionId, payment.classId);
    transactions.push({
      id: payment.id,
      fineId: payment.fineId,
      orderId: payment.id,
      nim: payment.nim,
      studentName: student?.name ?? payment.nim,
      sessionId: payment.sessionId,
      sessionTitle: meta.title,
      sessionSubtitle: meta.subtitle,
      labName: meta.labName,
      amount: payment.amount,
      fineStatus: payment.status === 'success' ? 'paid' : payment.status === 'pending' ? 'pending' : 'unpaid',
      paymentStatus: payment.status,
      displayStatus,
      paymentType: payment.paymentType,
      timestamp: ts,
    });
  }

  transactions.sort((a, b) => b.timestamp - a.timestamp);

  return {
    paidAmount,
    paidCount,
    pendingAmount,
    pendingCount,
    unpaidAmount,
    unpaidCount,
    waivedAmount,
    waivedCount,
    totalBilledAmount: paidAmount + pendingAmount + unpaidAmount,
    totalCount: transactions.length,
    transactions,
  };
}

export function buildLabDashboard(state: DemoState, period: DashboardPeriod, now: number): DashboardSnapshot {
  const range = periodRange(period, now);
  const allViews = state.sessions
    .map((s) => safeViewSession(state, s))
    .filter((s): s is SessionView => s !== null);

  const liveSessions = allViews
    .filter((s) => s.status === 'DIBUKA')
    .sort((a, b) => a.startsAt - b.startsAt);

  const upcomingSessions = allViews
    .filter((s) => s.status === 'TERJADWAL' && s.endsAt > now && inPeriod(s.startsAt, range))
    .sort((a, b) => a.startsAt - b.startsAt);

  const historySessions: LabHistoryItem[] = allViews
    .filter((s) => s.status === 'SELESAI' && (inPeriod(s.startsAt, range) || (s.closedAt !== undefined && inPeriod(s.closedAt, range))))
    .sort((a, b) => b.startsAt - a.startsAt)
    .map((session) => {
      const roster = sessionRoster(state, session);
      const t = tally(
        roster.filter((r) => r.status).map((r) => ({ status: r.status! })),
        roster.length,
      );
      return {
        session,
        tally: t,
        rosterCount: roster.length,
        presentCount: t.HADIR + t.TERLAMBAT,
      };
    });

  const labStatuses: LabStatusItem[] = state.labs.map((lab) => {
    const labSessions = allViews
      .filter((s) => s.labId === lab.id && s.status !== 'DIBATALKAN')
      .sort((a, b) => a.startsAt - b.startsAt);

    const activeSession = labSessions.find(
      (s) => s.status === 'DIBUKA' || (s.startsAt <= now && s.endsAt >= now && s.status !== 'SELESAI'),
    );
    const nextInPeriod = labSessions.find(
      (s) => s.id !== activeSession?.id && s.status === 'TERJADWAL' && s.endsAt > now && inPeriod(s.startsAt, range),
    );
    const nextOverall = labSessions.find(
      (s) => s.id !== activeSession?.id && s.status === 'TERJADWAL' && s.endsAt > now,
    );
    const periodSessionCount = labSessions.filter(
      (s) => s.status === 'DIBUKA' || inPeriod(s.startsAt, range) || inPeriod(s.endsAt, range),
    ).length;

    const status: LabActivityStatus = activeSession ? 'BERLANGSUNG' : nextInPeriod ? 'TERJADWAL' : 'KOSONG';
    const nextSession = nextInPeriod ?? nextOverall;

    const locationText = [lab.building, lab.floor].filter(Boolean).join(', ') || 'Lokasi belum diisi';
    let timeText = 'Tidak ada jadwal pada periode ini';
    if (activeSession) {
      timeText = `Sedang berlangsung · ${formatTimeRange(activeSession.startsAt, activeSession.endsAt)}`;
    } else if (nextInPeriod) {
      timeText = `${relativeDay(nextInPeriod.startsAt, now)} · ${formatTimeRange(nextInPeriod.startsAt, nextInPeriod.endsAt)}`;
    } else if (nextOverall) {
      timeText = `Berikutnya ${relativeDay(nextOverall.startsAt, now)} · ${formatTimeRange(nextOverall.startsAt, nextOverall.endsAt)}`;
    }

    return {
      lab,
      status,
      activeSession,
      nextSession,
      periodSessionCount,
      locationText,
      timeText,
    };
  });

  const praktikanNims = new Set<string>();
  for (const u of state.users) {
    if (u.role === 'PRAKTIKAN') praktikanNims.add(u.nim);
  }
  for (const cls of state.classes) {
    for (const nim of cls.studentNims) praktikanNims.add(nim);
  }

  const finance = buildFinanceSummary(state, range);

  return {
    period,
    range,
    stats: {
      totalLabs: state.labs.length,
      activeLabsCount: labStatuses.filter((l) => l.status === 'BERLANGSUNG').length,
      totalPraktikan: praktikanNims.size,
      totalAsprak: state.users.filter((u) => u.role === 'ASPRAK').length,
      totalClasses: state.classes.length,
      liveCount: liveSessions.length,
      upcomingCount: upcomingSessions.length,
      completedCount: historySessions.length,
    },
    labStatuses,
    liveSessions,
    upcomingSessions,
    historySessions,
    finance,
  };
}
