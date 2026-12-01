import { router } from 'expo-router';
import { Building, CalendarDays, History, MapPin, Monitor, ShieldAlert, Users, Wallet } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Columns, EmptyState, RowDivider, RowGroup, StatTile, Surface } from '@/components/app/primitives';
import { LinkAction, PageHeader, Screen, Section } from '@/components/app/screen';
import { TimelineRow } from '@/components/app/session-blocks';
import { Pill } from '@/components/app/status';
import { FinanceSummaryCard } from '@/components/dashboard/finance-summary-card';
import { LabStatusList } from '@/components/dashboard/lab-status-list';
import { PeriodFilter } from '@/components/dashboard/period-filter';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { buildLabDashboard, formatRupiah, type DashboardPeriod } from '@/data/selectors-dashboard';
import { useMe, useStore } from '@/data/store';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { formatDate, formatTimeRange } from '@/lib/format';

export default function LabDashboardScreen() {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(15_000);
  const [period, setPeriod] = useState<DashboardPeriod>('week');
  const { split: wide } = useLayout();

  const snapshot = useMemo(() => buildLabDashboard(state, period, now), [state, period, now]);

  if (me.role !== 'ASLAB') {
    return (
      <Screen header={<PageHeader title="Dashboard Lab" />}>
        <Surface>
          <EmptyState
            icon={ShieldAlert}
            title="Khusus Aslab"
            body="Dashboard keberlangsungan laboratorium dan keuangan denda hanya dapat diakses oleh Aslab."
          />
        </Surface>
      </Screen>
    );
  }

  const statGrid = (
    <View className="flex-row flex-wrap gap-3">
      <StatTile
        className="min-w-[45%]"
        label="Laboratorium"
        value={snapshot.stats.totalLabs}
        hint={`${snapshot.stats.activeLabsCount} sedang digunakan`}
        icon={Building}
        tone="info"
        bright
        onPress={() => router.push('/lab')}
      />
      <StatTile
        className="min-w-[45%]"
        label="Praktikan"
        value={snapshot.stats.totalPraktikan}
        hint={`${snapshot.stats.totalClasses} kelas · ${snapshot.stats.totalAsprak} Asprak`}
        icon={Users}
        tone="brand"
        bright
        onPress={() => router.push('/kelas')}
      />
      <StatTile
        className="min-w-[45%]"
        label={`Jadwal · ${snapshot.range.shortLabel}`}
        value={snapshot.stats.liveCount + snapshot.stats.upcomingCount}
        hint={`${snapshot.stats.liveCount} berlangsung · ${snapshot.stats.upcomingCount} mendatang`}
        icon={CalendarDays}
        tone="warning"
      />
      <StatTile
        className="min-w-[45%]"
        label={`Denda lunas`}
        value={formatRupiah(snapshot.finance.paidAmount)}
        hint={`${snapshot.finance.unpaidCount + snapshot.finance.pendingCount} belum lunas`}
        icon={Wallet}
        tone="success"
      />
    </View>
  );

  const labStatusSection = (
    <Section title="Status per laboratorium" action={<LinkAction label="Kelola lab" onPress={() => router.push('/lab')} />}>
      <LabStatusList items={snapshot.labStatuses} />
    </Section>
  );

  const scheduleSection = (
    <Section
      title={`Jadwal praktikum · ${snapshot.range.shortLabel}`}
      action={<LinkAction label="Kalender" onPress={() => router.push('/jadwal')} />}
    >
      {snapshot.liveSessions.length > 0 || snapshot.upcomingSessions.length > 0 ? (
        <View>
          {[...snapshot.liveSessions, ...snapshot.upcomingSessions].map((s, i, arr) => (
            <TimelineRow key={s.id} session={s} now={now} showDate last={i === arr.length - 1} />
          ))}
        </View>
      ) : (
        <Surface>
          <EmptyState
            icon={Monitor}
            title="Tidak ada jadwal aktif"
            body={`Tidak ada sesi berlangsung atau terjadwal pada periode ${snapshot.range.shortLabel.toLowerCase()}.`}
          />
        </Surface>
      )}
    </Section>
  );

  const historySection = (
    <Section title={`Riwayat kegiatan · ${snapshot.range.shortLabel}`}>
      {snapshot.historySessions.length === 0 ? (
        <Surface>
          <EmptyState
            icon={History}
            title="Belum ada riwayat selesai"
            body={`Belum ada kegiatan praktikum yang selesai pada periode ${snapshot.range.shortLabel.toLowerCase()}.`}
          />
        </Surface>
      ) : (
        <RowGroup>
          {snapshot.historySessions.map((item, i) => {
            const { session, tally: t, rosterCount, presentCount } = item;
            return (
              <View key={session.id}>
                {i > 0 && <RowDivider />}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(`/rekap/${session.id}`)}
                  className="active:bg-accent gap-1.5 px-4 py-3.5"
                >
                  <View className="flex-row items-start justify-between gap-2">
                    <View className="min-w-0 flex-1">
                      <Text className="text-[15px] font-semibold" numberOfLines={1}>
                        {session.course.name} · {session.cls.label}
                      </Text>
                      <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                        P{session.meetingNo} · {session.topic}
                      </Text>
                    </View>
                    <Pill tone={t.rate < 75 ? 'danger' : t.rate < 85 ? 'warning' : 'success'} label={`${t.rate}% hadir`} />
                  </View>
                  <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                    <View className="flex-row items-center gap-1">
                      <Icon as={MapPin} className="text-muted-foreground size-3.5" />
                      <Text className="text-muted-foreground text-xs">{session.lab.name}</Text>
                    </View>
                    <Text className="text-muted-foreground font-mono text-xs">
                      {formatDate(session.startsAt, { short: true })} · {formatTimeRange(session.startsAt, session.endsAt)}
                    </Text>
                    <Text className="text-muted-foreground font-mono text-xs">
                      {presentCount}/{rosterCount} hadir · {t.IZIN} izin · {t.ALPHA} alpha
                    </Text>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </RowGroup>
      )}
    </Section>
  );

  const financeSection = (
    <Section title="Riwayat keuangan denda">
      <FinanceSummaryCard summary={snapshot.finance} periodLabel={snapshot.range.shortLabel} />
    </Section>
  );

  return (
    <Screen
      width="wide"
      header={<PageHeader title="Dashboard Lab" subtitle="Keberlangsungan praktikum & keuangan denda · real-time" />}
    >
      <PeriodFilter value={period} onChange={setPeriod} rangeLabel={snapshot.range.rangeLabel} />
      {statGrid}
      {wide ? (
        <Columns
          main={
            <>
              {labStatusSection}
              {scheduleSection}
              {historySection}
            </>
          }
          side={financeSection}
        />
      ) : (
        <>
          {labStatusSection}
          {scheduleSection}
          {financeSection}
          {historySection}
        </>
      )}
    </Screen>
  );
}
