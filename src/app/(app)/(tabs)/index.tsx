import { router } from 'expo-router';
import {
  ArrowRight,
  Building,
  CalendarPlus,
  ClipboardList,
  Monitor,
  Inbox,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { Fragment, useMemo, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { FineBanner } from '@/components/app/fines';
import { GettingStarted } from '@/components/app/getting-started';
import { HomeHeader } from '@/components/app/home-header';
import { Mascot } from '@/components/app/mascot';
import { Shortcuts } from '@/components/app/nav-customizer';
import { useNewSession } from '@/components/app/new-session-gate';
import { Avatar, Columns, EmptyState, ListRow, RowDivider, RowGroup, StatTile, Surface } from '@/components/app/primitives';
import { ReviewPrompt } from '@/components/app/reviews';
import { LinkAction, Screen, Section } from '@/components/app/screen';
import { SessionHero, TimelineRow } from '@/components/app/session-blocks';
import { Pill, type Tone } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/config/features';
import { attendanceFor, attendedClasses, computeClassStats, attendedSessions, focusSessions, leaveFor, studentStats, taughtClasses, taughtSessions, userByNim, viewSession } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import type { HomeBlock } from '@/data/types';
import { useCount } from '@/data/use-live';
import { useHomeLayout } from '@/hooks/use-home-layout';
import { useLayout } from '@/hooks/use-layout';
import { useNow } from '@/hooks/use-now';
import { DAY, isSameDay, relativeDay, relativeTime, startOfDay } from '@/lib/format';
import { cn } from '@/lib/utils';

export default function HomeScreen() {
  const me = useMe();
  if (me.role === 'SUPERADMIN') return <AdminHome />;
  if (me.role === 'ASISTEN') return <AssistantHome />;
  return <StudentHome />;
}

/* ---------------------------------------------------------------- Student */

function StudentHome() {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(1000);
  const sessions = useMemo(() => attendedSessions(state, me), [state, me]);
  const { live, upcoming } = focusSessions(sessions, now);
  const liveTodo = live.find((s) => !attendanceFor(state, s.id, me.nim)) ?? live[0];
  const hero = liveTodo ?? upcoming[0];
  const today = sessions.filter((s) => isSameDay(s.startsAt, now));
  const later = upcoming.filter((s) => !isSameDay(s.startsAt, now)).slice(0, 3);
  const stats = useMemo(() => studentStats(state, me.nim), [state, me.nim]);
  const pendingLeaves = state.leaves.filter((l) => l.nim === me.nim && l.decision === 'pending').length;
  const weekCount = sessions.filter((s) => s.startsAt >= startOfDay(now) && s.startsAt < startOfDay(now) + 7 * DAY).length;
  const { split: wide } = useLayout();
  const layout = useHomeLayout();

  const heroCard = hero ? (
    <SessionHero session={hero} now={now} role="PRAKTIKAN" record={attendanceFor(state, hero.id, me.nim)} compact={layout.hero === 'ringkas'} />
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

  return (
    <Screen tabs>
      <HomeHeader now={now} />
      <GettingStarted />
      <FineBanner />
      <HomeBlocks
        blocks={{
          jadwal: heroCard,
          ringkasan: statRow,
          ulasan: FEATURES.reviews ? <ReviewPrompt now={now} /> : null,
          'hari-ini': todaySection,
          berikutnya: laterSection || null,
          pintasan: <Shortcuts picked={layout.shortcuts} variant={layout.blocks[0] === 'pintasan' ? 'grid' : 'list'} />,
        }}
      />
    </Screen>
  );
}

/* ------------------------------------------------------- Block layout */

/** On wide screens these go in the main column; the rest in the side column. */
const MAIN_BLOCKS = new Set<HomeBlock>(['jadwal', 'hari-ini', 'praktikum-kamu', 'perhatian', 'berlangsung', 'ulasan']);

/** Draws Beranda's blocks in the order (and with the ones hidden) the account chose in Atur beranda. */
function HomeBlocks({ blocks }: { blocks: Partial<Record<HomeBlock, ReactNode>> }) {
  const layout = useHomeLayout();
  const { split: wide } = useLayout();
  const list = layout.blocks.filter((b) => blocks[b]);
  const draw = (bs: HomeBlock[]) => bs.map((b) => <Fragment key={b}>{blocks[b]}</Fragment>);
  if (!wide) return <>{draw(list)}</>;
  return <Columns main={<>{draw(list.filter((b) => MAIN_BLOCKS.has(b)))}</>} side={<>{draw(list.filter((b) => !MAIN_BLOCKS.has(b)))}</>} />;
}

/* -------------------------------------------------------------- Assistant */

function AssistantHome() {
  const { state } = useStore();
  const me = useMe();
  const now = useNow(1000);
  const newSession = useNewSession();
  const sessions = useMemo(() => taughtSessions(state, me), [state, me]);
  const { live, upcoming } = focusSessions(sessions, now);
  const hero = live[0] ?? upcoming[0];
  const classIds = new Set(taughtClasses(state, me).map((c) => c.id));
  const pending = state.leaves
    .filter((l) => l.decision === 'pending' && l.nim !== me.nim)
    .flatMap((l) => {
      const s = state.sessions.find((x) => x.id === l.sessionId);
      return s && classIds.has(s.classId) ? [{ leave: l, session: viewSession(state, s) }] : [];
    })
    .sort((a, b) => b.leave.submittedAt - a.leave.submittedAt);
  const today = sessions.filter((s) => isSameDay(s.startsAt, now));
  const rosterSize = hero ? hero.cls.studentNims.length : 0;
  const checkedIn = hero
    ? state.attendance.filter((a) => a.sessionId === hero.id && (a.status === 'HADIR' || a.status === 'TERLAMBAT')).length
    : 0;
  const flagged = hero ? state.attempts.filter((a) => a.sessionId === hero.id && !a.ok).length : 0;
  const myClasses = taughtClasses(state, me);
  const { split: wide } = useLayout();
  const layout = useHomeLayout();

  const heroCard = hero ? (
    <SessionHero session={hero} now={now} role="ASISTEN" checkedInCount={checkedIn} rosterSize={live.length ? rosterSize : undefined} compact={layout.hero === 'ringkas'} />
  ) : (
    <Surface>
      <EmptyState
        icon={CalendarPlus}
        title="Belum ada sesi"
        body="Jadwal pertemuan kelasmu dibuat aslab."
        actionLabel="Buat sesi"
        onAction={() => newSession.start()}
      />
    </Surface>
  );

  // Side column on wide screens is narrow: wrap to 2 + 1 so labels are not truncated.
  const statRow = (
    <View className={cn('flex-row gap-3', wide && 'flex-wrap')}>
      <StatTile className={wide ? 'min-w-[40%]' : undefined} label="Izin masuk" value={pending.length} hint="ditinjau" tone="warning" bright onPress={() => router.push('/izin')} />
      <StatTile className={wide ? 'min-w-[40%]' : undefined}
        label="Kelas"
        value={myClasses.length}
        hint={`${myClasses.reduce((s, c) => s + c.studentNims.length, 0)} praktikan`}
        tone="brand"
        onPress={() => router.push('/kelas')}
      />
      <StatTile className={wide ? 'min-w-[40%]' : undefined}
        label="Ditolak sistem"
        value={flagged}
        hint="hari ini"
        tone="danger"
        bright
        onPress={() => hero && router.push(`/rekap/${hero.id}`)}
      />
    </View>
  );

  const reviewSection = pending.length > 0 && (
    <Section title="Perlu ditinjau" action={<LinkAction label="Semua izin" onPress={() => router.push('/izin')} />}>
      <RowGroup>
        {pending.slice(0, 3).map(({ leave, session }, i) => {
          const student = userByNim(state, leave.nim);
          return (
            <View key={leave.id}>
              {i > 0 && <RowDivider />}
              <ListRow
                title={student?.name ?? leave.nim}
                subtitle={`${leave.category ?? 'Belum dikategorikan'}${leave.sentiment && leave.sentiment !== 'tidak_terbaca' ? ` · nada ${leave.sentiment}` : ''} · ${session.course.name} P${session.meetingNo} · ${relativeTime(leave.submittedAt, now)}`}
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

  return (
    <Screen tabs>
      <HomeHeader now={now} />
      <GettingStarted />
      <FineBanner />
      <HomeBlocks
        blocks={{
          jadwal: heroCard,
          ringkasan: statRow,
          'izin-masuk': reviewSection || null,
          'hari-ini': todaySection,
          'praktikum-kamu': <MyPracticum now={now} />,
          ulasan: FEATURES.reviews ? <ReviewPrompt now={now} /> : null,
          pintasan: <Shortcuts picked={layout.shortcuts} variant={layout.blocks[0] === 'pintasan' ? 'grid' : 'list'} />,
        }}
      />
      {newSession.dialog}
    </Screen>
  );
}

/* ------------------------------------------------------------------ Admin */

function AdminHome() {
  const { state, demo } = useStore();
  const me = useMe();
  const now = useNow(5000);
  const live = state.sessions.filter((s) => s.status === 'DIBUKA').map((s) => viewSession(state, s));
  const assistants = state.users.filter((u) => u.role === 'ASISTEN');
  // Counted by the server; the koordinator never downloads every account just to show a number.
  const userCount = useCount({ coll: 'users' });
  const teaching = useMemo(() => taughtSessions(state, { ...me, role: 'ASISTEN' }), [state, me]);
  const teachingFocus = focusSessions(teaching, now);
  const teachingHero = teachingFocus.live[0] ?? teachingFocus.upcoming[0];
  const requests = state.notifications.filter((n) => n.type === 'SYSTEM' && n.href === '/admin' && !n.readAt);
  const layout = useHomeLayout();

  const heroCard = (
    <Surface className="bg-ink gap-4 overflow-hidden p-5">
      <View className="absolute -bottom-20 -right-16 size-60 rounded-full border-[28px] border-white/5" />
      <View className="flex-row items-end gap-2">
        <View className="min-w-0 flex-1 gap-2">
          <View className="bg-mustard flex-row items-center gap-1.5 self-start rounded-full px-3 py-1.5">
            <Icon as={ShieldCheck} className="text-on-bright size-3.5" strokeWidth={2.4} />
            <Text className="text-on-bright font-mono text-[11px] font-bold uppercase">Superadmin</Text>
          </View>
          <Text className="text-ink-foreground font-display text-[36px] font-extrabold uppercase leading-[36px]">Konsol aslab</Text>
          <Text className="text-ink-muted text-sm font-medium">Kelola kelas, asprak, praktikan, lokasi lab, dan denda keterlambatan.</Text>
        </View>
        <Mascot mood="determined" size={88} />
      </View>
      <View className="flex-row gap-2">
        <Pressable
          onPress={() => router.push('/kelas/baru')}
          className="bg-aqua h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full active:opacity-90"
        >
          <Icon as={CalendarPlus} className="text-on-bright size-5" strokeWidth={2.4} />
          <Text className="text-on-bright text-base font-bold">Kelas baru</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/dasbor')}
          className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full border-2 border-white/20 active:opacity-90"
        >
          <Text className="text-ink-foreground text-base font-bold">Dasbor</Text>
          <Icon as={ArrowRight} className="text-ink-foreground size-5" strokeWidth={2.4} />
        </Pressable>
      </View>
    </Surface>
  );

  const stats = (
    <View className="flex-row flex-wrap gap-3">
      <StatTile
        className="min-w-[45%]"
        label="Pengguna"
        value={userCount ?? '–'}
        hint={`${assistants.length} asprak`}
        icon={Users}
        bright
        onPress={() => router.push('/admin')}
      />
      <StatTile
        className="min-w-[45%]"
        label="Lab aktif"
        value={state.labs.length}
        hint={`${live.length} sedang dipakai`}
        icon={Building}
        tone="info"
        onPress={() => router.push('/lab')}
      />
      <StatTile
        className="min-w-[45%]"
        label="Kelas"
        value={state.classes.length}
        hint={`${state.courses.length} mata praktikum`}
        icon={ClipboardList}
        tone="success"
        onPress={() => router.push('/kelas')}
      />
      <StatTile
        className="min-w-[45%]"
        label="Permintaan"
        value={requests.length}
        hint="akses asisten"
        icon={Inbox}
        tone="warning"
        bright
        onPress={() => router.push('/admin')}
      />
    </View>
  );

  const liveSection = (
    <Section title="Sedang berlangsung" action={<LinkAction label="Peta" onPress={() => router.push('/peta')} />}>
      {live.length ? (
        <View>
          {live.map((s, i) => (
            <TimelineRow key={s.id} session={s} now={now} last={i === live.length - 1} />
          ))}
        </View>
      ) : (
        <Surface>
          <EmptyState icon={Monitor} title="Semua lab kosong" />
        </Surface>
      )}
    </Section>
  );

  // Classes that need the coordinator: no assistant, weak attendance, or nothing graded yet (when grades are on).
  // From the summary the server keeps on each class, so this needs no attendance records.
  const attention = state.classes
    .map((cls) => {
      const course = state.courses.find((c) => c.id === cls.courseId) ?? { name: 'Praktikum' };
      // Demo mode has every record in memory and no server to keep the summary: compute it.
      const st = demo
        ? computeClassStats(cls, state.sessions.filter((s) => s.classId === cls.id), state.attendance.filter((a) => a.sessionId.startsWith(`${cls.id}-`)), state.assignments.some((a) => a.classId === cls.id && Object.keys(state.grades).some((k) => k.startsWith(`${a.id}__`))))
        : cls.stats;
      const issue = !cls.assistantNims.length
        ? { label: 'Belum ada asisten', tone: 'danger' as Tone, rank: 0 }
        : st && st.finished > 0 && st.rate < 85
          ? { label: `Rata-rata hadir ${st.rate}%`, tone: 'warning' as Tone, rank: 1 + st.rate / 100 }
          : FEATURES.grades && st && st.finished >= 3 && !st.graded
            ? { label: 'Belum ada nilai', tone: 'neutral' as Tone, rank: 3 }
            : null;
      return issue ? { cls, course, issue } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => a.issue.rank - b.issue.rank);

  const attentionSection = (
    <Section title="Perlu perhatian" action={<LinkAction label="Semua kelas" onPress={() => router.push('/kelas')} />}>
      {attention.length ? (
        <RowGroup>
          {attention.slice(0, 6).map(({ cls, course, issue }, i) => (
            <View key={cls.id}>
              {i > 0 && <RowDivider />}
              <ListRow
                title={`${course.name} · ${cls.label}`}
                subtitle={`${cls.studentNims.length} praktikan · ${cls.assistantNims.length} asisten${cls.stats?.atRisk ? ` · ${cls.stats.atRisk} di bawah 75%` : ''}`}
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

  // Kak GG also teaches: the classes they run, as an asisten would see them.
  const teachingSection = teachingHero && (
    <Section title="Kelas yang kamu ajar" action={<LinkAction label="Jadwal" onPress={() => router.push('/jadwal')} />}>
      <SessionHero
        session={teachingHero}
        now={now}
        role="ASISTEN"
        checkedInCount={state.attendance.filter((a) => a.sessionId === teachingHero.id && (a.status === 'HADIR' || a.status === 'TERLAMBAT')).length}
        rosterSize={teachingFocus.live.length ? teachingHero.cls.studentNims.length : undefined}
      />
    </Section>
  );

  return (
    <Screen tabs>
      <HomeHeader now={now} />
      <GettingStarted />
      <FineBanner />
      <HomeBlocks
        blocks={{
          jadwal: heroCard,
          ringkasan: stats,
          pintasan: <Shortcuts picked={layout.shortcuts} variant={layout.blocks[0] === 'pintasan' ? 'grid' : 'list'} />,
          perhatian: attentionSection,
          'praktikum-kamu': (
            <>
              {teachingSection}
              <MyPracticum now={now} />
            </>
          ),
          ulasan: FEATURES.reviews ? <ReviewPrompt now={now} /> : null,
          berlangsung: liveSection,
        }}
      />
    </Screen>
  );
}

/* ----------------------------------------------------- Own practicum */

/**
 * For an asisten (or the koordinator) who also takes a course as praktikan: their own meeting to
 * check in to, and their attendance. Nothing when they take no class.
 */
function MyPracticum({ now }: { now: number }) {
  const { state } = useStore();
  const me = useMe();
  const classes = useMemo(() => attendedClasses(state, me), [state, me]);
  const sessions = useMemo(() => attendedSessions(state, me), [state, me]);
  const stats = useMemo(() => (classes.length ? studentStats(state, me.nim) : null), [state, me.nim, classes.length]);
  if (!classes.length || !stats) return null;
  const { live, upcoming } = focusSessions(sessions, now);
  const hero = live.find((s) => !attendanceFor(state, s.id, me.nim)) ?? live[0] ?? upcoming[0];
  const atRisk = stats.perClass.filter((p) => p.finished > 0 && p.tally.rate < 80).length;
  return (
    <Section title="Praktikum kamu" action={<LinkAction label="Riwayat" onPress={() => router.push('/riwayat')} />}>
      {hero ? (
        <SessionHero session={hero} now={now} role="PRAKTIKAN" record={attendanceFor(state, hero.id, me.nim)} />
      ) : (
        <Surface>
          <EmptyState icon={Sparkles} title="Tidak ada praktikum terjadwal" />
        </Surface>
      )}
      <View className="flex-row gap-3">
        <StatTile
          label="Kehadiranku"
          value={`${stats.overall.rate}%`}
          hint={`${stats.overall.HADIR + stats.overall.TERLAMBAT}/${stats.overall.total} sesi`}
          tone={stats.overall.rate >= 80 ? 'brand' : 'danger'}
          bright
          onPress={() => router.push('/riwayat')}
        />
        <StatTile
          label="Diikuti"
          value={classes.length}
          hint={atRisk ? `${atRisk} kelas < 80%` : 'kelas'}
          tone={atRisk ? 'warning' : 'info'}
          onPress={() => router.push('/kelas')}
        />
      </View>
    </Section>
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
