import { Receipt } from 'lucide-react-native';
import { View } from 'react-native';

import { EmptyState, Surface } from '@/components/app/primitives';
import { PageHeader, Screen } from '@/components/app/screen';
import { paymentSessionLabel } from '@/components/payment/fine-card';
import { PaymentStatusPill } from '@/components/payment/payment-status-pill';
import { Text } from '@/components/ui/text';
import { useMe, useStore } from '@/data/store';
import { formatRupiah } from '@/lib/fine-rules';
import { formatDate, formatDateTime } from '@/lib/format';

export default function PaymentHistoryScreen() {
  const me = useMe();
  const { state } = useStore();
  const payments = me.role === 'PRAKTIKAN' ? state.payments.filter((item) => item.nim === me.nim).sort((a, b) => b.createdAt - a.createdAt) : [];
  const fineDates = new Map(state.fines.filter((fine) => fine.nim === me.nim).map((fine) => [fine.id, fine.createdAt]));

  return (
    <Screen header={<PageHeader title="Riwayat pembayaran" />}>
      {me.role !== 'PRAKTIKAN' ? <EmptyState icon={Receipt} title="Khusus praktikan" /> : (
        payments.length === 0 ? <EmptyState icon={Receipt} title="Belum ada transaksi" body="Pembayaran denda akan muncul di sini." /> : (
          payments.map((payment) => {
            const billedAt = fineDates.get(payment.fineId);
            return (
              <Surface className="gap-2 p-4" key={payment.id}>
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="font-bold">{formatRupiah(payment.amount)}</Text>
                  <PaymentStatusPill status={payment.status} />
                </View>
                <Text className="font-semibold">{paymentSessionLabel(state, payment.sessionId)}</Text>
                <Text className="text-muted-foreground text-sm">Tanggal tagihan {billedAt === undefined ? '—' : formatDate(billedAt, { year: true })}</Text>
                <Text className="text-muted-foreground text-sm">Transaksi {formatDateTime(payment.createdAt)}</Text>
                {payment.paidAt !== undefined && <Text className="text-muted-foreground text-sm">Dibayar {formatDateTime(payment.paidAt)}</Text>}
              </Surface>
            );
          })
        )
      )}
    </Screen>
  );
}
