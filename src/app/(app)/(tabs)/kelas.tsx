import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ChevronRight, CircleAlert, Clock, MapPin, Plus, Upload, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { ClassBadge, useClassCover } from '@/components/app/class-theme';
import { gradeTone } from '@/components/app/grade-book';
import { Avatar, Chip, EmptyState, Grid, Meter } from '@/components/app/primitives';
import { Screen, TabTitle } from '@/components/app/screen';
import { Pill } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/config/features';
import { attends, classMatrix, gradeBook, letterGrade, studentStats, teaches, userByNim } from '@/data/selectors';
import { useMe, useMyClasses, useStore } from '@/data/store';
import type { ClassGroup } from '@/data/types';
import { THEME_COLORS, themeOf } from '@/lib/class-theme';
import { weekdayName } from '@/lib/format';

export default function ClassList() {
  const { state } = useStore();
  const me = useMe();
  const classes = useMyClasses();
  const isAdmin = me.role === 'SUPERADMIN';
  const [course, setCourse] = useState<string>('all');
  const shown = classes.filter((c) => course === 'all' || c.courseId === course);
  const courses = useMemo(() => state.courses.filter((c) => classes.some((k) => k.courseId === c.id)), [state.courses, classes]);
  const unstaffed = classes.filter((c) => c.assistantNims.length === 0).length;

  return (
    <Screen tabs>
      <TabTitle
        eyebrow={isAdmin ? `${classes.length} kelas · ${courses.length} mata praktikum` : `${classes.length} kelas praktikum`}
        title="Kelas"
        right={
          isAdmin ? (
            <View className="flex-row gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Impor banyak kelas"
                onPress={() => router.push('/impor/kelas')}
                className="bg-card h-10 flex-row items-center gap-1.5 rounded-full px-3 active:opacity-90"
              >
                <Icon as={Upload} className="size-4" strokeWidth={2.4} />
                <Text className="text-sm font-semibold">Impor</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/kelas/baru')}
                className="bg-primary h-10 flex-row items-center gap-1.5 rounded-full px-4 active:opacity-90"
              >
                <Icon as={Plus} className="text-primary-foreground size-4" strokeWidth={2.6} />
                <Text className="text-primary-foreground text-sm font-semibold">Kelas baru</Text>
              </Pressable>
            </View>
          ) : undefined
        }
      />
      {isAdmin && unstaffed > 0 && (
        <View className="bg-warning-soft flex-row items-center gap-2 rounded-2xl p-3">
          <Icon as={CircleAlert} className="text-warning-ink size-4" />
          <Text className="text-warning-ink min-w-0 flex-1 text-sm font-medium">{unstaffed} kelas belum punya asprak.</Text>
        </View>
      )}
      {isAdmin && courses.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4 grow-0" contentContainerClassName="gap-2 px-4">
          <Chip label="Semua" active={course === 'all'} onPress={() => setCourse('all')} />
          {courses.map((c) => (
            <Chip key={c.id} label={c.name} active={course === c.id} onPress={() => setCourse(c.id)} />
          ))}
        </ScrollView>
      )}
      {classes.length === 0 && (
        <EmptyState
          icon={Users}
          title="Belum ada kelas"
          body={isAdmin ? 'Buat kelas pertama dengan tombol Kelas baru.' : 'Aslab akan menambahkanmu ke kelas.'}
        />
      )}
      {(() => {
        // Per class: taught classes as staff cards, attended ones as the praktikan's own card.
        // Someone who does both sees two groups.
        const taught = shown.filter((c) => teaches(me, c));
        const attended = shown.filter((c) => !teaches(me, c) && attends(me, c));
        const grid = (list: ClassGroup[], student: boolean) => (
          <Grid gap="gap-4">
            {list.map((cls) => (student ? <StudentCard key={cls.id} cls={cls} /> : <StaffCard key={cls.id} cls={cls} showStaff={isAdmin} />))}
          </Grid>
        );
        if (!taught.length || !attended.length) return grid(taught.length ? taught : attended, !taught.length);
        return (
          <>
            <Text className="text-muted-foreground font-mono text-[11px] font-bold uppercase">Kelas yang kamu ajar · {taught.length}</Text>
            {grid(taught, false)}
            <Text className="text-muted-foreground mt-2 font-mono text-[11px] font-bold uppercase">Kelas yang kamu ikuti · {attended.length}</Text>
            {grid(attended, true)}
          </>
        );
      })()}
    </Screen>
  );
}

function CardShell({ cls, right, children }: { cls: ClassGroup; right?: React.ReactNode; children: React.ReactNode }) {
  const { state } = useStore();
  const course = state.courses.find((c) => c.id === cls.courseId) ?? { code: '', semester: '', name: 'Praktikum' };
  const lab = state.labs.find((l) => l.id === cls.labId);
  const live = state.sessions.some((s) => s.classId === cls.id && s.status === 'DIBUKA');
  const theme = themeOf(cls);
  const cover = useClassCover(cls);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/kelas/${cls.id}`)}
      className="bg-card border-border active:bg-accent flex-1 gap-4 overflow-hidden rounded-3xl border p-4"
    >
      {/* The class's colour as a band along the top, with its cover photo faded in. */}
      <View className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: THEME_COLORS[theme.color].bg }} />
      {cover ? <Image source={{ uri: cover }} style={{ position: 'absolute', top: 0, right: 0, width: '55%', height: 92, opacity: 0.18 }} contentFit="cover" /> : null}
      <View className="flex-row items-start gap-3">
        <ClassBadge theme={theme} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-muted-foreground text-xs font-medium">
            {course.code} · {course.semester}
          </Text>
          <Text className="text-[17px] font-bold leading-6">{course.name}</Text>
          <Text className="text-sm font-medium">{cls.label}</Text>
        </View>
        {live ? <Pill tone="success" label="Sesi dibuka" dot /> : (right ?? <Icon as={ChevronRight} className="text-muted-foreground size-5" />)}
      </View>
      <View className="flex-row flex-wrap gap-x-4 gap-y-1">
        <Meta icon={Clock} label={`${weekdayName(cls.weekday)} ${cls.startTime}–${cls.endTime}`} />
        <Meta icon={MapPin} label={lab?.name ?? '-'} />
        <Meta icon={Users} label={`${cls.studentNims.length} praktikan`} />
      </View>
      {children}
    </Pressable>
  );
}

function StaffCard({ cls, showStaff }: { cls: ClassGroup; showStaff: boolean }) {
  const { state, demo } = useStore();
  // The koordinator doesn't hold every class's records: use the summary the server keeps on the class.
  const me = useMe();
  const live = demo || cls.assistantNims.includes(me.nim) ? classMatrix(state, cls.id) : null;
  const sessions = live?.sessions ?? [];
  const done = live ? sessions.filter((s) => s.status === 'SELESAI').length : (cls.stats?.finished ?? 0);
  const total = live ? sessions.length : (cls.stats?.total ?? 0);
  const avg = live ? (live.rows.length ? Math.round(live.rows.reduce((s, r) => s + r.tally.rate, 0) / live.rows.length) : 0) : (cls.stats?.rate ?? 0);
  const risk = live ? live.rows.filter((r) => r.tally.rate < 75).length : (cls.stats?.atRisk ?? 0);
  const assistants = cls.assistantNims.map((n) => userByNim(state, n)).filter(Boolean);
  return (
    <CardShell cls={cls}>
      <View className="flex-row gap-3">
        <Progress label="Pertemuan" value={`${done}/${total}`} pct={(done / Math.max(1, total)) * 100} />
        <Progress label="Rata-rata hadir" value={`${avg}%`} pct={avg} tone={avg < 80 ? 'warning' : 'success'} />
      </View>
      {showStaff &&
        (assistants.length ? (
          <View className="flex-row items-center gap-2">
            <View className="flex-row">
              {assistants.map((a, i) => (
                <Avatar key={a!.nim} name={a!.name} size="sm" className={i > 0 ? '-ml-2 border-card border-2' : 'border-card border-2'} />
              ))}
            </View>
            <Text className="text-muted-foreground min-w-0 flex-1 text-[13px]" numberOfLines={1}>
              {assistants.map((a) => a!.name.split(' ')[0]).join(', ')}
            </Text>
          </View>
        ) : (
          <Text className="text-warning-ink text-xs font-semibold">Belum ada asisten · ketuk untuk menugaskan</Text>
        ))}
      {risk > 0 && <Text className="text-warning-ink text-xs font-medium">{risk} praktikan di bawah 75%</Text>}
    </CardShell>
  );
}

function StudentCard({ cls }: { cls: ClassGroup }) {
  const { state } = useStore();
  const me = useMe();
  const stat = studentStats(state, me.nim).perClass.find((p) => p.cls.id === cls.id);
  const final = FEATURES.grades ? gradeBook(state, cls.id).rows.find((r) => r.user.nim === me.nim)?.final : undefined;
  const total = state.sessions.filter((s) => s.classId === cls.id).length;
  const rate = stat?.tally.rate ?? 100;
  return (
    <CardShell
      cls={cls}
      right={
        final !== undefined ? (
          <View className="items-end">
            <Text className={`font-display text-2xl font-extrabold leading-7 ${gradeTone(final)}`}>{letterGrade(final)}</Text>
            <Text className="text-muted-foreground font-mono text-[10px]">nilai {final}</Text>
          </View>
        ) : undefined
      }
    >
      <View className="flex-row gap-3">
        <Progress label="Pertemuan" value={`${stat?.finished ?? 0}/${total}`} pct={((stat?.finished ?? 0) / Math.max(1, total)) * 100} />
        <Progress label="Kehadiranku" value={`${rate}%`} pct={rate} tone={rate < 75 ? 'danger' : rate < 80 ? 'warning' : 'success'} />
      </View>
      {rate < 80 && <Text className="text-warning-ink text-xs font-medium">Kehadiran di bawah 80%, jangan sampai alpha lagi.</Text>}
    </CardShell>
  );
}

function Progress({ label, value, pct, tone }: { label: string; value: string; pct: number; tone?: 'warning' | 'success' | 'danger' }) {
  return (
    <View className="flex-1 gap-1.5">
      <View className="flex-row justify-between">
        <Text className="text-muted-foreground text-xs">{label}</Text>
        <Text className="text-xs font-semibold">{value}</Text>
      </View>
      <Meter value={pct} tone={tone} />
    </View>
  );
}

function Meta({ icon, label }: { icon: typeof Clock; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <Icon as={icon} className="text-muted-foreground size-3.5" />
      <Text className="text-muted-foreground text-[13px]">{label}</Text>
    </View>
  );
}
