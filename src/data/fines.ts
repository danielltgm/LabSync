import { MINUTE } from '@/lib/format';

import type { Course, Fine, FineStatus, PaymentStatus, Session } from './types';

/*
 * Late-check-in fines (Sprint 4).
 *
 * - Late = checked in after start + grace period (`graceOf`). Up to and including the end of the
 *   grace period is on time.
 * - One bill per lateness: the fine's id is the attendance record's id, so it can't be issued twice.
 * - The bill carries the praktikan (nim), the meeting (sessionId, classId) and the attendance record.
 * - Approved izin, or a correction away from "Terlambat", voids an unpaid bill. Paying never changes
 *   attendance, and voiding never changes it either.
 * - Payment status comes only from the server after Midtrans confirms it (src/server/payments.ts).
 */

/** Fine per lateness when the aslab hasn't set one for the course. */
export const DEFAULT_FINE = 5000;
export const DEFAULT_GRACE_MIN = 15;

/** Grace period in force for a meeting: the course policy (aslab), else the meeting's own value. */
export function graceOf(session: Pick<Session, 'lateAfterMin'>, course?: Pick<Course, 'lateAfterMin'> | null) {
  return course?.lateAfterMin ?? session.lateAfterMin ?? DEFAULT_GRACE_MIN;
}

export function fineAmountOf(course?: Pick<Course, 'fineAmount'> | null) {
  return course?.fineAmount ?? DEFAULT_FINE;
}

/** Whole minutes after the start of the meeting (never negative). */
export function lateMinutes(session: Pick<Session, 'startsAt'>, at: number) {
  return Math.max(0, Math.ceil((at - session.startsAt) / MINUTE));
}

/** "Rp5.000" */
export function rupiah(amount: number) {
  return `Rp${Math.round(amount).toLocaleString('id-ID').replace(/,/g, '.')}`;
}

export const FINE_STATUS: Record<FineStatus, { label: string; tone: 'danger' | 'warning' | 'success' | 'neutral' }> = {
  UNPAID: { label: 'Belum dibayar', tone: 'danger' },
  PENDING: { label: 'Menunggu pembayaran', tone: 'warning' },
  PAID: { label: 'Lunas', tone: 'success' },
  VOID: { label: 'Dibatalkan', tone: 'neutral' },
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  PENDING: { label: 'Pending', tone: 'warning' },
  SUCCESS: { label: 'Berhasil', tone: 'success' },
  FAILED: { label: 'Gagal', tone: 'danger' },
};

/** Bills the praktikan still has to pay (unpaid, or a payment started but not settled). */
export const isOpenFine = (f: Pick<Fine, 'status'>) => f.status === 'UNPAID' || f.status === 'PENDING';

/**
 * Midtrans transaction_status → LabSync status. `capture` with fraud_status challenge stays pending
 * until Midtrans decides; deny/cancel/expire/failure are failures.
 */
export function mapGatewayStatus(transactionStatus: string, fraudStatus?: string): PaymentStatus {
  if (transactionStatus === 'settlement') return 'SUCCESS';
  if (transactionStatus === 'capture') return fraudStatus === 'challenge' ? 'PENDING' : fraudStatus === 'deny' ? 'FAILED' : 'SUCCESS';
  if (transactionStatus === 'pending' || transactionStatus === 'authorize') return 'PENDING';
  return 'FAILED';
}

/** Human name of a Midtrans payment_type. */
export function paymentMethodLabel(method?: string) {
  if (!method) return '';
  const known: Record<string, string> = {
    qris: 'QRIS',
    gopay: 'GoPay',
    shopeepay: 'ShopeePay',
    bank_transfer: 'Transfer bank (VA)',
    echannel: 'Mandiri Bill',
    credit_card: 'Kartu kredit',
    cstore: 'Gerai retail',
    akulaku: 'Akulaku',
  };
  return known[method] ?? method.replace(/_/g, ' ');
}
