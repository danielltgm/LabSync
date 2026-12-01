import { router, useLocalSearchParams } from 'expo-router';
import { Check, CircleCheck, ClipboardPaste, Download, FileSpreadsheet, Info, Mail, Plus, Trash, Upload, Users, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Chip, EmptyState, Meter, SearchField, Surface } from '@/components/app/primitives';
import { goBack, PageHeader, Screen, Section } from '@/components/app/screen';
import { Pill, type Tone } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import type { ImportRow, NewClassRow } from '@/data/actions';
import { useMe, useStore } from '@/data/store';
import { useDocs } from '@/data/use-live';
import { useNow } from '@/hooks/use-now';
import {
  checkClassDraft,
  checkPersonDraft,
  FIELDS,
  KIND_TEXT,
  pickSpreadsheet,
  TEMPLATES,
  toDrafts,
  type Draft,
  type DraftCheck,
  type DraftStatus,
  type ImportKind,
} from '@/lib/bulk-import';
import { exportErrorMessage, exportTemplate } from '@/lib/export';
import { classLabel, parseText } from '@/lib/import-users';
import { angkatanFromNim } from '@/lib/nim';
import { cn } from '@/lib/utils';

const STATUS: Record<DraftStatus, { label: string; tone: Tone }> = {
  SIAP: { label: 'Siap', tone: 'success' },
  LENGKAPI: { label: 'Perlu dilengkapi', tone: 'warning' },
  SUDAH: { label: 'Sudah ada', tone: 'neutral' },
  GALAT: { label: 'Galat', tone: 'danger' },
};
const KINDS: ImportKind[] = ['kelas', 'praktikan', 'asprak'];
/** Rows per server call (account creation has to fit one request). */
const CHUNK = 30;

type Phase = { kind: 'edit' } | { kind: 'running'; done: number; total: number } | { kind: 'done'; saved: number; created: number; moved: number; mailed: number };

/**
 * Aslab bulk insert, one kind per screen (kelas · praktikan · asprak). Every row of the file
 * becomes an editable card: accept or deny it, fix or fill in what's missing, then save.
 */
export default function BulkImport() {
  const params = useLocalSearchParams<{ jenis: string; kelas?: string; mk?: string }>();
  const kind: ImportKind = KINDS.includes(params.jenis as ImportKind) ? (params.jenis as ImportKind) : 'praktikan';
  const { state, createClasses, importUsers, resetPassword, toast } = useStore();
  const me = useMe();
  const now = useNow(60_000);
  const text = KIND_TEXT[kind];
  const startClass = state.classes.find((c) => c.id === params.kelas);
  const [courseId, setCourseId] = useState(params.mk ?? startClass?.courseId ?? '');
  const [classId, setClassId] = useState(startClass?.id ?? '');
  const [classQuery, setClassQuery] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [source, setSource] = useState('');
  const [paste, setPaste] = useState('');
  const [pasting, setPasting] = useState(false);
  const [sendMail, setSendMail] = useState(true);
  const [filter, setFilter] = useState<DraftStatus | 'all'>('all');
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' });

  const course = state.courses.find((c) => c.id === courseId);
  const target = state.classes.find((c) => c.id === classId);
  // Who the NIMs in the file are (accounts already in the system), looked up on the server.
  useDocs('users', 'users', kind === 'kelas' ? [] : drafts.map((d) => d.values.nim.trim()).filter((n) => /^\d{8,20}$/.test(n)).slice(0, 300));

  const checks = useMemo(() => {
    const m = new Map<string, DraftCheck & { row?: NewClassRow }>();
    for (const d of drafts) {
      m.set(d.key, kind === 'kelas' ? checkClassDraft(d, drafts, { course, classes: state.classes, labs: state.labs, now }) : checkPersonDraft(kind, d, drafts, { state, target }));
    }
    return m;
  }, [drafts, kind, course, state, target, now]);
  const counts = useMemo(() => {
    const c: Record<DraftStatus, number> = { SIAP: 0, LENGKAPI: 0, SUDAH: 0, GALAT: 0 };
    for (const d of drafts) c[checks.get(d.key)!.status] += 1;
    return c;
  }, [drafts, checks]);
  const ready = drafts.filter((d) => d.accepted && checks.get(d.key)?.status === 'SIAP');
  const shown = filter === 'all' ? drafts : drafts.filter((d) => checks.get(d.key)?.status === filter);
  const hasTarget = kind === 'kelas' ? !!course : !!target;

  if (me.role !== 'SUPERADMIN') {
    return (
      <Screen header={<PageHeader title={text.title} />}>
        <EmptyState icon={Users} title="Khusus aslab" body="Distribusi praktikan, asprak, dan kelas diatur asisten laboratorium." />
      </Screen>
    );
  }

  const update = (key: string, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const setValue = (key: string, field: string, value: string) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, values: { ...d.values, [field]: value } } : d)));
  const load = (cells: Parameters<typeof toDrafts>[1], name: string) => {
    const next = toDrafts(kind, cells);
    setDrafts(next);
    setSource(`${name} · ${next.length} baris`);
    setFilter('all');
    if (!next.length) toast({ title: 'Tidak ada baris data', body: 'Cek kolomnya sesuai template.', tone: 'danger' });
  };
  const addBlank = () =>
    setDrafts((ds) => [...ds, { key: `m${Date.now().toString(36)}`, line: (ds.at(-1)?.line ?? 0) + 1, values: Object.fromEntries(FIELDS[kind].map((f) => [f.key, ''])), accepted: true, move: true }]);

  const run = async () => {
    const total = ready.length;
    let saved = 0;
    let moved = 0;
    const created: string[] = [];
    try {
      if (kind === 'kelas') {
        const rows = ready.map((d) => checks.get(d.key)!.row!).filter(Boolean);
        for (let i = 0; i < rows.length; i += 10) {
          setPhase({ kind: 'running', done: i, total });
          saved += (await createClasses(courseId, rows.slice(i, i + 10))).length;
        }
      } else {
        const toRow = (d: Draft): ImportRow => {
          const existing = checks.get(d.key)?.existing;
          const nim = d.values.nim.trim();
          const email = d.values.email.trim().toLowerCase();
          const year = angkatanFromNim(nim);
          return {
            nim,
            name: existing?.name ?? d.values.nama.trim(),
            ...(email ? { email } : {}),
            role: kind === 'asprak' ? 'ASISTEN' : 'PRAKTIKAN',
            ...(year ? { angkatan: year } : {}),
            classIds: [classId],
          };
        };
        // Praktikan who switch class from another class of this course go in a separate call (move).
        const groups = kind === 'praktikan'
          ? [ready.filter((d) => checks.get(d.key)?.otherClass && d.move), ready.filter((d) => !(checks.get(d.key)?.otherClass && d.move))]
          : [ready];
        let done = 0;
        for (const [gi, group] of groups.entries()) {
          for (let i = 0; i < group.length; i += CHUNK) {
            setPhase({ kind: 'running', done, total });
            const res = await importUsers(group.slice(i, i + CHUNK).map(toRow), { update: kind === 'asprak', move: kind === 'praktikan' && gi === 0 });
            created.push(...res.created);
            saved += res.enrolled + res.assigned;
            moved += res.moved;
            done += Math.min(CHUNK, group.length - i);
          }
        }
      }
    } catch {
      setPhase({ kind: 'edit' });
      return;
    }
    let mailed = 0;
    if (sendMail && kind !== 'kelas') {
      const emails = ready.filter((d) => created.includes(d.values.nim.trim()) && d.values.email.trim()).map((d) => d.values.email.trim().toLowerCase());
      for (const e of emails) await resetPassword(e).then(() => (mailed += 1)).catch(() => undefined);
    }
    setPhase({ kind: 'done', saved, created: created.length, moved, mailed });
  };

  if (phase.kind === 'running') {
    return (
      <Screen header={<PageHeader title="Menyimpan…" />}>
        <Surface className="items-center gap-4 p-8">
          <Icon as={Upload} className="text-primary size-10" />
          <Text className="font-display text-center text-3xl font-extrabold uppercase">{text.title}</Text>
          <Text className="text-muted-foreground font-mono text-sm">
            {phase.done} / {phase.total}
          </Text>
          <View className="w-full max-w-sm">
            <Meter value={phase.total ? Math.round((phase.done / phase.total) * 100) : 0} />
          </View>
        </Surface>
      </Screen>
    );
  }

  if (phase.kind === 'done') {
    const what = kind === 'kelas' ? 'kelas dibuat' : kind === 'asprak' ? 'asprak ditugaskan' : 'praktikan masuk kelas';
    return (
      <Screen header={<PageHeader title="Impor selesai" />}>
        <Surface className="bg-sage gap-3 p-5">
          <Icon as={CircleCheck} className="text-on-bright size-9" />
          <Text className="font-display text-on-bright text-[34px] font-extrabold uppercase leading-9">
            {phase.saved} {what}
          </Text>
          <Text className="text-on-bright text-[15px] leading-6">
            {kind === 'kelas'
              ? `${course?.name ?? ''}: tiap kelas lengkap dengan jadwal pertemuannya. Tugaskan asprak dan praktikan dari halaman kelasnya.`
              : `${phase.created} akun baru${phase.moved ? ` · ${phase.moved} dipindah dari kelas lain` : ''}${phase.mailed ? ` · email atur kata sandi ke ${phase.mailed} akun` : ''}.`}
          </Text>
        </Surface>
        <Button className="h-12 rounded-2xl" onPress={() => (target ? router.replace(`/kelas/${target.id}`) : router.replace('/kelas'))}>
          <Text>{target ? `Buka ${classLabel(state, target.id)}` : 'Lihat kelas'}</Text>
        </Button>
        <Button variant="outline" className="h-12 rounded-2xl" onPress={() => { setDrafts([]); setSource(''); setPhase({ kind: 'edit' }); }}>
          <Text>Impor lagi</Text>
        </Button>
      </Screen>
    );
  }

  const classes = [...state.classes]
    .filter((c) => !classQuery.trim() || classLabel(state, c.id).toLowerCase().includes(classQuery.trim().toLowerCase()) || (state.courses.find((x) => x.id === c.courseId)?.name ?? '').toLowerCase().includes(classQuery.trim().toLowerCase()))
    // The chosen class first, so it's visible without scrolling the chip row.
    .sort((a, b) => (a.id === classId ? -1 : b.id === classId ? 1 : classLabel(state, a.id).localeCompare(classLabel(state, b.id))));

  return (
    <Screen width="wide" header={<PageHeader title={text.title} subtitle={text.subtitle} />}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
        {KINDS.map((k) => (
          <Chip key={k} label={KIND_TEXT[k].title.replace('Impor k', 'K').replace('Impor p', 'P').replace('Impor a', 'A')} active={k === kind} onPress={() => k !== kind && router.replace({ pathname: '/impor/[jenis]', params: { jenis: k, ...(classId ? { kelas: classId } : {}), ...(courseId ? { mk: courseId } : {}) } })} />
        ))}
      </ScrollView>

      <Section title={kind === 'kelas' ? '1 · Mata kuliah' : '1 · Kelas tujuan'}>
        {kind === 'kelas' ? (
          <View className="flex-row flex-wrap gap-2">
            {state.courses.map((c) => (
              <Chip key={c.id} label={c.name} active={courseId === c.id} onPress={() => setCourseId(c.id)} />
            ))}
          </View>
        ) : (
          <View className="gap-2">
            <SearchField placeholder="Cari kelas atau mata kuliah" value={classQuery} onChangeText={setClassQuery} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {classes.slice(0, 40).map((c) => (
                <Chip key={c.id} label={classLabel(state, c.id)} active={classId === c.id} onPress={() => setClassId(c.id)} />
              ))}
            </ScrollView>
            {target && (
              <Text className="text-muted-foreground text-xs">
                {state.courses.find((x) => x.id === target.courseId)?.name} · {target.label} · {target.studentNims.length} praktikan · {target.assistantNims.length} asprak
              </Text>
            )}
          </View>
        )}
      </Section>

      <Section title="2 · Data">
        <Surface className="gap-3 p-4">
          <View className="flex-row flex-wrap gap-2">
            <Button
              variant="outline"
              className="rounded-full"
              onPress={() => exportTemplate(TEMPLATES[kind], text.sheet, text.file).catch((e) => toast({ title: exportErrorMessage(e), tone: 'danger' }))}
            >
              <Icon as={Download} className="size-4" />
              <Text>Unduh template</Text>
            </Button>
            <Button
              className="rounded-full"
              disabled={!hasTarget}
              onPress={() =>
                void pickSpreadsheet()
                  .then((r) => r && load(r.cells, r.name))
                  .catch(() => toast({ title: 'File tidak bisa dibaca', body: 'Pakai .xlsx atau .csv dari template.', tone: 'danger' }))
              }
            >
              <Icon as={FileSpreadsheet} className="text-primary-foreground size-4" />
              <Text>Pilih file .xlsx / .csv</Text>
            </Button>
            <Button variant="ghost" className="rounded-full" disabled={!hasTarget} onPress={() => setPasting((p) => !p)}>
              <Icon as={ClipboardPaste} className="size-4" />
              <Text>Tempel</Text>
            </Button>
            <Button variant="ghost" className="rounded-full" disabled={!hasTarget} onPress={addBlank}>
              <Icon as={Plus} className="size-4" />
              <Text>Baris manual</Text>
            </Button>
          </View>
          {!hasTarget && <Text className="text-warning-ink text-xs">Pilih {kind === 'kelas' ? 'mata kuliah' : 'kelas tujuan'} dulu.</Text>}
          {pasting && (
            <View className="gap-2">
              <Textarea
                value={paste}
                onChangeText={setPaste}
                placeholder={TEMPLATES[kind].map((r) => r.join('\t')).join('\n')}
                className="min-h-32 font-mono text-[13px]"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Button size="sm" className="self-start rounded-full" disabled={!paste.trim()} onPress={() => { load(parseText(paste), 'Teks tempelan'); setPasting(false); }}>
                <Text>Pakai teks ini</Text>
              </Button>
            </View>
          )}
          {!!source && (
            <View className="bg-muted flex-row items-center gap-2 rounded-2xl px-3 py-2">
              <Icon as={FileSpreadsheet} className="text-success-ink size-4" />
              <Text className="min-w-0 flex-1 text-sm font-semibold" numberOfLines={1}>{source}</Text>
            </View>
          )}
          <View className="flex-row items-start gap-2">
            <Icon as={Info} className="text-muted-foreground mt-0.5 size-4" />
            <Text className="text-muted-foreground min-w-0 flex-1 text-xs leading-5">
              Kolom: {FIELDS[kind].map((f) => f.label).join(', ')}. Baris judul dicocokkan dari namanya, urutan bebas.
              {kind === 'kelas' ? ' Tanggal mulai boleh kosong: dipakai hari itu berikutnya.' : ' NIM yang sudah punya akun cukup NIM-nya saja.'}
            </Text>
          </View>
        </Surface>
      </Section>

      {drafts.length > 0 && (
        <Section title={`3 · Tinjau · ${drafts.length} baris`}>
          <View className="flex-row flex-wrap gap-2">
            <Chip label={`Semua ${drafts.length}`} active={filter === 'all'} onPress={() => setFilter('all')} />
            {(Object.keys(STATUS) as DraftStatus[]).map((k) => (
              <Chip key={k} label={`${STATUS[k].label} ${counts[k]}`} active={filter === k} onPress={() => setFilter(k)} />
            ))}
          </View>
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="outline" className="rounded-full" onPress={() => setDrafts((ds) => ds.map((d) => ({ ...d, accepted: true })))}>
              <Icon as={Check} className="size-3.5" />
              <Text>Terima semua</Text>
            </Button>
            <Button size="sm" variant="outline" className="rounded-full" onPress={() => setDrafts((ds) => ds.map((d) => ({ ...d, accepted: false })))}>
              <Icon as={X} className="size-3.5" />
              <Text>Tolak semua</Text>
            </Button>
          </View>
          {shown.map((d) => (
            <DraftCard
              key={d.key}
              kind={kind}
              draft={d}
              check={checks.get(d.key)!}
              onValue={(f, v) => setValue(d.key, f, v)}
              onAccept={(accepted) => update(d.key, { accepted })}
              onMove={(move) => update(d.key, { move })}
              onRemove={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
            />
          ))}
        </Section>
      )}

      {kind !== 'kelas' && drafts.length > 0 && (
        <Surface className="flex-row items-center gap-3 p-4">
          <Icon as={Mail} className="text-muted-foreground size-5" />
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-semibold">Kirim email atur kata sandi ke akun baru</Text>
            <Text className="text-muted-foreground text-xs">Tanpa ini, akun baru bisa diaktifkan lewat “Lupa sandi”.</Text>
          </View>
          <Switch checked={sendMail} onCheckedChange={setSendMail} />
        </Surface>
      )}

      <View className="flex-row gap-2">
        <Button variant="outline" className="h-14 flex-1 rounded-2xl" onPress={() => goBack('/admin')}>
          <Text>Batal</Text>
        </Button>
        <Button className="h-14 flex-[2] rounded-2xl" disabled={!ready.length || !hasTarget} onPress={() => void run()}>
          <Icon as={Upload} className="text-primary-foreground size-4" />
          <Text className="font-bold">{ready.length ? `Simpan ${ready.length} baris diterima` : 'Belum ada baris siap'}</Text>
        </Button>
      </View>
    </Screen>
  );
}

function DraftCard({
  kind,
  draft,
  check,
  onValue,
  onAccept,
  onMove,
  onRemove,
}: {
  kind: ImportKind;
  draft: Draft;
  check: DraftCheck;
  onValue: (field: string, value: string) => void;
  onAccept: (accepted: boolean) => void;
  onMove: (move: boolean) => void;
  onRemove: () => void;
}) {
  const st = STATUS[check.status];
  const usable = check.status === 'SIAP';
  const on = draft.accepted && usable;
  // Existing accounts: name and email come from the account, only the NIM matters.
  const fields = FIELDS[kind].filter((f) => !(check.existing && (f.key === 'nama' || f.key === 'email')));
  return (
    <Surface className={cn('gap-3 border-2 p-3', on ? 'border-success/40' : draft.accepted ? 'border-transparent' : 'border-transparent opacity-60')}>
      <View className="flex-row items-center gap-2">
        <Text className="text-muted-foreground font-mono text-[11px]">#{draft.line}</Text>
        <Pill tone={st.tone} label={st.label} />
        <View className="flex-1" />
        <View className="bg-muted flex-row rounded-full p-0.5">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: draft.accepted }}
            onPress={() => onAccept(true)}
            className={cn('flex-row items-center gap-1 rounded-full px-3 py-1.5', draft.accepted && 'bg-card')}
          >
            <Icon as={Check} className={cn('size-3.5', draft.accepted ? 'text-success-ink' : 'text-muted-foreground')} />
            <Text className={cn('text-xs font-semibold', !draft.accepted && 'text-muted-foreground')}>Terima</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: !draft.accepted }}
            onPress={() => onAccept(false)}
            className={cn('flex-row items-center gap-1 rounded-full px-3 py-1.5', !draft.accepted && 'bg-card')}
          >
            <Icon as={X} className={cn('size-3.5', !draft.accepted ? 'text-danger-ink' : 'text-muted-foreground')} />
            <Text className={cn('text-xs font-semibold', draft.accepted && 'text-muted-foreground')}>Tolak</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Hapus baris ${draft.line}`} onPress={onRemove} hitSlop={8} className="size-8 items-center justify-center">
          <Icon as={Trash} className="text-muted-foreground size-4" />
        </Pressable>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {fields.map((f) => (
          <View key={f.key} className={cn('gap-1', f.short ? 'min-w-[96px] flex-1 basis-[28%]' : 'min-w-[180px] flex-1 basis-[45%]')}>
            <Text className="text-muted-foreground text-[11px] font-semibold">{f.label}</Text>
            <Input
              value={draft.values[f.key] ?? ''}
              onChangeText={(v) => onValue(f.key, v)}
              placeholder={f.placeholder}
              keyboardType={f.keyboard ?? 'default'}
              autoCapitalize={f.keyboard === 'email-address' ? 'none' : 'sentences'}
              className={cn('h-11 text-[14px]', !draft.values[f.key] && check.status === 'LENGKAPI' && 'border-warning')}
            />
          </View>
        ))}
      </View>
      {check.notes.length > 0 && <Text className={cn('text-xs', check.status === 'GALAT' ? 'text-danger-ink' : 'text-warning-ink')}>{check.notes.join(' · ')}</Text>}
      {check.info.length > 0 && <Text className="text-muted-foreground text-xs">{check.info.join(' · ')}</Text>}
      {check.otherClass && (
        <View className="bg-muted flex-row items-center gap-3 rounded-2xl px-3 py-2">
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-semibold">Pindahkan dari {check.otherClass.label}</Text>
            <Text className="text-muted-foreground text-xs">{draft.move ? 'Dikeluarkan dari kelas lama; riwayatnya tetap tersimpan.' : 'Tetap di kelas lama juga (dua kelas satu mata kuliah).'}</Text>
          </View>
          <Switch checked={draft.move} onCheckedChange={onMove} />
        </View>
      )}
      {!usable && draft.accepted && check.status !== 'SUDAH' && <Text className="text-muted-foreground text-[11px]">Belum ikut disimpan sampai statusnya Siap.</Text>}
    </Surface>
  );
}
