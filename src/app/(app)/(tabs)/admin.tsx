import { router } from 'expo-router';
import { Check, GraduationCap, Pencil, Plus, ShieldCheck, Upload, UserPlus, Users, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useConfirm, type Change } from '@/components/app/confirm';
import { Avatar, Chip, EmptyState, RowDivider, RowGroup, SearchField, Segmented, Surface } from '@/components/app/primitives';
import { Screen, Section, TabTitle } from '@/components/app/screen';
import { Pill, type Tone } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import type { Op, Spec } from '@/data/live';
import { useMe, useStore } from '@/data/store';
import type { ClassGroup, Role, User } from '@/data/types';
import { useCount, usePaged } from '@/data/use-live';
import { classLabel } from '@/lib/import-users';
import { angkatanFromNim, angkatanOf } from '@/lib/nim';
import { cn } from '@/lib/utils';

const ROLE: Record<Role, { label: string; tone: Tone }> = {
  PRAKTIKAN: { label: 'Praktikan', tone: 'neutral' },
  ASISTEN: { label: 'Asprak', tone: 'brand' },
  SUPERADMIN: { label: 'Aslab', tone: 'warning' },
};

type Tab = 'users' | 'assign' | 'requests';
const PAGE = 50;
/** Angkatan chips: this year and the seven before it. */
const YEARS = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);

export default function AdminConsole() {
  const { state, setRole, updateUser, importUsers, toast, markRead, resetPassword } = useStore();
  const me = useMe();
  const [tab, setTab] = useState<Tab>('users');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<number | 'all'>('all');
  const [noClass, setNoClass] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [adding, setAdding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { confirm, dialog } = useConfirm();

  // Filters and search run on the server; the list arrives 50 at a time as the koordinator asks for
  // more, so a faculty of thousands loads as fast as a class of twenty.
  const filters: [string, Op, unknown][] = [
    ...(roleFilter !== 'all' ? [['role', '==', roleFilter] as [string, Op, unknown]] : []),
    ...(yearFilter !== 'all' ? [['angkatan', '==', yearFilter] as [string, Op, unknown]] : []),
    ...(noClass ? [['classCount', '==', 0] as [string, Op, unknown]] : []),
  ];
  const q = query.trim().toLowerCase();
  const byNim = /^\d{2,}$/.test(q);
  const spec: Spec = q
    ? byNim
      ? { coll: 'users', where: filters, prefix: ['__id', q], orderBy: ['__id', 'asc'] }
      : { coll: 'users', where: filters, prefix: ['nameLower', q], orderBy: ['nameLower', 'asc'] }
    : { coll: 'users', where: filters, orderBy: ['nameLower', 'asc'] };
  const list = usePaged<User & { id: string }>(spec, PAGE);
  const users = list.items.map((u) => ({ ...u, nim: u.nim ?? u.id }));

  // Counts from the server (no documents read).
  const total = useCount({ coll: 'users' }, refresh);
  const perRole = {
    PRAKTIKAN: useCount({ coll: 'users', where: [['role', '==', 'PRAKTIKAN']] }, refresh),
    ASISTEN: useCount({ coll: 'users', where: [['role', '==', 'ASISTEN']] }, refresh),
    SUPERADMIN: useCount({ coll: 'users', where: [['role', '==', 'SUPERADMIN']] }, refresh),
  };
  const withoutClass = useCount({ coll: 'users', where: [['classCount', '==', 0]] }, refresh);
  const filtered = useCount(filters.length && !q ? { coll: 'users', where: filters } : null, refresh);
  const requests = state.notifications.filter((n) => n.nim === me.nim && n.type === 'SYSTEM' && n.href === '/admin' && !n.readAt);
  const n = (v: number | null) => (v === null ? '' : ` ${v}`);

  if (me.role !== 'SUPERADMIN') {
    return (
      <Screen tabs>
        <TabTitle title="Pengguna" />
        <EmptyState icon={ShieldCheck} title="Khusus aslab" body="Halaman ini hanya untuk asisten laboratorium (aslab)." />
      </Screen>
    );
  }

  return (
    <Screen tabs>
      <TabTitle eyebrow="Konsol aslab" title="Pengguna" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'users', label: 'Pengguna', count: total ?? undefined },
          { value: 'assign', label: 'Penugasan' },
          { value: 'requests', label: 'Akses', count: requests.length },
        ]}
      />

      {tab === 'users' && (
        <View className="gap-3">
          <View className="flex-row flex-wrap gap-2">
            <SearchField className="min-w-56 flex-1" placeholder="Cari nama atau NIM (awalan)" value={query} onChangeText={setQuery} />
            <Button className="h-12 rounded-full px-5" onPress={() => setAdding(true)}>
              <Icon as={UserPlus} className="text-primary-foreground size-4" />
              <Text>Tambah</Text>
            </Button>
            <Button variant="outline" className="h-12 rounded-full px-5" onPress={() => router.push('/impor-pengguna')}>
              <Icon as={Upload} className="size-4" />
              <Text>Impor</Text>
            </Button>
          </View>

          <View className="flex-row flex-wrap gap-2">
            <Chip label={`Semua${n(total)}`} active={roleFilter === 'all'} onPress={() => setRoleFilter('all')} />
            {(Object.keys(ROLE) as Role[]).map((r) => (
              <Chip key={r} label={`${ROLE[r].label}${n(perRole[r])}`} active={roleFilter === r} onPress={() => setRoleFilter(r)} />
            ))}
            <Chip label={`Belum masuk kelas${n(withoutClass)}`} active={noClass} onPress={() => setNoClass(!noClass)} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            <Chip label="Semua angkatan" active={yearFilter === 'all'} onPress={() => setYearFilter('all')} />
            {YEARS.map((y) => (
              <Chip key={y} label={String(y)} active={yearFilter === y} onPress={() => setYearFilter(y)} />
            ))}
          </ScrollView>
          {filtered !== null && (
            <Text className="text-muted-foreground px-1 text-xs">{filtered} orang cocok dengan filter</Text>
          )}

          {users.length === 0 ? (
            <Surface>
              <EmptyState icon={Users} title={list.loading ? 'Memuat…' : 'Tidak ada yang cocok'} body={list.loading ? undefined : 'Ubah filter atau kata kunci.'} />
            </Surface>
          ) : (
            <RowGroup>
              {users.map((u, i) => (
                <View key={u.nim}>
                  {i > 0 && <RowDivider />}
                  <Pressable accessibilityRole="button" onPress={() => setEditing(u)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
                    <Avatar name={u.name} size="sm" />
                    <View className="min-w-0 flex-1">
                      <Text className="text-[15px] font-medium" numberOfLines={1}>
                        {u.name}
                      </Text>
                      <Text className="text-muted-foreground font-mono text-xs" numberOfLines={1}>
                        {u.nim}
                        {angkatanOf(u) ? ` · ${angkatanOf(u)}` : ''}
                        {u.role !== 'SUPERADMIN' ? ` · ${u.classCount ?? 0} kelas` : ''}
                      </Text>
                    </View>
                    <Pill tone={ROLE[u.role].tone} label={ROLE[u.role].label} />
                  </Pressable>
                </View>
              ))}
            </RowGroup>
          )}
          {list.hasMore && (
            <Button variant="outline" className="h-12 rounded-2xl" onPress={list.more}>
              <Text>{list.loading ? 'Memuat…' : `Muat ${PAGE} lagi`}</Text>
            </Button>
          )}
        </View>
      )}

      {tab === 'assign' && <Assignments />}

      {tab === 'requests' && (
        <Section>
          {requests.length === 0 ? (
            <Surface>
              <EmptyState icon={Users} title="Tidak ada permintaan" body="Permintaan akses asisten dari praktikan muncul di sini." />
            </Surface>
          ) : (
            requests.map((r) => {
              const candidate = state.users.find((u) => r.body.startsWith(u.name));
              return (
                <Surface key={r.id} className="gap-3 p-4">
                  <View className="flex-row items-center gap-3">
                    <Avatar name={candidate?.name ?? '?'} />
                    <View className="min-w-0 flex-1">
                      <Text className="font-semibold">{candidate?.name ?? 'Pengguna'}</Text>
                      <Text className="text-muted-foreground text-xs">{candidate?.nim}</Text>
                    </View>
                  </View>
                  <Text className="text-sm">{r.body}</Text>
                  <View className="flex-row gap-2">
                    <Button
                      variant="outline"
                      className="flex-1 rounded-xl"
                      onPress={() => {
                        markRead(r.id);
                        toast({ title: 'Permintaan ditolak', tone: 'default' });
                      }}
                    >
                      <Icon as={X} className="size-4" />
                      <Text>Tolak</Text>
                    </Button>
                    <Button
                      className="flex-1 rounded-xl"
                      onPress={() => {
                        if (candidate) setRole(candidate.nim, 'ASISTEN');
                        markRead(r.id);
                        toast({ title: `${candidate?.name} sekarang asisten`, body: 'Tugaskan ke kelas di tab Penugasan.', tone: 'success' });
                      }}
                    >
                      <Icon as={Check} className="text-primary-foreground size-4" />
                      <Text>Jadikan asisten</Text>
                    </Button>
                  </View>
                </Surface>
              );
            })
          )}
        </Section>
      )}

      <UserDialog
        user={editing}
        self={editing?.nim === me.nim}
        classes={editing ? state.classes.filter((c) => c.studentNims.includes(editing.nim) || c.assistantNims.includes(editing.nim)).map((c) => classLabel(state, c.id)) : []}
        onClose={() => setEditing(null)}
        onSave={(role, patch) => {
          if (!editing) return;
          const user = editing;
          setEditing(null);
          const changes: Change[] = [];
          if (role !== user.role) changes.push({ label: 'Peran', from: ROLE[user.role].label, to: ROLE[role].label });
          if (patch.name !== user.name) changes.push({ label: 'Nama', from: user.name, to: patch.name });
          if (patch.angkatan !== angkatanOf(user)) changes.push({ label: 'Angkatan', from: angkatanOf(user) ? String(angkatanOf(user)) : '–', to: patch.angkatan ? String(patch.angkatan) : '–' });
          if (!changes.length) return;
          confirm({
            title: `Ubah ${user.name}?`,
            body: role === 'PRAKTIKAN' && user.role !== 'PRAKTIKAN' ? `${user.name} kehilangan akses asisten di semua kelas.` : 'Perubahan tercatat di log.',
            confirmLabel: 'Simpan',
            destructive: role === 'PRAKTIKAN' && user.role !== 'PRAKTIKAN',
            changes,
            onConfirm: () => {
              if (patch.name !== user.name || patch.angkatan !== angkatanOf(user)) void updateUser(user.nim, { name: patch.name, ...(patch.angkatan ? { angkatan: patch.angkatan } : {}) });
              if (role !== user.role) void setRole(user.nim, role);
              toast({ title: 'Data pengguna diperbarui', body: user.name, tone: 'success' });
              setRefresh((r) => r + 1);
            },
          });
        }}
      />
      <AddUserDialog
        open={adding}
        onClose={() => setAdding(false)}
        onSave={async ({ row, isNew }) => {
          setAdding(false);
          const res = await importUsers([row], { update: true });
          setRefresh((r) => r + 1);
          if (isNew && row.email && res.created.length) await resetPassword(row.email).catch(() => undefined);
          const where = row.classIds?.length ? ` dan masuk ${row.classIds.map((id) => classLabel(state, id)).join(', ')}` : '';
          toast({
            title: isNew ? `Akun ${row.role === 'ASISTEN' ? 'asisten' : 'praktikan'} dibuat` : 'Pengguna diperbarui',
            body: isNew ? `${row.name}${where}. Link atur kata sandi dikirim ke ${row.email}.` : `${row.name}${where}.`,
            tone: 'success',
          });
        }}
      />
      {dialog}
    </Screen>
  );
}

/* --------------------------------------------------------------- assign */

/**
 * Penugasan that scales: per class (who assists it) or per asisten (which classes they assist).
 * Each opens a checklist with search; saving shows the +/− summary once.
 */
function Assignments() {
  const { state, setClassAssistants, setAssistantClasses, toast } = useStore();
  const [view, setView] = useState<'kelas' | 'asisten'>('kelas');
  const [query, setQuery] = useState('');
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [classTarget, setClassTarget] = useState<ClassGroup | null>(null);
  const [asstTarget, setAsstTarget] = useState<User | null>(null);
  const { confirm, dialog } = useConfirm();
  // Staff accounts (always loaded): asisten, and the koordinator when they teach too.
  const assistants = useMemo(() => state.users.filter((u) => u.role !== 'PRAKTIKAN').sort((a, b) => a.name.localeCompare(b.name)), [state.users]);
  const load = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of state.classes) for (const n of c.assistantNims) m.set(n, (m.get(n) ?? 0) + 1);
    return m;
  }, [state.classes]);
  const q = query.trim().toLowerCase();
  const classes = state.classes
    .filter((c) => !onlyEmpty || c.assistantNims.length === 0)
    .filter((c) => !q || classLabel(state, c.id).toLowerCase().includes(q) || (state.courses.find((x) => x.id === c.courseId)?.name ?? '').toLowerCase().includes(q))
    .sort((a, b) => classLabel(state, a.id).localeCompare(classLabel(state, b.id)));
  const people = assistants.filter((a) => (!onlyEmpty || !load.get(a.nim)) && (!q || a.name.toLowerCase().includes(q) || a.nim.includes(q)));
  const emptyClasses = state.classes.filter((c) => !c.assistantNims.length).length;
  const idle = assistants.filter((a) => !load.get(a.nim)).length;

  return (
    <View className="gap-3">
      <Segmented
        value={view}
        onChange={(v) => {
          setView(v);
          setOnlyEmpty(false);
        }}
        options={[
          { value: 'kelas', label: 'Per kelas', count: state.classes.length },
          { value: 'asisten', label: 'Per asisten', count: assistants.length },
        ]}
      />
      <View className="flex-row flex-wrap items-center gap-2">
        <SearchField className="min-w-56 flex-1" placeholder={view === 'kelas' ? 'Cari kelas atau mata kuliah' : 'Cari asisten'} value={query} onChangeText={setQuery} />
        <Chip label={view === 'kelas' ? `Tanpa asisten ${emptyClasses}` : `Belum punya kelas ${idle}`} active={onlyEmpty} onPress={() => setOnlyEmpty(!onlyEmpty)} />
      </View>

      {view === 'kelas' ? (
        classes.length === 0 ? (
          <Surface>
            <EmptyState icon={GraduationCap} title="Tidak ada kelas yang cocok" />
          </Surface>
        ) : (
          classes.map((cls) => {
            const course = state.courses.find((c) => c.id === cls.courseId);
            const staff = cls.assistantNims.map((n) => state.users.find((u) => u.nim === n)).filter((u): u is User => !!u);
            return (
              <Surface key={cls.id} className="gap-3 p-4">
                <View className="flex-row items-start gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="font-semibold" numberOfLines={1}>
                      {course?.name} · {cls.label}
                    </Text>
                    <Text className="text-muted-foreground text-xs">
                      {cls.studentNims.length} praktikan · {staff.length ? `${staff.length} asisten` : 'belum ada asisten'}
                    </Text>
                  </View>
                  <Button size="sm" variant={staff.length ? 'outline' : 'default'} className="rounded-full" onPress={() => setClassTarget(cls)}>
                    <Icon as={staff.length ? Pencil : Plus} className={cn('size-3.5', !staff.length && 'text-primary-foreground')} />
                    <Text>{staff.length ? 'Atur' : 'Tugaskan'}</Text>
                  </Button>
                </View>
                {staff.length > 0 && (
                  <View className="flex-row flex-wrap gap-2">
                    {staff.map((a) => (
                      <View key={a.nim} className="bg-brand-soft flex-row items-center gap-1.5 rounded-full py-1 pl-1 pr-3">
                        <Avatar name={a.name} size="sm" className="size-6" />
                        <Text className="text-brand-ink text-xs font-semibold" numberOfLines={1}>
                          {a.name}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </Surface>
            );
          })
        )
      ) : people.length === 0 ? (
        <Surface>
          <EmptyState icon={Users} title="Tidak ada asisten yang cocok" body="Tambah asisten di tab Pengguna, atau lewat Impor." />
        </Surface>
      ) : (
        <RowGroup>
          {people.map((a, i) => (
            <View key={a.nim}>
              {i > 0 && <RowDivider />}
              <Pressable accessibilityRole="button" onPress={() => setAsstTarget(a)} className="active:bg-accent flex-row items-center gap-3 px-4 py-3">
                <Avatar name={a.name} size="sm" />
                <View className="min-w-0 flex-1">
                  <Text className="text-[15px] font-medium" numberOfLines={1}>
                    {a.name}
                  </Text>
                  <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                    {angkatanOf(a) ? `Angkatan ${angkatanOf(a)} · ` : ''}
                    {state.classes
                      .filter((c) => c.assistantNims.includes(a.nim))
                      .map((c) => classLabel(state, c.id))
                      .join(', ') || 'belum punya kelas'}
                  </Text>
                </View>
                <Pill tone={load.get(a.nim) ? 'brand' : 'warning'} label={`${load.get(a.nim) ?? 0} kelas`} />
              </Pressable>
            </View>
          ))}
        </RowGroup>
      )}

      <Checklist
        open={!!classTarget}
        title={classTarget ? `Asisten ${classLabel(state, classTarget.id)}` : ''}
        description="Centang asisten untuk kelas ini. Angka di kanan: jumlah kelas yang sudah dipegang."
        items={assistants.map((a) => ({ id: a.nim, title: a.name, subtitle: `${a.nim}${angkatanOf(a) ? ` · ${angkatanOf(a)}` : ''}`, meta: `${load.get(a.nim) ?? 0} kelas` }))}
        initial={classTarget?.assistantNims ?? []}
        onClose={() => setClassTarget(null)}
        onSave={(next) => {
          const cls = classTarget!;
          setClassTarget(null);
          const added = next.filter((n) => !cls.assistantNims.includes(n));
          const removed = cls.assistantNims.filter((n) => !next.includes(n));
          if (!added.length && !removed.length) return;
          const name = (n: string) => state.users.find((u) => u.nim === n)?.name ?? n;
          confirm({
            title: `Simpan asisten ${classLabel(state, cls.id)}?`,
            body: removed.length ? 'Asisten yang dilepas tidak bisa lagi membuka sesi atau mengubah presensi kelas ini.' : 'Asisten baru dapat notifikasi dan langsung bisa mengelola kelas ini.',
            confirmLabel: 'Simpan',
            destructive: removed.length > 0 && !added.length,
            changes: [...added.map((n) => ({ label: 'Ditugaskan', to: `+ ${name(n)}` })), ...removed.map((n) => ({ label: 'Dilepas', from: name(n), to: 'dilepas' }))],
            onConfirm: () => void setClassAssistants(cls.id, next).then(() => toast({ title: 'Penugasan disimpan', body: `+${added.length} · −${removed.length}`, tone: 'success' })),
          });
        }}
      />
      <Checklist
        open={!!asstTarget}
        title={asstTarget ? `Kelas ${asstTarget.name}` : ''}
        description="Centang kelas yang dipegang asisten ini. Angka di kanan: jumlah asisten kelas itu sekarang."
        items={[...state.classes]
          .sort((a, b) => classLabel(state, a.id).localeCompare(classLabel(state, b.id)))
          .map((c) => ({ id: c.id, title: classLabel(state, c.id), subtitle: state.courses.find((x) => x.id === c.courseId)?.name ?? '', meta: `${c.assistantNims.length} asisten` }))}
        initial={asstTarget ? state.classes.filter((c) => c.assistantNims.includes(asstTarget.nim)).map((c) => c.id) : []}
        onClose={() => setAsstTarget(null)}
        onSave={(next) => {
          const a = asstTarget!;
          setAsstTarget(null);
          const before = state.classes.filter((c) => c.assistantNims.includes(a.nim)).map((c) => c.id);
          const added = next.filter((id) => !before.includes(id));
          const removed = before.filter((id) => !next.includes(id));
          if (!added.length && !removed.length) return;
          confirm({
            title: `Simpan kelas ${a.name}?`,
            body: 'Perubahan berlaku langsung dan tercatat di log.',
            confirmLabel: 'Simpan',
            changes: [...added.map((id) => ({ label: 'Ditugaskan', to: `+ ${classLabel(state, id)}` })), ...removed.map((id) => ({ label: 'Dilepas', from: classLabel(state, id), to: 'dilepas' }))],
            onConfirm: () => void setAssistantClasses(a.nim, next).then(() => toast({ title: 'Penugasan disimpan', body: `+${added.length} · −${removed.length}`, tone: 'success' })),
          });
        }}
      />
      {dialog}
    </View>
  );
}

/** Searchable multi-select with select-all for what is shown. */
function Checklist({
  open,
  title,
  description,
  items,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  description: string;
  items: { id: string; title: string; subtitle?: string; meta?: string }[];
  initial: string[];
  onClose: () => void;
  onSave: (ids: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [prev, setPrev] = useState<string | null>(null);
  const key = open ? `${title}:${initial.join(',')}` : null;
  if (key !== prev) {
    setPrev(key);
    setPicked(initial);
    setQuery('');
  }
  const q = query.trim().toLowerCase();
  const shown = items.filter((i) => !q || i.title.toLowerCase().includes(q) || i.subtitle?.toLowerCase().includes(q));
  const allShown = shown.length > 0 && shown.every((i) => picked.includes(i.id));
  const added = picked.filter((id) => !initial.includes(id)).length;
  const removed = initial.filter((id) => !picked.includes(id)).length;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[94vw] max-w-md gap-3 rounded-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <SearchField placeholder="Cari" value={query} onChangeText={setQuery} />
        <View className="flex-row items-center justify-between">
          <Text className="text-muted-foreground text-xs">{picked.length} dipilih</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPicked((p) => (allShown ? p.filter((id) => !shown.some((s) => s.id === id)) : Array.from(new Set([...p, ...shown.map((s) => s.id)]))))}
            hitSlop={8}
          >
            <Text className="text-primary text-xs font-semibold">{allShown ? 'Hapus centang yang tampil' : 'Centang yang tampil'}</Text>
          </Pressable>
        </View>
        <ScrollView className="max-h-[50vh]">
          <RowGroup>
            {shown.map((i, n) => {
              const on = picked.includes(i.id);
              return (
                <View key={i.id}>
                  {n > 0 && <RowDivider />}
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    onPress={() => toggle(i.id)}
                    className="active:bg-accent flex-row items-center gap-3 px-4 py-3"
                  >
                    <View className={cn('size-6 items-center justify-center rounded-lg border-2', on ? 'bg-primary border-primary' : 'border-input')}>
                      {on && <Icon as={Check} className="text-primary-foreground size-4" strokeWidth={3} />}
                    </View>
                    <View className="min-w-0 flex-1">
                      <Text className={cn('text-[15px]', on ? 'font-semibold' : 'font-medium')} numberOfLines={1}>
                        {i.title}
                      </Text>
                      {!!i.subtitle && (
                        <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                          {i.subtitle}
                        </Text>
                      )}
                    </View>
                    {!!i.meta && <Text className="text-muted-foreground font-mono text-[11px]">{i.meta}</Text>}
                  </Pressable>
                </View>
              );
            })}
            {shown.length === 0 && <EmptyState icon={Users} title="Tidak ada yang cocok" />}
          </RowGroup>
        </ScrollView>
        <DialogFooter>
          <Button className="h-11 rounded-xl" disabled={!added && !removed} onPress={() => onSave(picked)}>
            <Text>{added || removed ? `Simpan (+${added} · −${removed})` : 'Belum ada perubahan'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------------------------------------- dialogs */

function UserDialog({
  user,
  self,
  classes,
  onClose,
  onSave,
}: {
  user: User | null;
  self: boolean;
  classes: string[];
  onClose: () => void;
  onSave: (r: Role, patch: { name: string; angkatan?: number }) => void;
}) {
  const [role, setRole] = useState<Role>('PRAKTIKAN');
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [prev, setPrev] = useState<User | null>(null);
  if (user !== prev) {
    setPrev(user);
    if (user) {
      setRole(user.role);
      setName(user.name);
      setYear(angkatanOf(user) ? String(angkatanOf(user)) : '');
    }
  }
  const y = Number(year);
  const yearOk = !year || (y > 2000 && y <= new Date().getFullYear() + 1);
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[92vw] max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle>{user?.name}</DialogTitle>
          <DialogDescription>
            NIM {user?.nim}
            {user?.email ? ` · ${user.email}` : ''}
            {classes.length ? `\nKelas: ${classes.join(', ')}` : '\nBelum masuk kelas mana pun.'}
          </DialogDescription>
        </DialogHeader>
        <ScrollView className="max-h-[60vh]" contentContainerClassName="gap-3">
          <View className="gap-2">
            <Label nativeID="uname">Nama</Label>
            <Input aria-labelledby="uname" value={name} onChangeText={setName} />
          </View>
          {role !== 'SUPERADMIN' && (
            <View className="gap-2">
              <Label nativeID="uyear">Angkatan</Label>
              <Input aria-labelledby="uyear" keyboardType="number-pad" maxLength={4} value={year} onChangeText={(v) => setYear(v.replace(/\D/g, ''))} placeholder="Dari NIM" />
              {user && angkatanFromNim(user.nim) && <Text className="text-muted-foreground text-xs">Dari NIM: {angkatanFromNim(user.nim)}</Text>}
            </View>
          )}
          <View className="gap-2">
            <Label>Peran</Label>
            {(Object.keys(ROLE) as Role[]).map((r) => (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityState={{ checked: role === r }}
                disabled={self}
                onPress={() => setRole(r)}
                className={cn('flex-row items-center gap-3 rounded-2xl border p-3', role === r ? 'border-primary bg-brand-soft' : 'border-border')}
              >
                <View className={cn('size-5 items-center justify-center rounded-full border-2', role === r ? 'border-primary' : 'border-input')}>
                  {role === r && <View className="bg-primary size-2.5 rounded-full" />}
                </View>
                <Text className="font-medium">{ROLE[r].label}</Text>
              </Pressable>
            ))}
            {self && <Text className="text-muted-foreground text-xs">Kamu tidak bisa mengubah peranmu sendiri.</Text>}
          </View>
        </ScrollView>
        <DialogFooter>
          <Button className="h-11 rounded-xl" disabled={name.trim().length < 3 || !yearOk} onPress={() => onSave(role, { name: name.trim(), angkatan: year ? y : undefined })}>
            <Text>Simpan</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Add one person: praktikan (enrolled into a class) or asisten (assigned). Existing NIMs are updated instead. */
function AddUserDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (v: { row: Parameters<ReturnType<typeof useStore>['importUsers']>[0][number]; isNew: boolean }) => void }) {
  const { state } = useStore();
  const [role, setRole] = useState<'PRAKTIKAN' | 'ASISTEN'>('PRAKTIKAN');
  const [nim, setNim] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [classIds, setClassIds] = useState<string[]>([]);
  const found = state.users.find((u) => u.nim === nim);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const emailTaken = !found && emailOk && state.users.some((u) => u.email?.toLowerCase() === email.trim().toLowerCase());
  const valid = /^\d{8,20}$/.test(nim) && (found || (name.trim().length >= 3 && emailOk && !emailTaken));
  const year = angkatanFromNim(nim);
  const reset = () => {
    setNim('');
    setName('');
    setEmail('');
    setClassIds([]);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[92vw] max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>Tambah pengguna</DialogTitle>
          <DialogDescription>Akun baru menerima email untuk mengatur kata sandi. Untuk banyak orang sekaligus, pakai Impor.</DialogDescription>
        </DialogHeader>
        <ScrollView className="max-h-[62vh]" contentContainerClassName="gap-3" keyboardShouldPersistTaps="handled">
          <Segmented<'PRAKTIKAN' | 'ASISTEN'>
            value={role}
            onChange={setRole}
            options={[
              { value: 'PRAKTIKAN', label: 'Praktikan' },
              { value: 'ASISTEN', label: 'Asprak' },
            ]}
          />
          <View className="gap-2">
            <Label nativeID="anim">NIM</Label>
            <Input aria-labelledby="anim" keyboardType="number-pad" value={nim} onChangeText={(v) => setNim(v.replace(/\D/g, ''))} placeholder="24060124120001" />
            {found ? (
              <Text className="text-success-ink text-xs">
                Sudah terdaftar: {found.name} ({ROLE[found.role].label}).{role === 'ASISTEN' && found.role === 'PRAKTIKAN' ? ' Perannya dinaikkan jadi asisten.' : ''}
              </Text>
            ) : year ? (
              <Text className="text-muted-foreground text-xs">Angkatan {year} (dari NIM)</Text>
            ) : null}
          </View>
          {!found && (
            <>
              <View className="gap-2">
                <Label nativeID="aname">Nama lengkap</Label>
                <Input aria-labelledby="aname" value={name} onChangeText={setName} />
              </View>
              <View className="gap-2">
                <Label nativeID="amail">Email</Label>
                <Input aria-labelledby="amail" keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} placeholder="nama@students.undip.ac.id" />
                {emailTaken && <Text className="text-destructive text-xs">Email ini sudah dipakai akun lain.</Text>}
              </View>
            </>
          )}
          <View className="gap-2">
            <Label>{role === 'ASISTEN' ? 'Tugaskan ke kelas (opsional)' : 'Masukkan ke kelas (opsional)'}</Label>
            <View className="flex-row flex-wrap gap-2">
              {state.classes.map((c) => (
                <Chip
                  key={c.id}
                  label={classLabel(state, c.id)}
                  active={classIds.includes(c.id)}
                  onPress={() => setClassIds((ids) => (ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id]))}
                />
              ))}
            </View>
          </View>
        </ScrollView>
        <DialogFooter>
          <Button
            className="h-11 rounded-xl"
            disabled={!valid}
            onPress={() => {
              onSave({
                row: found
                  ? { nim, name: found.name, role: role === 'ASISTEN' || found.role === 'ASISTEN' ? 'ASISTEN' : 'PRAKTIKAN', classIds }
                  : { nim, name: name.trim(), email: email.trim().toLowerCase(), role, ...(year ? { angkatan: year } : {}), classIds },
                isNew: !found,
              });
              reset();
            }}
          >
            <Text>{found ? 'Simpan' : role === 'ASISTEN' ? 'Buat akun asisten' : 'Buat akun praktikan'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
