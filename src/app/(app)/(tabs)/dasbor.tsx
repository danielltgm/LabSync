import { router } from 'expo-router';
import { Building, CalendarClock, ChevronLeft, ChevronRight, ClipboardList, History, LayoutDashboard, MapPin, Receipt, Scale, Upload, Users, Wallet } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { FineRow, PaymentRow } from '@/components/app/fines';
import { EmptyState, IconTile, ListRow, RowDivider, RowGroup, Segmented, StatTile, Surface } from '@/components/app/primitives';
import { LinkAction, Screen, Section, TabTitle } from '@/components/app/screen';
import { TimelineRow } from '@/components/app/session-blocks';
import { Pill, SessionStatusPill } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { isOpenFine, rupiah } from '@/data/fines';
import type { Spec } from '@/data/live';
import { viewSession } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import { useCount, useDocs, useSessionsBetween, useWatch } from '@/data/use-live';
import { useNow } from '@/hooks/use-now';
import { addMonths, DAY, formatDate, formatTime, formatTimeRange, monthName, startOfDay, startOfMonth } from '@/lib/format';
import { cn } from '@/lib/utils';

type Period = 'hari' | 'minggu' | 'bulan';

/** [from, to) of the period containing `anchor`; weeks start on Monday. */
function rangeOf(period: Period, anchor: number): [number, number] {
  if (period === 'hari') return [startOfDay(anchor), startOfDay(anchor) + DAY];
  if (period === 'minggu') {
    const day = startOfDay(anchor);
    const from = day - ((new Date(day).getDay() + 6) % 7) * DAY;
    return [from, from + 7 * DAY];
  }
  const from = startOfMonth(anchor);
  return [from, addMonths(from, 1)];
}

function shift(period: Period, anchor: number, dir: 1 | -1) {
  if (period === 'hari') return anchor + dir * DAY;
  if (period === 'minggu') return anchor + dir * 7 * DAY;
  return addMonths(startOfMonth(anchor), dir);
}

function periodLabel(period: Period, [from, to]: [number, number]) {
  if (period === 'hari') return formatDate(from, { weekday: true, year: true });
  if (period === 'minggu') return `${formatDate(from, { short: true })} – ${formatDate(to - DAY, { short: true, year: true })}`;
  return monthName(from, { year: true });
}

/**
 * Aslab dashboard: every lab (room) and class, from the sessions, fines and payments stored in
 * Firebase, for a day, week or month. Reads only that period (plus open sessions and open bills).
 */
export default function Dashboard() {
  const { state, demo } = useStore();
  const me = useMe();
  const now = useNow(30_000);
  const [period, setPeriod] = useState<Period>('minggu');
  const [anchor, setAnchor] = useState(now);
  const range = useMemo(() => rangeOf(period, anchor), [period, anchor]);
  const [from, to] = range;
  const isAslab = me.role === 'SUPERADMIN';

  // Meetings of the period (every class), plus everything open now (always loaded).
  const sessionsReady = useSessionsBetween(from, to, undefined, isAslab);
  // Fines and payments: settled payments of the period, bills issued in it, and every open bill.
  const paidSpec: Spec | null = isAslab ? { coll: 'payments', where: [['status', '==', 'SUCCESS'], ['settledAt', '>=', from], ['settledAt', '<', to]], orderBy: ['settledAt', 'desc'], limit: 200 } : null;
  const finesSpec: Spec | null = isAslab ? { coll: 'fines', where: [['createdAt', '>=', from], ['createdAt', '<', to]], orderBy: ['createdAt', 'desc'], limit: 300 } : null;
  const openSpec: Spec | null = isAslab ? { coll: 'fines', where: [['status', 'in', ['UNPAID', 'PENDING']]], orderBy: ['createdAt', 'desc'], limit: 200 } : null;
  useWatch('payments', paidSpec);
  useWatch('fines', finesSpec);
  useWatch('fines', openSpec);
  const openCount = useCount(isAslab ? { coll: 'fines', where: [['status', 'in', ['UNPAID', 'PENDING']]] } : null);
  const praktikanCount = useCount(isAslab ? { coll: 'users', where: [['role', '==', 'PRAKTIKAN']] } : null);

  const sessions = useMemo(
    () => state.sessions.filter((s) => s.startsAt >= from && s.startsAt < to && s.status !== 'DIBATALKAN').map((s) => viewSession(state, s)).sort((a, b) => a.startsAt - b.startsAt),
    [state, from, to],
  );
  const live = useMemo(() => state.sessions.filter((s) => s.status === 'DIBUKA').map((s) => viewSession(state, s)), [state]);
  const upcoming = sessions.filter((s) => s.status === 'TERJADWAL' && s.startsAt > now);
  const history = sessions.filter((s) => s.status === 'SELESAI').reverse();
  const cancelled = state.sessions.filter((s) => s.startsAt >= from && s.startsAt < to && s.status === 'DIBATALKAN').length;

  const paid = state.payments.filter((p) => p.status === 'SUCCESS' && (p.settledAt ?? p.updatedAt) >= from && (p.settledAt ?? p.updatedAt) < to).sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0));
  const income = paid.reduce((sum, p) => sum + p.amount, 0);
  const issued = state.fines.filter((f) => f.createdAt >= from && f.createdAt < to);
  const open = state.fines.filter(isOpenFine).sort((a, b) => b.createdAt - a.createdAt);
  const outstanding = open.reduce((sum, f) => sum + f.amount, 0);
  const refunds = state.fines.filter((f) => f.refundDue);
  // Names for the finance lists.
  useDocs('users', 'users', [...paid.map((p) => p.nim), ...open.slice(0, 12).map((f) => f.nim)]);
  const nameOf = (nim: string) => state.users.find((u) => u.nim === nim)?.name ?? nim;
  const students = useMemo(() => new Set(state.classes.flatMap((c) => c.studentNims)).size, [state.classes]);

  if (!isAslab) {
    return (
      <Screen tabs>
        <TabTitle title="Dasbor" />
        <EmptyState icon={LayoutDashboard} title="Khusus aslab" body="Dasbor keberlangsungan lab hanya untuk asisten laboratorium." />
      </Screen>
    );
  }

  return (
    <Screen tabs>
      <TabTitle eyebrow="Keberlangsungan laboratorium" title="Dasbor" />

      <Surface className="gap-3 p-3">
        <Segmented
          value={period}
          onChange={(p) => {
            setPeriod(p);
            setAnchor(now);
          }}
          options={[
            { value: 'hari', label: 'Hari' },
            { value: 'minggu', label: 'Minggu' },
            { value: 'bulan', label: 'Bulan' },
          ]}
        />
        <View className="flex-row items-center gap-2">
          <Pressable accessibilityRole="button" accessibilityLabel="Sebelumnya" onPress={() => setAnchor((a) => shift(period, a, -1))} className="bg-muted size-10 items-center justify-center rounded-full active:opacity-80">
            <Icon as={ChevronLeft} className="size-5" />
          </Pressable>
          <Pressable className="min-w-0 flex-1 items-center" onPress={() => setAnchor(now)}>
            <Text className="font-semibold" numberOfLines={1}>{periodLabel(period, range)}</Text>
            {!(now >= from && now < to) && <Text className="text-primary text-[11px] font-semibold">Ketuk untuk kembali ke sekarang</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Berikutnya" onPress={() => setAnchor((a) => shift(period, a, 1))} className="bg-muted size-10 items-center justify-center rounded-full active:opacity-80">
            <Icon as={ChevronRight} className="size-5" />
          </Pressable>
        </View>
      </Surface>

      <View className="flex-row flex-wrap gap-3">
        <StatTile className="min-w-[45%]" label="Laboratorium" value={state.classes.length} hint={`kelas · ${state.labs.length} ruang`} icon={ClipboardList} bright onPress={() => router.push('/kelas')} />
        <StatTile className="min-w-[45%]" label="Praktikan" value={students} hint={praktikanCount !== null ? `terdaftar · ${praktikanCount} akun` : 'terdaftar di kelas'} icon={Users} tone="info" onPress={() => router.push('/admin')} />
        <StatTile
          className="min-w-[45%]"
          label="Pertemuan"
          value={sessionsReady || demo ? sessions.length : '–'}
          hint={`${history.length} selesai · ${live.length} berjalan${cancelled ? ` · ${cancelled} batal` : ''}`}
          icon={CalendarClock}
          tone="success"
        />
        <StatTile className="min-w-[45%]" label="Denda masuk" value={rupiah(income)} hint={`${paid.length} transaksi`} icon={Wallet} tone="warning" bright />
      </View>

      <Section title="Sedang berlangsung" action={<LinkAction label="Peta" onPress={() => router.push('/peta')} />}>
        {live.length ? (
          <View>
            {live.map((s, i) => (
              <TimelineRow key={s.id} session={s} now={now} last={i === live.length - 1} />
            ))}
          </View>
        ) : (
          <Surface>
            <EmptyState icon={Building} title="Semua lab kosong" body="Belum ada sesi yang dibuka asprak saat ini." />
          </Surface>
        )}
      </Section>

      <Section title="Status per ruang lab" action={<LinkAction label="Kelola" onPress={() => router.push('/lab')} />}>
        <RowGroup>
          {state.labs.map((lab, i) => {
            const inUse = live.find((s) => s.labId === lab.id);
            const inPeriod = sessions.filter((s) => s.labId === lab.id);
            const next = inPeriod.find((s) => s.status === 'TERJADWAL' && s.startsAt > now);
            return (
              <View key={lab.id}>
                {i > 0 && <RowDivider />}
                <ListRow
                  leading={<IconTile icon={MapPin} tone={inUse ? 'success' : 'neutral'} size="sm" />}
                  title={lab.name}
                  subtitle={`${lab.building}, ${lab.floor} · radius ${lab.radiusM} m\n${inUse ? `Dipakai: ${inUse.title}` : next ? `Berikutnya ${formatDate(next.startsAt, { weekday: true, short: true })} ${formatTime(next.startsAt)} · ${next.cls.label}` : 'Tidak ada jadwal lagi di periode ini'}`}
                  trailing={<Pill tone={inUse ? 'success' : 'neutral'} label={inUse ? 'Dipakai' : `${inPeriod.length} sesi`} />}
                  onPress={() => router.push(`/lab/${lab.id}`)}
                />
              </View>
            );
          })}
        </RowGroup>
      </Section>

      <Section title={`Jadwal mendatang · ${upcoming.length}`} action={<LinkAction label="Kalender" onPress={() => router.push('/jadwal')} />}>
        {upcoming.length ? (
          <RowGroup>
            {upcoming.slice(0, 10).map((s, i) => (
              <View key={s.id}>
                {i > 0 && <RowDivider />}
                <ListRow
                  title={s.title}
                  subtitle={`${formatDate(s.startsAt, { weekday: true, short: true })} · ${formatTimeRange(s.startsAt, s.endsAt)} · ${s.lab.name}\nP${s.meetingNo} ${s.topic} · ${s.assistants.map((a) => a.name.split(' ')[0]).join(', ') || 'belum ada asprak'}`}
                  trailing={s.changeNote ? <Pill tone="warning" label="Berubah" /> : undefined}
                  onPress={() => router.push(`/sesi/${s.id}`)}
                />
              </View>
            ))}
          </RowGroup>
        ) : (
          <Surface>
            <EmptyState icon={CalendarClock} title="Tidak ada jadwal" body="Tidak ada pertemuan terjadwal di sisa periode ini." />
          </Surface>
        )}
      </Section>

      <Section title={`Riwayat kegiatan · ${history.length}`}>
        {history.length ? (
          <RowGroup>
            {history.slice(0, 15).map((s, i) => (
              <View key={s.id}>
                {i > 0 && <RowDivider />}
                <ListRow
                  title={s.title}
                  subtitle={`${formatDate(s.startsAt, { weekday: true, short: true })} · ${formatTimeRange(s.startsAt, s.endsAt)} · ${s.lab.name}${s.cls.stats ? ` · rata-rata hadir ${s.cls.stats.rate}%` : ''}`}
                  trailing={<SessionStatusPill status={s.status} />}
                  onPress={() => router.push(`/rekap/${s.id}`)}
                />
              </View>
            ))}
          </RowGroup>
        ) : (
          <Surface>
            <EmptyState icon={History} title="Belum ada kegiatan selesai" body="Pertemuan yang sudah ditutup di periode ini muncul di sini." />
          </Surface>
        )}
      </Section>

      <Section title="Keuangan denda">
        <View className="flex-row gap-3">
          <Surface className="min-w-0 flex-1 gap-1 p-4">
            <Text className="text-muted-foreground text-xs font-semibold">Masuk periode ini</Text>
            <Text className="font-display text-2xl font-extrabold">{rupiah(income)}</Text>
            <Text className="text-muted-foreground text-xs">{issued.length} denda baru ({rupiah(issued.reduce((s, f) => s + f.amount, 0))})</Text>
          </Surface>
          <Surface className="min-w-0 flex-1 gap-1 p-4">
            <Text className="text-muted-foreground text-xs font-semibold">Belum dibayar</Text>
            <Text className={cn('font-display text-2xl font-extrabold', outstanding > 0 && 'text-danger-ink')}>{rupiah(outstanding)}</Text>
            <Text className="text-muted-foreground text-xs">{openCount ?? open.length} tagihan terbuka · semua periode</Text>
          </Surface>
        </View>
        {refunds.length > 0 && (
          <Surface className="flex-row items-center gap-3 p-4">
            <Icon as={Scale} className="text-warning-ink size-5" />
            <Text className="min-w-0 flex-1 text-sm">{refunds.length} denda sudah dibayar lalu dibatalkan (izin disetujui): uangnya perlu dikembalikan.</Text>
          </Surface>
        )}
        <Text className="text-muted-foreground px-1 text-xs font-semibold uppercase">Transaksi berhasil</Text>
        {paid.length ? (
          <RowGroup>
            {paid.slice(0, 12).map((p, i) => (
              <View key={p.id}>
                {i > 0 && <RowDivider />}
                <PaymentRow state={state} payment={p} showName={nameOf(p.nim)} />
              </View>
            ))}
          </RowGroup>
        ) : (
          <Surface>
            <EmptyState icon={Wallet} title="Belum ada pembayaran" body="Pembayaran denda yang lunas di periode ini muncul di sini." />
          </Surface>
        )}
        {open.length > 0 && (
          <>
            <Text className="text-muted-foreground px-1 text-xs font-semibold uppercase">Tunggakan terbaru</Text>
            <RowGroup>
              {open.slice(0, 8).map((f, i) => (
                <View key={f.id}>
                  {i > 0 && <RowDivider />}
                  <FineRow state={state} fine={f} showName={nameOf(f.nim)} />
                </View>
              ))}
            </RowGroup>
          </>
        )}
      </Section>

      <Section title="Kelola">
        <View className="flex-row flex-wrap gap-3">
          {[
            { label: 'Impor kelas', hint: 'Banyak kelas satu mata kuliah', icon: Upload, href: '/impor/kelas' as const },
            { label: 'Impor praktikan', hint: 'Ke satu kelas', icon: Users, href: '/impor/praktikan' as const },
            { label: 'Impor asprak', hint: 'Ke satu kelas', icon: Users, href: '/impor/asprak' as const },
            { label: 'Kebijakan', hint: 'Toleransi & denda', icon: Receipt, href: '/kebijakan' as const },
            { label: 'Ruang lab', hint: 'Lokasi, titik, radius', icon: Building, href: '/lab' as const },
          ].map((a) => (
            <Pressable key={a.label} accessibilityRole="button" onPress={() => router.push(a.href)} className="bg-card min-w-[45%] flex-1 flex-row items-center gap-3 rounded-[22px] p-4 active:opacity-85">
              <IconTile icon={a.icon} size="sm" />
              <View className="min-w-0 flex-1">
                <Text className="font-semibold" numberOfLines={1}>{a.label}</Text>
                <Text className="text-muted-foreground text-xs" numberOfLines={1}>{a.hint}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </Section>
    </Screen>
  );
}
