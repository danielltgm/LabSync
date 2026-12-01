import { fineIdFor, formatRupiah, resolveFineAmount } from '@/lib/fine-rules';

import type { DemoState } from './demo-seed';
import type { Attendance, Lab, LeaveRequest, NotificationType, Session } from './types';

export type FineNotify = (
  draft: DemoState,
  recipients: string[],
  type: NotificationType,
  title: string,
  body: string,
  href?: string,
) => number;

const WAIVER_REASON = 'Izin disetujui';

export function onAttendanceRecorded(
  draft: DemoState,
  attendance: Attendance,
  session: Session,
  lab: Lab | undefined,
  notify: FineNotify,
) {
  if (attendance.status !== 'TERLAMBAT') return;
  const id = fineIdFor(session.id, attendance.nim);
  if (draft.fines.some((fine) => fine.id === id)) return;
  const amount = resolveFineAmount(session, lab);
  if (amount === 0) return;

  draft.fines.push({
    id,
    nim: attendance.nim,
    sessionId: session.id,
    classId: session.classId,
    attendanceId: attendance.id,
    amount,
    status: 'unpaid',
    createdAt: attendance.checkedInAt,
  });
  notify(draft, [attendance.nim], 'FINE_CREATED', 'Tagihan denda baru',
    `Denda ${formatRupiah(amount)} untuk keterlambatan pertemuan ${session.meetingNo}.`, `/denda/${id}`);
}

export function onLeaveApproved(draft: DemoState, leave: LeaveRequest, session: Session) {
  const id = fineIdFor(session.id, leave.nim);
  const attendance = draft.attendance.find((item) => item.id === id);
  const reviewedAt = leave.reviewedAt ?? Date.now();
  if (!attendance) {
    draft.attendance.push({ id, sessionId: session.id, nim: leave.nim, status: 'IZIN', method: 'MANUAL', checkedInAt: reviewedAt, statusBeforeExcuse: 'unrecorded' });
  } else if (attendance.status !== 'IZIN') {
    attendance.statusBeforeExcuse = attendance.status;
    attendance.status = 'IZIN';
  }

  const fine = draft.fines.find((item) => item.id === id);
  if (!fine || (fine.status !== 'unpaid' && fine.status !== 'pending')) return;
  fine.status = 'waived';
  fine.waivedAt = reviewedAt;
  fine.waivedReason = WAIVER_REASON;
}

export function onLeaveRevoked(draft: DemoState, leave: LeaveRequest, session: Session) {
  const id = fineIdFor(session.id, leave.nim);
  const attendance = draft.attendance.find((item) => item.id === id);
  if (attendance?.status === 'IZIN') {
    const previous = attendance.statusBeforeExcuse;
    delete attendance.statusBeforeExcuse;
    if (previous === 'unrecorded' && session.status !== 'SELESAI') {
      draft.attendance = draft.attendance.filter((item) => item.id !== id);
    } else if (previous) {
      attendance.status = previous === 'unrecorded' ? 'ALPHA' : previous;
    } else if (session.status === 'SELESAI' && attendance.method === 'MANUAL') {
      attendance.status = 'ALPHA';
    }
  }

  const fine = draft.fines.find((item) => item.id === id);
  if (fine?.status !== 'waived' || fine.waivedReason !== WAIVER_REASON) return;
  const payment = draft.payments.find((item) => item.id === fine.latestOrderId);
  fine.status = payment?.status === 'success' ? 'paid' : payment?.status === 'pending' ? 'pending' : 'unpaid';
  if (payment?.paidAt !== undefined) fine.paidAt = payment.paidAt;
  delete fine.waivedAt;
  delete fine.waivedReason;
}
