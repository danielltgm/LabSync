import { router, useLocalSearchParams } from 'expo-router';
import { ArrowRightLeft, CalendarPlus, FileSpreadsheet, Phone, Share2, Trash, Upload, UserPlus, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { AuditList, LogIntegrity } from '@/components/app/audit-list';
import { ClassLinksCard, ClassScheduleCard } from '@/components/app/class-info';
import { ClassBanner } from '@/components/app/class-theme';
import { useConfirm } from '@/components/app/confirm';
import { GradeBook, gradeTone } from '@/components/app/grade-book';
import { useNewSession } from '@/components/app/new-session-gate';
import { PeoplePicker } from '@/components/app/pickers';
import { Avatar, Columns, EmptyState, Meter, RowDivider, RowGroup, SearchField, Segmented, StatTile, Surface } from '@/components/app/primitives';
import { ReviewBadge, Stars } from '@/components/app/reviews';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { ClassShareSheet, ShareButton } from '@/components/app/share-buttons';
import { ATTENDANCE_STATUS, AttendancePill, Pill, SessionStatusPill, TONE_CLASSES } from '@/components/app/status';
import { MyNotes } from '@/components/app/student-notes';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { FEATURES } from '@/config/features';
import { attendanceFor, classMatrix, finalGrade, gradeBook, gradeKey, isPublished, letterGrade, sessionRoster, studentStats, teaches, userByNim } from '@/data/selectors';
import { useMe, useStore } from '@/data/store';
import type { AuditEntry, CheckInMode, ClassGroup, User } from '@/data/types';
import { useClassScope, usePaged } from '@/data/use-live';
import { CHECK_IN_MODES } from '@/lib/attendance-rules';
import { exportClassRecap, exportErrorMessage } from '@/lib/export';
import { formatDate, formatTime, weekdayName } from '@/lib/format';
import { cn } from '@/lib/utils';

type Tab = 'pertemuan' | 'anggota' | 'matriks' | 'nilai' | 'riwayat';

const STAFF_TABS: { value: Tab; label: string }[] = (
  [
    { value: 'pertemuan', label: 'Pertemuan' },
    { value: 'anggota', label: 'Anggota' },
    { value: 'matriks', label: 'Matriks' },
    { value: 'nilai', label: 'Nilai' },
    { value: 'riwayat', label: 'Riwayat' },
  ] as const
).filter((t) => t.value !== 'nilai' || FEATURES.grades);

export default function ClassDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state } = useStore();
  const me = useMe();
  const cls = state.classes.find((c) => c.id === id);

  if (!cls) {
    return (
      <Screen width="wide" header={<PageHeader title="Kelas" />}>
        <EmptyState icon={Users} title="Kelas tidak ditemukan" />
      </Screen>
    );
  }
  // Per class: someone who takes this course sees it as praktikan even when they're an asisten elsewhere.
  return teaches(me, cls) ? <StaffClass cls={cls} /> : <StudentClass cls={cls} />;
}

function classSubtitle(cls: ClassGroup, labName?: string) {
  return `${cls.label} · ${weekdayName(cls.weekday)} ${cls.startTime} · ${labName ?? ''}`;
}

/* ---------------------------------------------------------------- Reviews */

/** Pertemuan tab: how the class's meetings were rated overall (anonymous summaries). */
function ClassReviewOverview({ classId }: { classId: string }) {
  const { state } = useStore();
  const list = state.reviewSummaries.filter((r) => r.classId === classId && r.count > 0);
  if (!list.length) return null;
  const count = list.reduce((n, r) => n + r.count, 0);
  const avg = list.reduce((n, r) => n + r.avg * r.count, 0) / count;
  const tone = list.reduce(
    (t, r) => ({ positif: t.positif + r.sentiment.positif, netral: t.netral + r.sentiment.netral, negatif: t.negatif + r.sentiment.negatif }),
    { positif: 0, netral: 0, negatif: 0 },
  );
  const read = tone.positif + tone.netral + tone.negatif;
  return (
    <Surface className="flex-row items-center gap-4 p-4">
      <View className="items-center">
        <Text className="font-display text-[34px] font-extrabold leading-9">{avg.toFixed(1)}</Text>
        <Stars value={avg} size="xs" />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-sm font-semibold">Ulasan praktikan</Text>
        <Text className="text-muted-foreground text-xs">
          {count} ulasan dari {list.length} pertemuan
          {read ? ` · nada ${Math.round((tone.positif / read) * 100)}% positif, ${Math.round((tone.negatif / read) * 100)}% negatif` : ''}
        </Text>
        <Text className="text-muted-foreground text-[11px]">Tanpa nama. Ketuk pertemuan untuk membaca komentarnya.</Text>
      </View>
    </Surface>
  );
}

/* ------------------------------------------------------------------ Staff */

function StaffClass({ cls }: { cls: ClassGroup }) {
  const { state, enroll, unenroll, setClassAssistant, setClassSettings, moveStudent, moveAssistant, toast } = useStore();
  // Koordinator: this class's meetings, records and people load while the page is open.
  useClassScope(cls.id);
  const me = useMe();
  const isAdmin = me.role === 'SUPERADMIN';
  const [tab, setTab] = useState<Tab>('pertemuan');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<'praktikan' | 'asisten' | null>(null);
  const [sharing, setSharing] = useState(false);
  const [moving, setMoving] = useState<{ user: User; kind: 'praktikan' | 'asisten' } | null>(null);
  const { confirm, dialog } = useConfirm();
  const newSession = useNewSession();
  const matrix = useMemo(() => classMatrix(state, cls.id), [state, cls.id]);
  const course = state.courses.find((c) => c.id === cls.courseId)!;
  const lab = state.labs.find((l) => l.id === cls.labId);
  const { sessions, rows } = matrix;
  const done = sessions.filter((s) => s.status === 'SELESAI').length;
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.tally.rate, 0) / rows.length) : 0;
  const filtered = rows.filter((r) => !query || r.user.name.toLowerCase().includes(query.toLowerCase()) || r.user.nim.includes(query));
  const assistants = cls.assistantNims.map((n) => userByNim(state, n)).filter((u): u is User => !!u);

  const exportNow = () =>
    exportClassRecap(state, cls.id)
      .then(() => toast({ title: 'Rekap Excel siap', body: '3 sheet: Rekap, Detail presensi, Izin.', tone: 'success' }))
      .catch((e) => toast({ title: exportErrorMessage(e), tone: 'danger' }));

  const removeStudent = (u: User) =>
    confirm({
      title: 'Keluarkan dari kelas?',
      body: `${u.name} tidak bisa presensi di kelas ini lagi. Riwayat presensi dan nilainya tetap tersimpan.`,
      confirmLabel: 'Keluarkan',
      destructive: true,
      changes: [{ label: `${course.name} · ${cls.label}`, from: u.name, to: 'Dikeluarkan' }],
      onConfirm: () => unenroll(cls.id, u.nim),
    });

  const removeAssistant = (u: User) =>
    confirm({
      title: 'Lepas asisten?',
      body: `${u.name} tidak lagi bisa membuka sesi atau mengubah presensi kelas ini.`,
      confirmLabel: 'Lepas',
      destructive: true,
      changes: [{ label: `${course.name} · ${cls.label}`, from: u.name, to: 'Dilepas' }],
      onConfirm: () => setClassAssistant(cls.id, u.nim, false),
    });

  return (
    <Screen
      width="wide"
      header={
        <PageHeader
          title={course.name}
          subtitle={classSubtitle(cls, lab?.name)}
          right={
            <View className="flex-row">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Bagikan kelas"
                onPress={() => setSharing(true)}
                className="active:bg-accent size-10 items-center justify-center rounded-full"
              >
                <Icon as={Share2} className="size-5" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Export Excel"
                onPress={exportNow}
                className="active:bg-accent size-10 items-center justify-center rounded-full"
              >
                <Icon as={FileSpreadsheet} className="size-5" />
              </Pressable>
            </View>
          }
        />
      }
    >
      <ClassBanner cls={cls} title={course.name} subtitle={`${cls.label} · ${course.code} · ${weekdayName(cls.weekday)} ${cls.startTime}`} editable />
      <View className="flex-row gap-3">
        <StatTile label="Praktikan" value={cls.studentNims.length} hint={`${assistants.length} asprak`} />
        <StatTile label="Pertemuan" value={`${done}/${sessions.length}`} />
        <StatTile label="Rata-rata" value={rows.length ? `${avg}%` : '–'} tone={rows.length && avg < 80 ? 'warning' : 'success'} />
      </View>

      {/* Schedule and class links side by side on wide screens, stacked on phones. */}
      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-[300px] flex-1">
          <ClassScheduleCard cls={cls} />
        </View>
        <View className="min-w-[300px] flex-1">
          <ClassLinksCard cls={cls} canEdit={true} />
        </View>
      </View>

      <Segmented
        value={tab}
        onChange={setTab}
        options={STAFF_TABS}
      />

      {tab === 'pertemuan' && (
        <View className="gap-3">
          <Surface className="gap-2 p-4">
            <Text className="text-sm font-semibold">Mode presensi bawaan</Text>
            <Segmented<CheckInMode>
              value={cls.checkInMode ?? 'BEBAS'}
              onChange={(m) => {
                const from = cls.checkInMode ?? 'BEBAS';
                if (m === from) return;
                const label = (v: CheckInMode) => CHECK_IN_MODES.find((x) => x.value === v)?.label ?? v;
                // Meetings that follow the class default (no mode of their own) and have not run yet.
                const affected = sessions.filter((s) => s.status === 'TERJADWAL' && !s.checkInMode).length;
                confirm({
                  title: 'Ganti mode presensi bawaan?',
                  body: affected
                    ? `${affected} pertemuan mendatang yang belum diatur sendiri ikut berubah. Pertemuan yang sudah punya mode sendiri, sedang dibuka, atau sudah selesai tidak berubah.`
                    : 'Tidak ada pertemuan mendatang yang ikut berubah; mode ini dipakai untuk pertemuan baru.',
                  confirmLabel: 'Ganti mode',
                  changes: [{ label: 'Mode bawaan', from: label(from), to: label(m) }],
                  onConfirm: () =>
                    void setClassSettings(cls.id, { checkInMode: m }).then(() =>
                      toast({ title: `Mode bawaan: ${label(m)}`, body: 'Berlaku untuk pertemuan yang belum diatur sendiri.', tone: 'success' }),
                    ),
                });
              }}
              options={CHECK_IN_MODES.map((m) => ({ value: m.value, label: m.label }))}
            />
            <Text className="text-muted-foreground text-xs">
              {CHECK_IN_MODES.find((x) => x.value === (cls.checkInMode ?? 'BEBAS'))?.hint}. Bisa diubah per pertemuan di halaman sesinya.
            </Text>
          </Surface>
          {FEATURES.reviews && <ClassReviewOverview classId={cls.id} />}
          <Button variant="outline" className="h-12 rounded-2xl" onPress={() => newSession.start(cls.id)}>
            <Icon as={CalendarPlus} className="size-4" />
            <Text>Tambah pertemuan</Text>
          </Button>
          <RowGroup>
            {sessions.map((s, i) => {
              const roster = s.status === 'TERJADWAL' ? [] : sessionRoster(state, s);
              const present = roster.filter((r) => r.status === 'HADIR' || r.status === 'TERLAMBAT').length;
              return (
                <View key={s.id}>
                  {i > 0 && <RowDivider />}
                  <Pressable onPress={() => router.push(`/sesi/${s.id}`)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
                    <View className={cn('size-10 items-center justify-center rounded-xl', s.status === 'DIBUKA' ? 'bg-success' : 'bg-muted')}>
                      <Text className={cn('font-bold', s.status === 'DIBUKA' && 'text-white')}>{s.meetingNo}</Text>
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className="text-[15px] font-medium" numberOfLines={1}>
                        {s.topic}
                      </Text>
                      <Text className="text-muted-foreground text-xs">
                        {formatDate(s.startsAt, { weekday: true, short: true })} · {formatTime(s.startsAt)}
                        {roster.length ? ` · ${present}/${roster.length} hadir` : ''}
                      </Text>
                    </View>
                    {FEATURES.reviews && <ReviewBadge summary={state.reviewSummaries.find((r) => r.sessionId === s.id)} />}
                    <SessionStatusPill status={s.status} />
                  </Pressable>
                </View>
              );
            })}
          </RowGroup>
        </View>
      )}

      {tab === 'anggota' && (
        <Columns
          main={
            <Section
              title={`Praktikan · ${rows.length}`}
              action={
                isAdmin ? (
                  <View className="flex-row gap-2">
                    <Button variant="outline" className="h-10 rounded-full px-4" onPress={() => router.push({ pathname: '/impor/[jenis]', params: { jenis: 'praktikan', kelas: cls.id } })}>
                      <Icon as={Upload} className="size-4" />
                      <Text>Impor</Text>
                    </Button>
                    <Button className="h-10 rounded-full px-4" onPress={() => setAdding('praktikan')}>
                      <Icon as={UserPlus} className="text-primary-foreground size-4" />
                      <Text>Tambah</Text>
                    </Button>
                  </View>
                ) : undefined
              }
            >
              {!isAdmin && <Text className="text-muted-foreground px-1 text-xs">Penambahan, pengeluaran, dan perpindahan praktikan diatur aslab.</Text>}
              <SearchField placeholder="Cari nama atau NIM" value={query} onChangeText={setQuery} />
              <RowGroup>
                {filtered.length === 0 && <EmptyState icon={Users} title={rows.length ? 'Tidak ada yang cocok' : 'Belum ada praktikan'} />}
                {filtered.map((r, i) => (
                  <View key={r.user.nim}>
                    {i > 0 && <RowDivider />}
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Avatar name={r.user.name} size="sm" />
                      <View className="min-w-0 flex-1 gap-1">
                        <View className="flex-row items-center justify-between gap-2">
                          <Text className="min-w-0 flex-1 text-[15px] font-medium" numberOfLines={1}>
                            {r.user.name}
                          </Text>
                          <Text
                            className={cn(
                              'text-sm font-bold',
                              r.tally.rate < 75 ? 'text-danger-ink' : r.tally.rate < 80 ? 'text-warning-ink' : 'text-success-ink',
                            )}
                          >
                            {r.tally.rate}%
                          </Text>
                        </View>
                        <Meter value={r.tally.rate} tone={r.tally.rate < 75 ? 'danger' : r.tally.rate < 80 ? 'warning' : 'success'} className="h-1.5" />
                        <Text className="text-muted-foreground text-xs">
                          {r.user.nim} · {r.tally.ALPHA} alpha · {r.tally.IZIN} izin
                        </Text>
                      </View>
                      {isAdmin && (
                        <>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Pindahkan ${r.user.name}`}
                            onPress={() => setMoving({ user: r.user, kind: 'praktikan' })}
                            className="active:bg-accent size-9 items-center justify-center rounded-full"
                          >
                            <Icon as={ArrowRightLeft} className="text-muted-foreground size-4" />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Keluarkan ${r.user.name}`}
                            onPress={() => removeStudent(r.user)}
                            className="active:bg-accent size-9 items-center justify-center rounded-full"
                          >
                            <Icon as={Trash} className="text-muted-foreground size-4" />
                          </Pressable>
                        </>
                      )}
                    </View>
                  </View>
                ))}
              </RowGroup>
            </Section>
          }
          side={
            <Section
              title={`Asprak · ${assistants.length}`}
              action={
                isAdmin ? (
                  <View className="flex-row gap-2">
                    <Button variant="outline" className="h-10 rounded-full px-3" onPress={() => router.push({ pathname: '/impor/[jenis]', params: { jenis: 'asprak', kelas: cls.id } })}>
                      <Icon as={Upload} className="size-4" />
                    </Button>
                    <Button variant="outline" className="h-10 rounded-full px-4" onPress={() => setAdding('asisten')}>
                      <Icon as={UserPlus} className="size-4" />
                      <Text>Tugaskan</Text>
                    </Button>
                  </View>
                ) : undefined
              }
            >
              <RowGroup>
                {assistants.length === 0 && <EmptyState icon={Users} title="Belum ada asisten" body="Aslab menugaskan asisten ke kelas ini." />}
                {assistants.map((a, i) => (
                  <View key={a.nim}>
                    {i > 0 && <RowDivider />}
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Avatar name={a.name} size="sm" />
                      <View className="min-w-0 flex-1">
                        <Text className="text-[15px] font-medium" numberOfLines={1}>
                          {a.name}
                          {a.nim === me.nim ? ' (kamu)' : ''}
                        </Text>
                        <Text className="text-muted-foreground font-mono text-xs">{a.nim}</Text>
                      </View>
                      {isAdmin && (
                        <>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Pindahkan ${a.name}`}
                            onPress={() => setMoving({ user: a, kind: 'asisten' })}
                            className="active:bg-accent size-9 items-center justify-center rounded-full"
                          >
                            <Icon as={ArrowRightLeft} className="text-muted-foreground size-4" />
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Lepas ${a.name}`}
                            onPress={() => removeAssistant(a)}
                            className="active:bg-accent size-9 items-center justify-center rounded-full"
                          >
                            <Icon as={Trash} className="text-muted-foreground size-4" />
                          </Pressable>
                        </>
                      )}
                    </View>
                  </View>
                ))}
              </RowGroup>
            </Section>
          }
        />
      )}

      {tab === 'matriks' && (
        <View className="gap-3">
          <Surface className="overflow-hidden">
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                <View className="border-border flex-row border-b">
                  <View className="w-40 px-3 py-2">
                    <Text className="text-muted-foreground text-xs font-semibold">Praktikan</Text>
                  </View>
                  {sessions.map((s) => (
                    <View key={s.id} className="w-9 items-center py-2">
                      <Text className="text-muted-foreground text-xs font-semibold">P{s.meetingNo}</Text>
                    </View>
                  ))}
                  <View className="w-14 items-center py-2">
                    <Text className="text-muted-foreground text-xs font-semibold">%</Text>
                  </View>
                </View>
                {rows.map((r) => (
                  <View key={r.user.nim} className="border-border flex-row items-center border-b">
                    <View className="w-40 px-3 py-2">
                      <Text className="text-[13px]" numberOfLines={1}>
                        {r.user.name}
                      </Text>
                    </View>
                    {r.cells.map((c, i) => (
                      <View key={i} className="w-9 items-center py-1.5">
                        <View className={cn('size-7 items-center justify-center rounded-md', c ? TONE_CLASSES[ATTENDANCE_STATUS[c].tone].soft : 'bg-transparent')}>
                          <Text className={cn('text-xs font-bold', c ? TONE_CLASSES[ATTENDANCE_STATUS[c].tone].ink : 'text-muted-foreground')}>
                            {c ? ATTENDANCE_STATUS[c].short : '·'}
                          </Text>
                        </View>
                      </View>
                    ))}
                    <View className="w-14 items-center">
                      <Text className={cn('text-[13px] font-bold', r.tally.rate < 75 && 'text-danger-ink')}>{r.tally.rate}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </ScrollView>
          </Surface>
          <Button className="h-12 rounded-2xl" onPress={exportNow}>
            <Icon as={FileSpreadsheet} className="text-primary-foreground size-4" />
            <Text>Export rekap kelas (.xlsx)</Text>
          </Button>
        </View>
      )}

      {FEATURES.grades && tab === 'nilai' && <GradeBook classId={cls.id} />}
      <ClassShareSheet classId={cls.id} open={sharing} onOpenChange={setSharing} />

      {tab === 'riwayat' && (
        <ClassLog classId={cls.id} />
      )}

      <MoveDialog
        target={moving}
        cls={cls}
        onClose={() => setMoving(null)}
        onMove={(to) => {
          const m = moving!;
          setMoving(null);
          const toLabel = `${state.courses.find((c) => c.id === to.courseId)?.name ?? ''} ${to.label}`.trim();
          confirm({
            title: `Pindahkan ${m.user.name}?`,
            body:
              m.kind === 'praktikan'
                ? 'Riwayat presensi dan nilai di kelas lama tetap tersimpan. Mulai pertemuan berikutnya dia presensi di kelas baru.'
                : 'Asprak ini tidak lagi bisa membuka sesi kelas lama, dan langsung mengelola kelas baru.',
            confirmLabel: 'Pindahkan',
            changes: [{ label: m.kind === 'praktikan' ? 'Praktikan' : 'Asprak', from: `${course.name} ${cls.label}`, to: toLabel }],
            onConfirm: () =>
              void (m.kind === 'praktikan' ? moveStudent(m.user.nim, cls.id, to.id) : moveAssistant(m.user.nim, cls.id, to.id)).then((ok) =>
                toast(ok ? { title: `${m.user.name} dipindah`, body: toLabel, tone: 'success' } : { title: 'Tidak bisa dipindah', body: 'Cek apakah dia sudah terdaftar di kelas tujuan.', tone: 'danger' }),
              ),
          });
        }}
      />
      <AddMembersDialog
        kind={adding}
        cls={cls}
        onClose={() => setAdding(null)}
        onAdd={(nims) => {
          const kind = adding;
          setAdding(null);
          const names = nims.map((n) => userByNim(state, n)?.name ?? `NIM ${n}`);
          confirm({
            title: kind === 'asisten' ? `Tugaskan ${nims.length} asisten?` : `Tambah ${nims.length} praktikan?`,
            body:
              kind === 'asisten'
                ? 'Asisten bisa membuka sesi, mengubah presensi, dan mengisi nilai kelas ini.'
                : 'Mereka langsung bisa presensi di pertemuan berikutnya.',
            confirmLabel: kind === 'asisten' ? 'Tugaskan' : 'Tambahkan',
            changes: names.map((name) => ({ label: `${course.name} · ${cls.label}`, to: `+ ${name}` })),
            onConfirm: () => {
              if (kind === 'asisten') nims.forEach((n) => setClassAssistant(cls.id, n, true));
              else enroll(cls.id, nims);
              toast({ title: kind === 'asisten' ? 'Asisten ditugaskan' : `${nims.length} praktikan ditambahkan`, tone: 'success' });
            },
          });
        }}
      />
      {dialog}
      {newSession.dialog}
    </Screen>
  );
}

/** Aslab: pick the class to move a praktikan (same course) or an asprak (any class) to. */
function MoveDialog({
  target,
  cls,
  onClose,
  onMove,
}: {
  target: { user: User; kind: 'praktikan' | 'asisten' } | null;
  cls: ClassGroup;
  onClose: () => void;
  onMove: (to: ClassGroup) => void;
}) {
  const { state } = useStore();
  const [query, setQuery] = useState('');
  const options = state.classes
    .filter((c) => c.id !== cls.id && (target?.kind === 'asisten' || c.courseId === cls.courseId))
    .filter((c) => !target || (!c.studentNims.includes(target.user.nim) && !c.assistantNims.includes(target.user.nim)))
    .map((c) => ({ c, name: `${state.courses.find((x) => x.id === c.courseId)?.name ?? ''} · ${c.label}` }))
    .filter(({ name }) => !query.trim() || name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[94vw] max-w-md gap-3 rounded-3xl">
        <DialogHeader>
          <DialogTitle>Pindahkan {target?.user.name}</DialogTitle>
          <DialogDescription>
            {target?.kind === 'praktikan' ? 'Ke kelas lain dari mata kuliah yang sama. Jadwal praktikum tidak berubah, hanya anggotanya.' : 'Ke kelas lain yang akan dia pegang.'}
          </DialogDescription>
        </DialogHeader>
        {target?.kind === 'asisten' && <SearchField placeholder="Cari kelas" value={query} onChangeText={setQuery} />}
        <ScrollView className="max-h-[55vh]">
          <RowGroup>
            {options.length === 0 && <EmptyState icon={Users} title="Tidak ada kelas tujuan" body="Buat kelas lain untuk mata kuliah ini dulu." />}
            {options.map(({ c, name }, i) => {
              const lab = state.labs.find((l) => l.id === c.labId);
              return (
                <View key={c.id}>
                  {i > 0 && <RowDivider />}
                  <Pressable accessibilityRole="button" onPress={() => onMove(c)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
                    <View className="min-w-0 flex-1">
                      <Text className="text-[15px] font-semibold" numberOfLines={1}>{name}</Text>
                      <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                        {weekdayName(c.weekday)} {c.startTime} · {lab?.name ?? ''} · {c.studentNims.length} praktikan
                      </Text>
                    </View>
                    <Icon as={ArrowRightLeft} className="text-muted-foreground size-4" />
                  </Pressable>
                </View>
              );
            })}
          </RowGroup>
        </ScrollView>
      </DialogContent>
    </Dialog>
  );
}

function AddMembersDialog({
  kind,
  cls,
  onClose,
  onAdd,
}: {
  kind: 'praktikan' | 'asisten' | null;
  cls: ClassGroup;
  onClose: () => void;
  onAdd: (nims: string[]) => void;
}) {
  const { state } = useStore();
  const [picked, setPicked] = useState<string[]>([]);
  const [prev, setPrev] = useState(kind);
  if (kind !== prev) {
    setPrev(kind);
    setPicked([]);
  }
  const isStaff = kind === 'asisten';
  // Asisten: staff accounts (the koordinator too). Praktikan: anyone but the koordinator, since an
  // asisten may take a course too. Nobody can be both in the same class.
  const candidates = useMemo(() => state.users.filter((u) => (isStaff ? u.role !== 'PRAKTIKAN' : u.role !== 'SUPERADMIN')), [state.users, isStaff]);
  const taken = useMemo(() => new Set([...cls.assistantNims, ...cls.studentNims]), [cls]);
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[94vw] max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>{isStaff ? 'Tugaskan asisten' : 'Tambah praktikan'}</DialogTitle>
          <DialogDescription>
            {isStaff ? 'Cari asisten berdasarkan nama atau NIM.' : 'Ketik nama atau NIM lalu Enter. Bisa juga tempel daftar NIM dari Excel atau SIAP.'}
          </DialogDescription>
        </DialogHeader>
        <PeoplePicker candidates={candidates} taken={taken} takenLabel="Sudah di kelas" value={picked} onChange={setPicked} allowNewNim={!isStaff} />
        <DialogFooter>
          <Button className="h-12 rounded-2xl" disabled={!picked.length} onPress={() => onAdd(picked)}>
            <Icon as={UserPlus} className="text-primary-foreground size-4" />
            <Text>{picked.length ? `Lanjut · ${picked.length} orang` : 'Pilih minimal satu'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A class's change log, newest first, loaded page by page. */
function ClassLog({ classId }: { classId: string }) {
  const me = useMe();
  const isAdmin = me.role === 'SUPERADMIN';
  const page = usePaged<AuditEntry>(
    {
      coll: 'log',
      where: isAdmin ? [['classId', '==', classId]] : [['staffNims', 'array-contains', me.nim], ['classId', '==', classId]],
      orderBy: ['at', 'desc'],
    },
    50,
  );
  return (
    <View className="gap-3">
      <LogIntegrity entries={page.items} contiguous={false} />
      <AuditList entries={page.items} empty={page.loading ? 'Memuat…' : 'Belum ada perubahan di kelas ini.'} />
      {page.hasMore && (
        <Button variant="outline" className="h-11 self-center rounded-full px-6" onPress={page.more}>
          <Text>{page.loading ? 'Memuat…' : 'Muat catatan lama'}</Text>
        </Button>
      )}
    </View>
  );
}

/* ---------------------------------------------------------------- Student */

/** Praktikan: their own attendance, scores, and the class's assistants. No one else's data. */
function StudentClass({ cls }: { cls: ClassGroup }) {
  const { state } = useStore();
  const me = useMe();
  const course = state.courses.find((c) => c.id === cls.courseId) ?? { id: '', code: '', name: 'Praktikum', semester: '' };
  const lab = state.labs.find((l) => l.id === cls.labId);
  const sessions = state.sessions.filter((s) => s.classId === cls.id).sort((a, b) => a.meetingNo - b.meetingNo);
  const stat = studentStats(state, me.nim).perClass.find((p) => p.cls.id === cls.id);
  const book = gradeBook(state, cls.id);
  // Only published items are shown. The final grade appears when the asisten turned it on and every
  // item is published (otherwise it would move as drafts get published).
  const visible = book.assignments.filter(isPublished);
  const allPublished = visible.length === book.assignments.length && visible.length > 0;
  const mineRow = book.rows.find((r) => r.user.nim === me.nim);
  const mine = mineRow && {
    ...mineRow,
    final:
      cls.showFinalGrade && allPublished
        ? finalGrade(book.assignments, mineRow.scores, book.graded)
        : undefined,
  };
  const assistants = cls.assistantNims.map((n) => userByNim(state, n)).filter((u): u is User => !!u);
  const done = sessions.filter((s) => s.status === 'SELESAI').length;
  const [sharing, setSharing] = useState(false);

  return (
    <Screen
      width="wide"
      header={<PageHeader title={course.name} subtitle={classSubtitle(cls, lab?.name)} right={<ShareButton onPress={() => setSharing(true)} />} />}
    >
      <ClassShareSheet classId={cls.id} open={sharing} onOpenChange={setSharing} />
      <ClassBanner cls={cls} title={course.name} subtitle={`${cls.label} · ${course.code} · ${weekdayName(cls.weekday)} ${cls.startTime}`} />
      <View className="flex-row gap-3">
        <StatTile
          label="Kehadiran"
          value={`${stat?.tally.rate ?? 100}%`}
          hint={`${stat?.tally.ALPHA ?? 0} alpha`}
          tone={(stat?.tally.rate ?? 100) < 80 ? 'warning' : 'success'}
          bright
        />
        <StatTile label="Pertemuan" value={`${done}/${sessions.length}`} hint="selesai" />
        {FEATURES.grades && (
          <StatTile label="Nilai" value={mine?.final ?? '–'} hint={mine?.final !== undefined ? `huruf ${letterGrade(mine.final)}` : 'belum ada'} />
        )}
      </View>

      {/* Schedule and class links side by side on wide screens, stacked on phones. */}
      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-[300px] flex-1">
          <ClassScheduleCard cls={cls} />
        </View>
        <View className="min-w-[300px] flex-1">
          <ClassLinksCard cls={cls} canEdit={false} />
        </View>
      </View>

      <Columns
        main={
          <Section title="Pertemuan">
            <RowGroup>
              {sessions.map((s, i) => {
                const record = attendanceFor(state, s.id, me.nim);
                return (
                  <View key={s.id}>
                    {i > 0 && <RowDivider />}
                    <Pressable onPress={() => router.push(`/sesi/${s.id}`)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
                      <View className={cn('size-10 items-center justify-center rounded-xl', s.status === 'DIBUKA' ? 'bg-success' : 'bg-muted')}>
                        <Text className={cn('font-bold', s.status === 'DIBUKA' && 'text-white')}>{s.meetingNo}</Text>
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-[15px] font-medium" numberOfLines={1}>
                          {s.topic}
                        </Text>
                        <Text className="text-muted-foreground text-xs">
                          {formatDate(s.startsAt, { weekday: true, short: true })} · {formatTime(s.startsAt)}
                        </Text>
                      </View>
                      {record ? <AttendancePill status={record.status} /> : <SessionStatusPill status={s.status} />}
                    </Pressable>
                  </View>
                );
              })}
            </RowGroup>
          </Section>
        }
        side={
          <>
            {FEATURES.grades && (
              <Section title="Nilai">
                {book.assignments.length === 0 ? (
                  <Surface>
                    <EmptyState icon={FileSpreadsheet} title="Belum ada penilaian" />
                  </Surface>
                ) : (
                  <RowGroup>
                    {book.assignments.map((a, i) => {
                      const score = isPublished(a) ? state.grades[gradeKey(a.id, me.nim)] : undefined;
                      return (
                        <View key={a.id}>
                          {i > 0 && <RowDivider />}
                          <View className="flex-row items-center gap-3 px-4 py-3">
                            <View className="min-w-0 flex-1">
                              <Text className="text-[15px] font-medium" numberOfLines={1}>
                                {a.title}
                              </Text>
                              <Text className="text-muted-foreground font-mono text-xs">bobot {a.weight}%</Text>
                            </View>
                            {!isPublished(a) ? (
                              <Pill label="Belum terbit" />
                            ) : score === undefined ? (
                              <Pill label={book.graded[i] ? 'Kosong' : 'Belum dinilai'} />
                            ) : (
                              <Text className={cn('font-display text-2xl font-extrabold', gradeTone(score))}>{score}</Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                    {mine?.final !== undefined && (
                      <>
                        <RowDivider />
                        <View className="bg-muted flex-row items-center gap-3 px-4 py-3">
                          <Text className="min-w-0 flex-1 text-[15px] font-bold">Nilai akhir</Text>
                          <Text className={cn('font-display text-2xl font-extrabold', gradeTone(mine.final))}>
                            {mine.final} · {letterGrade(mine.final)}
                          </Text>
                        </View>
                      </>
                    )}
                  </RowGroup>
                )}
              </Section>
            )}
            <NotesSection classId={cls.id} />
            <Section title="Asisten">
              <RowGroup>
                {assistants.length === 0 && <EmptyState icon={Users} title="Belum ada asisten" />}
                {assistants.map((a, i) => (
                  <View key={a.nim}>
                    {i > 0 && <RowDivider />}
                    <View className="flex-row items-center gap-3 px-4 py-3">
                      <Avatar name={a.name} size="sm" />
                      <View className="min-w-0 flex-1">
                        <Text className="text-[15px] font-medium" numberOfLines={1}>
                          {a.name}
                        </Text>
                        <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                          {a.email}
                        </Text>
                      </View>
                      {!!a.phone && (
                        <View className="flex-row items-center gap-1">
                          <Icon as={Phone} className="text-muted-foreground size-3.5" />
                          <Text className="text-muted-foreground font-mono text-xs">{a.phone}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                ))}
              </RowGroup>
            </Section>
          </>
        }
      />
    </Screen>
  );
}

/** Praktikan: feedback the asisten wrote for them (per meeting and overall). Hidden when there is none. */
function NotesSection({ classId }: { classId: string }) {
  const { state } = useStore();
  const me = useMe();
  const has = state.notes.some((n) => n.classId === classId && n.nim === me.nim && n.visibility === 'PRAKTIKAN');
  if (!has) return null;
  return (
    <Section title="Catatan asisten">
      <MyNotes classId={classId} />
    </Section>
  );
}
