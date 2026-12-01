import { Pill, type Tone } from '@/components/app/status';
import type { FineStatus, PaymentStatus } from '@/data/types';

const STATUS: Record<FineStatus | PaymentStatus, { label: string; tone: Tone }> = {
  unpaid: { label: 'Belum dibayar', tone: 'warning' },
  pending: { label: 'Menunggu pembayaran', tone: 'info' },
  paid: { label: 'Lunas', tone: 'success' },
  waived: { label: 'Dibebaskan', tone: 'neutral' },
  success: { label: 'Berhasil', tone: 'success' },
  failed: { label: 'Gagal', tone: 'danger' },
};

export function PaymentStatusPill({ status }: { status: FineStatus | PaymentStatus }) {
  return <Pill {...STATUS[status]} dot />;
}
