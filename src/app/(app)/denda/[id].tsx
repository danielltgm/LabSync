import { useLocalSearchParams } from 'expo-router';
import { Wallet } from 'lucide-react-native';
import { View } from 'react-native';

import { EmptyState, Surface } from '@/components/app/primitives';
import { PageHeader, Screen } from '@/components/app/screen';
import { paymentSessionLabel } from '@/components/payment/fine-card';
import { MidtransCheckout } from '@/components/payment/midtrans-checkout';
import { PaymentStatusPill } from '@/components/payment/payment-status-pill';
import { Text } from '@/components/ui/text';
import { useMe, useStore } from '@/data/store';
import { formatRupiah } from '@/lib/fine-rules';
import { formatDateTime } from '@/lib/format';

export default function FineDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, demo } = useStore();
  const me = useMe();
  const fine = me.role === 'PRAKTIKAN' ? state.fines.find((item) => item.id === id && item.nim === me.nim) : undefined;
  const attendance = state.attendance.find((item) => item.id === fine?.attendanceId && item.nim === me.nim);
  const payment = state.payments.find((item) => item.id === fine?.latestOrderId && item.nim === me.nim);

  return (
    <Screen header={<PageHeader title="Detail tagihan" />}>
      {!fine ? <EmptyState icon={Wallet} title="Tagihan tidak ditemukan" /> : (
        <>
          <Surface className="gap-3 p-5">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="font-display text-3xl font-extrabold">{formatRupiah(fine.amount)}</Text>
              <PaymentStatusPill status={fine.status} />
            </View>
            <Text className="font-semibold">{paymentSessionLabel(state, fine.sessionId)}</Text>
            <Text className="text-muted-foreground text-sm">Tagihan dibuat {formatDateTime(fine.createdAt)}</Text>
            {attendance && <Text className="text-muted-foreground text-sm">Waktu presensi {formatDateTime(attendance.checkedInAt)}</Text>}
            {fine.waivedReason && <Text className="text-muted-foreground text-sm">{fine.waivedReason}</Text>}
            {payment && <View className="flex-row flex-wrap items-center gap-2"><Text className="text-sm">Pembayaran terakhir</Text><PaymentStatusPill status={payment.status} /></View>}
          </Surface>
          {(fine.status === 'unpaid' || fine.status === 'pending') && <MidtransCheckout key={fine.id} fine={fine} demo={demo} />}
        </>
      )}
    </Screen>
  );
}
