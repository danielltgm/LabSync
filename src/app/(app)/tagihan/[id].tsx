import { router, useLocalSearchParams } from 'expo-router';
import { CalendarDays, Clock, CreditCard, Info, Receipt, RotateCcw, Timer, User } from 'lucide-react-native';
import { View } from 'react-native';

import { fineTitle, PaymentRow } from '@/components/app/fines';
import { EmptyState, MetaLine, RowDivider, RowGroup, Surface } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { AttendancePill, Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FINE_STATUS, graceOf, isOpenFine, rupiah } from '@/data/fines';
import { userByNim } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { useSessionScope, useWatch } from '@/data/use-live';
import { usePayFine } from '@/hooks/use-pay-fine';
import { formatDate, formatDateTime, formatTimeRange } from '@/lib/format';

/** One lateness bill: what it is for, its status, its payment attempts, and the pay button for the praktikan. */
export default function BillDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, checkPayment } = useStore();
  const me = useMe();
  const { pay, busy } = usePayFine();
  const fine = state.fines.find((f) => f.id === id);
  // Opened by link (asprak from a roster, aslab from the dashboard): load the bill and its meeting.
  const gotFine = useWatch('fines', !fine && id ? { coll: 'fines', ids: [id] } : null);
  const loadingScope = useSessionScope(fine?.sessionId);
  const isAslab = me.role === 'SUPERADMIN';
  useWatch('payments', isAslab && id ? { coll: 'payments', where: [['fineId', '==', id]] } : null);

  if (!fine) {
    return (
      <Screen header={<PageHeader title="Tagihan" />}>
        <EmptyState icon={Receipt} title={gotFine ? 'Tagihan tidak ditemukan' : 'Memuat tagihan…'} />
      </Screen>
    );
  }
  const { title, session, course } = fineTitle(state, fine);
  const attendance = state.attendance.find((a) => a.id === fine.attendanceId);
  const payments = state.payments.filter((p) => p.fineId === fine.id);
  const mine = fine.nim === me.nim;
  const student = userByNim(state, fine.nim);
  const st = FINE_STATUS[fine.status];
  const pending = payments.find((p) => p.status === 'PENDING');

  return (
    <Screen header={<PageHeader title="Tagihan" subtitle={title} />}>
      <Surface className="items-center gap-2 p-6">
        <Text className="text-muted-foreground font-mono text-[11px] font-bold uppercase">Denda keterlambatan</Text>
        <Text className="font-display text-[52px] font-extrabold leading-[56px]">{rupiah(fine.amount)}</Text>
        <Pill tone={st.tone} label={st.label} />
        {fine.status === 'PAID' && fine.paidAt && <Text className="text-muted-foreground text-xs">Lunas {formatDateTime(fine.paidAt)}</Text>}
        {fine.status === 'VOID' && (
          <Text className="text-muted-foreground text-center text-xs">
            Dibatalkan{fine.voidReason ? `: ${fine.voidReason}` : ''}
            {fine.voidedAt ? ` · ${formatDateTime(fine.voidedAt)}` : ''}
          </Text>
        )}
        {fine.refundDue && (
          <Text className="text-warning-ink text-center text-xs font-semibold">Sudah dibayar sebelum dibatalkan: uangnya dikembalikan aslab.</Text>
        )}
        {mine && isOpenFine(fine) && (
          <Button className="mt-2 h-12 w-full rounded-2xl" disabled={!!busy} onPress={() => void pay(fine.id)}>
            <Icon as={CreditCard} className="text-primary-foreground size-4" />
            <Text className="font-bold">{busy ? 'Membuka pembayaran…' : pending ? 'Lanjutkan pembayaran' : `Bayar ${rupiah(fine.amount)}`}</Text>
          </Button>
        )}
        {mine && isOpenFine(fine) && (
          <Text className="text-muted-foreground text-center text-xs">Midtrans bisa menambah biaya admin, tergantung metode pembayaran.</Text>
        )}
        {mine && pending && (
          <Button variant="outline" className="h-11 w-full rounded-2xl" onPress={() => void checkPayment(pending.id)}>
            <Icon as={RotateCcw} className="size-4" />
            <Text>Cek status pembayaran</Text>
          </Button>
        )}
      </Surface>

      <Section title="Rincian">
        <Surface className="gap-3 p-4">
          {!mine && <MetaLine icon={User}>{student?.name ?? fine.nim} · {fine.nim}</MetaLine>}
          <MetaLine icon={Receipt}>{course?.name ?? 'Praktikum'}{session ? ` · Pertemuan ${session.meetingNo}` : ''}</MetaLine>
          {session && (
            <MetaLine icon={CalendarDays}>
              {formatDate(session.startsAt, { weekday: true, year: true })} · {formatTimeRange(session.startsAt, session.endsAt)}
            </MetaLine>
          )}
          <MetaLine icon={Timer}>
            Terlambat {fine.lateMin} menit
            {session ? ` (toleransi ${graceOf(session, course)} menit)` : ''}
          </MetaLine>
          {attendance && (
            <View className="flex-row items-center gap-2">
              <Icon as={Clock} className="text-muted-foreground size-4" />
              <Text className="text-sm">Presensi {formatDateTime(attendance.checkedInAt)}</Text>
              <AttendancePill status={attendance.status} />
            </View>
          )}
          <MetaLine icon={Info}>Tagihan dibuat {formatDateTime(fine.createdAt)}</MetaLine>
          {session && (
            <Button variant="outline" size="sm" className="self-start rounded-full" onPress={() => router.push(`/sesi/${session.id}`)}>
              <Text>Lihat pertemuan</Text>
            </Button>
          )}
        </Surface>
      </Section>

      <Section title="Transaksi">
        {payments.length === 0 ? (
          <Surface>
            <EmptyState icon={CreditCard} title="Belum ada transaksi" body={mine ? 'Tekan Bayar untuk membuka halaman pembayaran Midtrans.' : 'Praktikan belum membuka pembayaran.'} />
          </Surface>
        ) : (
          <RowGroup>
            {payments.map((p, i) => (
              <View key={p.id}>
                {i > 0 && <RowDivider />}
                <PaymentRow state={state} payment={p} />
              </View>
            ))}
          </RowGroup>
        )}
      </Section>

      <Text className="text-muted-foreground px-1 text-xs leading-5">
        Satu keterlambatan hanya menghasilkan satu tagihan. Izin yang disetujui membatalkan denda, dan membayar denda tidak mengubah status presensi.
        {loadingScope ? ' Memuat data pertemuan…' : ''}
      </Text>
    </Screen>
  );
}
