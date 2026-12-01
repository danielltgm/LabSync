import { router, type Href } from 'expo-router';
import {
  ArrowRight,
  Building,
  CalendarClock,
  CircleExclamationPoint,
  CircleStop,
  ClipboardList,
  LayoutDashboard,
  Monitor,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ConfirmDialog } from '@/components/app/confirm';
import { HomeHeader } from '@/components/app/home-header';
import { Shortcuts } from '@/components/app/nav-customizer';
import { Mascot } from '@/components/app/mascot';
import { Avatar, Columns, EmptyState, ListRow, RowDivider, RowGroup, StatTile, Surface } from '@/components/app/primitives';
import { LinkAction, Screen, Section } from '@/components/app/screen';
import { SessionHero, TimelineRow } from '@/components/app/session-blocks';
import { Pill, type Tone } from '@/components/app/status';
import { FinanceSummaryCard } from '@/components/dashboard/finance-summary-card';
import { LabStatusList } from '@/components/dashboard/lab-status-list';
import { PeriodFilter } from '@/components/dashboard/period-filter';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { attendanceFor, classMatrix, focusSessions, leaveFor, sessionsForUser, studentStats, userByNim, viewSession } from '@/data/selectors';
import { buildLabDashboard, formatRupiah, type DashboardPeriod } from '@/data/selectors-dashboard';
import { useMe, useStore } from '@/data/store';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { DAY, isSameDay, relativeDay, relativeTime, startOfDay } from '@/lib/format';
import { cn } from '@/lib/utils';

export default function HomeScreen() {
  const me = useMe();
  if (me.role === 'ASLAB') return <AslabHome />;
  if (me.role === 'ASPRAK') return <AsprakHome />;
  return <StudentHome />;
}

/* ---------------------------------------------------------------- Student */

function StudentHome() {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(1000);
  const sessions = useMemo(() => sessionsForUser(state, me), [state, me]);
  const { live, upcoming } = focusSessions(sessions, now);
  const liveTodo = live.find((s) => !attendanceFor(state, s.id, me.nim)) ?? live[0];
  const hero = liveTodo ?? upcoming[0];
  const today = sessions.filter((s) => isSameDay(s.startsAt, now));
  const later = upcoming.filter((s) => !isSameDay(s.startsAt, now)).slice(0, 3);
  const stats = useMemo(() => studentStats(state, me.nim), [state, me.nim]);
  const pendingLeaves = state.leaves.filter((l) => l.nim === me.nim && l.decision === 'pending').length;
  const atRisk = stats.perClass.filter((p) => p.tally.rate < 80);
  const weekCount = sessions.filter((s) => s.startsAt >= startOfDay(now) && s.startsAt < startOfDay(now) + 7 * DAY).length;
  const { split: wide } = useLayout();

  const heroCard = hero ? (
    <SessionHero session={hero} now={now} role="PRAKTIKAN" record={attendanceFor(state, hero.id, me.nim)} />
  ) : (
    <Surface>
      <EmptyState icon={Monitor} title="Tidak ada praktikum terjadwal" body="Jadwal baru akan muncul di sini." />
    </Surface>
  );

  // Side column on wide screens is narrow: wrap to 2 + 1 so labels are not truncated.
  const statRow = (
    <View className={cn('flex-row gap-3', wide && 'flex-wrap')}>
      <StatTile className={wide ? 'min-w-[40%]' : undefined}
        label="Kehadiran"
        value={`${stats.overall.rate}%`}
        hint={`${stats.overall.HADIR + stats.overall.TERLAMBAT}/${stats.overall.total} sesi`}
        tone={stats.overall.rate >= 80 ? 'brand' : 'danger'}
        bright
        onPress={() => router.push('/riwayat')}
      />
      <StatTile className={wide ? 'min-w-[40%]' : undefined} label="Izin aktif" value={pendingLeaves} hint="menunggu" tone="warning" bright onPress={() => router.push('/izin')} />
      <StatTile className={wide ? 'min-w-[40%]' : undefined} label="Minggu ini" value={weekCount} hint="sesi" tone="info" onPress={() => router.push('/jadwal')} />
    </View>
  );

  const riskBanner = atRisk.length > 0 && (
    <Pressable
      onPress={() => router.push('/riwayat')}
      className="bg-mustard flex-row items-start gap-3 rounded-[24px] p-4 active:opacity-90"
    >
      <Icon as={CircleExclamationPoint} className="text-on-bright mt-0.5 size-6" strokeWidth={2.4} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-on-bright font-display text-xl font-extrabold uppercase leading-6">Kehadiran mendekati batas</Text>
        <Text className="text-on-bright text-[13px] font-medium leading-5">
          {atRisk.map((p) => `${p.course.name} ${p.tally.rate}%`).join(', ')}. Minimal 75% untuk ikut responsi.
        </Text>
      </View>
    </Pressable>
  );

  const todaySection = (
    <Section title="Hari ini" action={<LinkAction label="Lihat jadwal" onPress={() => router.push('/jadwal')} />}>
      {today.length ? (
        <View>
          {today.map((s, i) => (
            <TimelineRow
              key={s.id}
              session={s}
              now={now}
              record={attendanceFor(state, s.id, me.nim)}
              leave={leaveFor(state, s.id, me.nim)}
              last={i === today.length - 1}
            />
          ))}
        </View>
      ) : (
        <Surface>
          <EmptyState icon={Sparkles} title="Hari ini bebas praktikum" body="Gunakan waktunya untuk mengerjakan laporan." />
        </Surface>
      )}
    </Section>
  );

  const laterSection = later.length > 0 && (
    <Section title="Berikutnya">
      <RowGroup>
        {later.map((s, i) => (
          <View key={s.id}>
            {i > 0 && <RowDivider />}
            <ListRow
              title={s.course.name}
              subtitle={`${relativeDay(s.startsAt, now)} · P${s.meetingNo} ${s.topic}`}
              leading={<DateBadge ms={s.startsAt} />}
              trailing={s.changeNote ? <Pill tone="warning" label="Berubah" /> : undefined}
              onPress={() => router.push(`/sesi/${s.id}`)}
            />
          </View>
        ))}
      </RowGroup>
    </Section>
  );

  const shortcuts = <Shortcuts />;

  return (
    <Screen tabs>
      <HomeHeader now={now} />
      {wide ? (
        <Columns
          main={
            <>
              {heroCard}
              {riskBanner}
              {todaySection}
            </>
          }
          side={
            <>
              {statRow}
              {laterSection}
              {shortcuts}
            </>
          }
        />
      ) : (
        <>
          {heroCard}
          {statRow}
          {riskBanner}
          {todaySection}
          {laterSection}
          {shortcuts}
        </>
      )}
    </Screen>
  );
}

/* ----------------------------------------------------------------- Asprak */

function AsprakHome() {
  const { state, openSession, closeSession, toast } = useStore();
  const me = useMe();
  const now = useNow(1000);
  const [confirmAction, setConfirmAction] = useState<'open' | 'close' | null>(null);
  const sessions = useMemo(() => sessionsForUser(state, me), [state, me]);
  const { live, upcoming } = focusSessions(sessions, now);
  const hero = live[0] ?? upcoming[0];
  const myClasses = useMemo(() => state.classes.filter((c) => c.assistantNims.includes(me.nim)), [state.classes, me.nim]);
  const classIds = useMemo(() => new Set(myClasses.map((c) => c.id)), [myClasses]);
  const pending = useMemo(
    () =>
      state.leaves
        .filter((l) => l.decision === 'pending')
        .map((l) => {
          const raw = state.sessions.find((s) => s.id === l.sessionId);
          return raw ? { leave: l, session: viewSession(state, raw) } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null && classIds.has(x.session.classId))
        .sort((a, b) => b.leave.submittedAt - a.leave.submittedAt),
    [state, classIds],
  );
  const today = sessions.filter((s) => isSameDay(s.startsAt, now));
  const rosterSize = hero ? hero.cls.studentNims.length : 0;
  const checkedIn = hero
    ? state.attendance.filter((a) => a.sessionId === hero.id && (a.status === 'HADIR' || a.status === 'TERLAMBAT')).length
    : 0;
  const flagged = hero ? state.attempts.filter((a) => a.sessionId === hero.id && !a.ok).length : 0;
  const { split: wide } = useLayout();

  const heroCard = hero ? (
    <View className="gap-3">
      <SessionHero session={hero} now={now} role="ASPRAK" checkedInCount={checkedIn} rosterSize={live.length ? rosterSize : undefined} />
      <View className="flex-row gap-2">
        {hero.status === 'TERJADWAL' && (
          <Button className="h-12 flex-1 rounded-2xl" onPress={() => setConfirmAction('open')}>
            <Icon as={Play} className="text-primary-foreground size-4" />
            <Text>Buka sesi sekarang</Text>
          </Button>
        )}
        {hero.status === 'DIBUKA' && (
          <Button variant="destructive" className="h-12 flex-1 rounded-2xl" onPress={() => setConfirmAction('close')}>
            <Icon as={CircleStop} className="size-4 text-white" />
            <Text>Tutup sesi</Text>
          </Button>
        )}
        <Button variant="outline" className="h-12 flex-1 rounded-2xl" onPress={() => router.push(`/rekap/${hero.id}`)}>
          <Icon as={Users} className="size-4" />
          <Text>Pantau presensi</Text>
        </Button>
      </View>
    </View>
  ) : (
    <Surface>
      <EmptyState
        icon={CalendarClock}
        title="Belum ada sesi terjadwal"
        body="Jadwal pertemuan kelas tanggung jawabmu akan muncul di sini setelah diatur oleh Aslab."
      />
    </Surface>
  );

  // Side column on wide screens is narrow: wrap to 2 + 1 so labels are not truncated.
  const statRow = (
    <View className={cn('flex-row gap-3', wide && 'flex-wrap')}>
      <StatTile className={wide ? 'min-w-[40%]' : undefined} label="Izin masuk" value={pending.length} hint="menunggu review" tone="warning" bright onPress={() => router.push('/izin')} />
      <StatTile className={wide ? 'min-w-[40%]' : undefined}
        label="Kelas saya"
        value={myClasses.length}
        hint={`${myClasses.reduce((s, c) => s + c.studentNims.length, 0)} praktikan`}
        tone="brand"
        onPress={() => router.push('/kelas')}
      />
      <StatTile className={wide ? 'min-w-[40%]' : undefined}
        label="Ditolak sistem"
        value={flagged}
        hint="sesi aktif"
        tone="danger"
        bright
        onPress={() => hero && router.push(`/rekap/${hero.id}`)}
      />
    </View>
  );

  const reviewSection = pending.length > 0 && (
    <Section title="Izin menunggu review" action={<LinkAction label="Semua izin" onPress={() => router.push('/izin')} />}>
      <RowGroup>
        {pending.slice(0, 3).map(({ leave, session }, i) => {
          const student = userByNim(state, leave.nim);
          return (
            <View key={leave.id}>
              {i > 0 && <RowDivider />}
              <ListRow
                title={student?.name ?? leave.nim}
                subtitle={`${leave.category ?? 'Belum dikategorikan'} · ${session.course.name} P${session.meetingNo} · ${relativeTime(leave.submittedAt, now)}`}
                leading={<Avatar name={student?.name ?? '?'} size="sm" />}
                onPress={() => router.push(`/izin/${leave.id}`)}
              />
            </View>
          );
        })}
      </RowGroup>
    </Section>
  );

  const todaySection = (
    <Section title="Jadwal hari ini" action={<LinkAction label="Kalender" onPress={() => router.push('/jadwal')} />}>
      {today.length ? (
        <View>
          {today.map((s, i) => (
            <TimelineRow key={s.id} session={s} now={now} last={i === today.length - 1} />
          ))}
        </View>
      ) : (
        <Surface>
          <EmptyState icon={Sparkles} title="Tidak ada sesi hari ini" />
        </Surface>
      )}
    </Section>
  );

  const manage = <Shortcuts />;

  return (
    <Screen tabs>
      <HomeHeader now={now} />
      {wide ? (
        <Columns
          main={
            <>
              {heroCard}
              {todaySection}
            </>
          }
          side={
            <>
              {statRow}
              {reviewSection}
              {manage}
            </>
          }
        />
      ) : (
        <>
          {heroCard}
          {statRow}
          {reviewSection}
          {todaySection}
          {manage}
        </>
      )}
      <ConfirmDialog
        open={confirmAction === 'open'}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Buka sesi sekarang?"
        body={hero ? `${hero.course.name} ${hero.cls.label} P${hero.meetingNo}. ${hero.cls.studentNims.length} praktikan akan langsung bisa presensi.` : ''}
        confirmLabel="Buka sesi"
        onConfirm={() => {
          if (!hero) return;
          void openSession(hero.id).then((count) => {
            toast({ title: 'Sesi dibuka', body: `Notifikasi terkirim ke ${count} praktikan.`, tone: 'success' });
          });
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'close'}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Tutup sesi sekarang?"
        body="Praktikan yang belum presensi akan dicatat alpha, kecuali izinnya disetujui."
        confirmLabel="Tutup sesi"
        destructive
        onConfirm={() => {
          if (!hero) return;
          void closeSession(hero.id).then(() => {
            toast({ title: 'Sesi ditutup', body: 'Status sesi disinkronkan ke praktikan.', tone: 'success' });
          });
        }}
      />
    </Screen>
  );
}

/* ------------------------------------------------------------------ Aslab */

function AslabHome() {
  const { state } = useStore();
  const now = useNow(5000);
  const [period, setPeriod] = useState<DashboardPeriod>('week');
  const dashboard = useMemo(() => buildLabDashboard(state, period, now), [state, period, now]);

  const heroCard = (
    <Surface className="bg-ink gap-4 overflow-hidden p-5">
      <View className="absolute -bottom-20 -right-16 size-60 rounded-full border-[28px] border-white/5" />
      <View className="flex-row items-end gap-2">
        <View className="min-w-0 flex-1 gap-2">
          <View className="bg-mustard flex-row items-center gap-1.5 self-start rounded-full px-3 py-1.5">
            <Icon as={ShieldCheck} className="text-on-bright size-3.5" strokeWidth={2.4} />
            <Text className="text-on-bright font-mono text-[11px] font-bold uppercase">Aslab</Text>
          </View>
          <Text className="text-ink-foreground font-display text-[36px] font-extrabold uppercase leading-[36px]">Dashboard Aslab</Text>
          <Text className="text-ink-muted text-sm font-medium">
            Pantau keberlangsungan laboratorium, jadwal praktikum, dan keuangan denda secara real-time.
          </Text>
        </View>
        <Mascot mood="determined" size={88} />
      </View>
      <View className="flex-row gap-2">
        <Pressable
          onPress={() => router.push('/dashboard-lab' as Href)}
          className="bg-aqua h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full active:opacity-90"
        >
          <Icon as={LayoutDashboard} className="text-on-bright size-5" strokeWidth={2.4} />
          <Text className="text-on-bright text-base font-bold">Dashboard lab</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/lab')}
          className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full border-2 border-white/20 active:opacity-90"
        >
          <Text className="text-ink-foreground text-base font-bold">Kelola lab</Text>
          <Icon as={ArrowRight} className="text-ink-foreground size-5" strokeWidth={2.4} />
        </Pressable>
      </View>
    </Surface>
  );

  const periodFilter = <PeriodFilter value={period} onChange={setPeriod} rangeLabel={dashboard.range.rangeLabel} />;

  const stats = (
    <View className="flex-row flex-wrap gap-3">
      <StatTile
        className="min-w-[45%]"
        label="Laboratorium"
        value={dashboard.stats.totalLabs}
        hint={`${dashboard.stats.activeLabsCount} sedang dipakai`}
        icon={Building}
        tone="info"
        bright
        onPress={() => router.push('/dashboard-lab' as Href)}
      />
      <StatTile
        className="min-w-[45%]"
        label="Praktikan"
        value={dashboard.stats.totalPraktikan}
        hint={`${dashboard.stats.totalClasses} kelas · ${dashboard.stats.totalAsprak} Asprak`}
        icon={Users}
        bright
        onPress={() => router.push('/kelas')}
      />
      <StatTile
        className="min-w-[45%]"
        label={`Sesi · ${dashboard.range.shortLabel}`}
        value={dashboard.stats.liveCount + dashboard.stats.upcomingCount}
        hint={`${dashboard.stats.completedCount} selesai`}
        icon={ClipboardList}
        tone="warning"
        onPress={() => router.push('/dashboard-lab' as Href)}
      />
      <StatTile
        className="min-w-[45%]"
        label="Denda lunas"
        value={formatRupiah(dashboard.finance.paidAmount)}
        hint={`${dashboard.finance.unpaidCount + dashboard.finance.pendingCount} belum lunas`}
        icon={Wallet}
        tone="success"
        onPress={() => router.push('/dashboard-lab' as Href)}
      />
    </View>
  );

  const labStatusSection = (
    <Section title="Status laboratorium" action={<LinkAction label="Dashboard lengkap" onPress={() => router.push('/dashboard-lab' as Href)} />}>
      <LabStatusList items={dashboard.labStatuses} compact />
    </Section>
  );

  const liveSection = (
    <Section title={`Jadwal · ${dashboard.range.shortLabel}`} action={<LinkAction label="Semua" onPress={() => router.push('/dashboard-lab' as Href)} />}>
      {dashboard.liveSessions.length > 0 || dashboard.upcomingSessions.length > 0 ? (
        <View>
          {[...dashboard.liveSessions, ...dashboard.upcomingSessions].slice(0, 4).map((s, i, arr) => (
            <TimelineRow key={s.id} session={s} now={now} showDate last={i === arr.length - 1} />
          ))}
        </View>
      ) : (
        <Surface>
          <EmptyState icon={Monitor} title="Tidak ada jadwal pada periode ini" />
        </Surface>
      )}
    </Section>
  );

  const financeSection = (
    <Section title="Keuangan denda" action={<LinkAction label="Rincian" onPress={() => router.push('/dashboard-lab' as Href)} />}>
      <FinanceSummaryCard summary={dashboard.finance} periodLabel={dashboard.range.shortLabel} maxRows={3} />
    </Section>
  );

  // Classes that need the Aslab: no Asprak assigned, weak attendance, or nothing graded yet.
  const attention = state.classes
    .map((cls) => {
      const course = state.courses.find((c) => c.id === cls.courseId)!;
      const { rows } = classMatrix(state, cls.id);
      const avg = rows.length ? Math.round(rows.reduce((sum, r) => sum + r.tally.rate, 0) / rows.length) : 100;
      const graded = state.assignments.some((a) => a.classId === cls.id && cls.studentNims.some((n) => state.grades[`${a.id}__${n}`] !== undefined));
      const issue = !cls.assistantNims.length
        ? { label: 'Belum ada Asprak', tone: 'danger' as Tone }
        : avg < 85
          ? { label: `Rata-rata hadir ${avg}%`, tone: 'warning' as Tone }
          : !graded
            ? { label: 'Belum ada nilai', tone: 'neutral' as Tone }
            : null;
      return issue ? { cls, course, issue } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);

  const attentionSection = (
    <Section title="Perlu perhatian" action={<LinkAction label="Semua kelas" onPress={() => router.push('/kelas')} />}>
      {attention.length ? (
        <RowGroup>
          {attention.slice(0, 5).map(({ cls, course, issue }, i) => (
            <View key={cls.id}>
              {i > 0 && <RowDivider />}
              <ListRow
                title={`${course.name} · ${cls.label}`}
                subtitle={`${cls.studentNims.length} praktikan · ${cls.assistantNims.length} Asprak`}
                trailing={<Pill tone={issue.tone} label={issue.label} />}
                onPress={() => router.push(`/kelas/${cls.id}`)}
              />
            </View>
          ))}
        </RowGroup>
      ) : (
        <Surface>
          <EmptyState icon={ClipboardList} title="Semua kelas aman" />
        </Surface>
      )}
    </Section>
  );

  // Phones: hero, filter, stats, lab status, live schedule, finance, attention.
  return (
    <Screen tabs>
      <HomeHeader now={now} />
      <AslabColumns
        hero={heroCard}
        periodFilter={periodFilter}
        stats={stats}
        labStatus={labStatusSection}
        live={liveSection}
        finance={financeSection}
        attention={attentionSection}
        shortcuts={<Shortcuts />}
      />
    </Screen>
  );
}

function AslabColumns({
  hero,
  periodFilter,
  stats,
  labStatus,
  live,
  finance,
  attention,
  shortcuts,
}: {
  hero: React.ReactNode;
  periodFilter: React.ReactNode;
  stats: React.ReactNode;
  labStatus: React.ReactNode;
  live: React.ReactNode;
  finance: React.ReactNode;
  attention: React.ReactNode;
  shortcuts: React.ReactNode;
}) {
  const { split: wide } = useLayout();
  return wide ? (
    <Columns
      main={
        <>
          {hero}
          {periodFilter}
          {labStatus}
          {live}
          {attention}
        </>
      }
      side={
        <>
          {stats}
          {finance}
          {shortcuts}
        </>
      }
    />
  ) : (
    <>
      {hero}
      {periodFilter}
      {stats}
      {labStatus}
      {live}
      {finance}
      {shortcuts}
      {attention}
    </>
  );
}

/* ---------------------------------------------------------------- Bits */

export function DateBadge({ ms, className }: { ms: number; className?: string }) {
  const d = new Date(ms);
  return (
    <View className={cn('bg-ink w-12 items-center rounded-2xl py-1.5', className)}>
      <Text className="text-ink-muted font-mono text-[10px] font-bold uppercase">
        {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][d.getDay()]}
      </Text>
      <Text className="text-ink-foreground font-display text-2xl font-extrabold leading-7">{d.getDate()}</Text>
    </View>
  );
}
