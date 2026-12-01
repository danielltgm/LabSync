import { router } from 'expo-router';
import { ChevronRight, Receipt } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { IconTile, ListRow } from '@/components/app/primitives';
import { Pill } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { DemoState } from '@/data/demo-seed';
import { FINE_STATUS, isOpenFine, PAYMENT_STATUS, paymentMethodLabel, rupiah } from '@/data/fines';
import { useMe, useStore } from '@/data/store';
import type { Fine, Payment } from '@/data/types';
import { formatDate, formatDateTime } from '@/lib/format';

/** "Pemrograman Aplikasi Bergerak · P8" for a fine or payment (placeholders while loading). */
export function fineTitle(state: DemoState, item: Pick<Fine, 'sessionId' | 'classId'>) {
  const session = state.sessions.find((s) => s.id === item.sessionId);
  const cls = state.classes.find((c) => c.id === item.classId);
  const course = cls && state.courses.find((c) => c.id === cls.courseId);
  return {
    title: `${course?.name ?? 'Praktikum'}${session ? ` · P${session.meetingNo}` : ''}`,
    session,
    cls,
    course,
  };
}

export function FineRow({ state, fine, showName }: { state: DemoState; fine: Fine; showName?: string }) {
  const { title, session } = fineTitle(state, fine);
  const st = FINE_STATUS[fine.status];
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/tagihan/${fine.id}`)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
      <IconTile icon={Receipt} tone={st.tone} size="sm" />
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-[15px] font-semibold" numberOfLines={1}>{showName ?? title}</Text>
        <Text className="text-muted-foreground text-[13px]" numberOfLines={2}>
          {showName ? `${title} · ` : ''}
          {session ? `${formatDate(session.startsAt, { weekday: true, short: true })} · ` : ''}terlambat {fine.lateMin} mnt
        </Text>
        <View className="flex-row">
          <Pill tone={st.tone} label={fine.refundDue ? 'Perlu dikembalikan' : st.label} />
        </View>
      </View>
      <Text className="font-display text-lg font-extrabold">{rupiah(fine.amount)}</Text>
      <Icon as={ChevronRight} className="text-muted-foreground size-4" />
    </Pressable>
  );
}

export function PaymentRow({ state, payment, showName }: { state: DemoState; payment: Payment; showName?: string }) {
  const { title } = fineTitle(state, payment);
  const st = PAYMENT_STATUS[payment.status];
  const method = paymentMethodLabel(payment.method);
  const fee = (payment.paidAmount ?? payment.amount) - payment.amount;
  return (
    <ListRow
      title={showName ?? title}
      subtitle={`${showName ? `${title} · ` : ''}${formatDateTime(payment.settledAt ?? payment.updatedAt)}${method ? ` · ${method}` : ''}\n${payment.id}`}
      trailing={
        <View className="items-end gap-1">
          <Text className="font-semibold">{rupiah(payment.amount + Math.max(fee, 0))}</Text>
          {fee > 0 && <Text className="text-muted-foreground text-[11px]">termasuk biaya admin {rupiah(fee)}</Text>}
          <Pill tone={st.tone} label={st.label} />
        </View>
      }
      onPress={() => router.push(`/tagihan/${payment.fineId}`)}
    />
  );
}

/** Beranda: shown only while this account has bills to pay. */
export function FineBanner() {
  const { state } = useStore();
  const me = useMe();
  const open = state.fines.filter((f) => f.nim === me.nim && isOpenFine(f));
  if (!open.length) return null;
  const total = open.reduce((sum, f) => sum + f.amount, 0);
  const pending = open.some((f) => f.status === 'PENDING');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Tagihan denda ${rupiah(total)}`}
      onPress={() => router.push(open.length === 1 ? `/tagihan/${open[0].id}` : '/tagihan')}
      className="bg-ink flex-row items-center gap-3 rounded-[24px] p-4 active:opacity-90"
    >
      <View className="bg-coral size-11 items-center justify-center rounded-2xl">
        <Icon as={Receipt} className="text-on-bright size-5" strokeWidth={2.4} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-ink-foreground font-display text-xl font-extrabold uppercase leading-6">Denda {rupiah(total)}</Text>
        <Text className="text-ink-muted text-[13px] font-medium" numberOfLines={1}>
          {pending ? 'Pembayaran belum selesai · ketuk untuk lanjut' : `${open.length} keterlambatan · bayar lewat Midtrans`}
        </Text>
      </View>
      <Icon as={ChevronRight} className="text-ink-foreground size-5" strokeWidth={2.4} />
    </Pressable>
  );
}
