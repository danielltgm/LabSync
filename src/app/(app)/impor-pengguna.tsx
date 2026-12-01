import { router } from 'expo-router';
import { CircleCheck, CircleX, ClipboardPaste, Download, FileSpreadsheet, Info, Mail, Upload, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';

import { Chip, EmptyState, Meter, Segmented, Surface } from '@/components/app/primitives';
import { goBack, PageHeader, Screen, Section } from '@/components/app/screen';
import { Pill, type Tone } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import type { ImportRow } from '@/data/actions';
import { useMe, useStore } from '@/data/store';
import { useDocs } from '@/data/use-live';
import { exportErrorMessage, exportImportReport, exportImportTemplate } from '@/lib/export';
import { buildPreview, classLabel, parseText, TEMPLATE, type Cell, type PreviewRow, type RowStatus } from '@/lib/import-users';
import { cn } from '@/lib/utils';

const STATUS: Record<RowStatus, { label: string; tone: Tone }> = {
  BARU: { label: 'Baru', tone: 'success' },
  PERBARUI: { label: 'Perbarui', tone: 'info' },
  LEWATI: { label: 'Lewati', tone: 'neutral' },
  GALAT: { label: 'Galat', tone: 'danger' },
};
/** Rows per server call: account creation for each new login has to fit in one request. */
const CHUNK = 40;
/** Above this many new accounts, password emails default to off (Firebase limits daily emails). */
const EMAIL_SOFT_LIMIT = 50;

type Phase = { kind: 'edit' } | { kind: 'running'; done: number; total: number; step: string } | { kind: 'done'; report: ReportRow[]; mailed: number; mailFailed: number };
type ReportRow = { line: number; nim: string; name: string; status: string; note?: string };

/** Web only: pick an .xlsx/.csv and read its first sheet. */
async function pickSheet(): Promise<Cell[][] | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const file = await new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
  if (!file) return null;
  if (/\.csv$/i.test(file.name)) return parseText(await file.text());
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)) as Cell[][];
}

export default function ImportUsers() {
  const { state, importUsers, resetPassword, toast } = useStore();
  const me = useMe();
  const [text, setText] = useState('');
  const [fileCells, setFileCells] = useState<Cell[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [role, setRole] = useState<ImportRow['role']>('PRAKTIKAN');
  const [classId, setClassId] = useState<string>('');
  const [update, setUpdate] = useState(false);
  const [mailChoice, setMailChoice] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<RowStatus | 'all'>('all');
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' });

  const cells = useMemo(() => fileCells ?? parseText(text), [fileCells, text]);
  // Look up the NIMs in the file on the server, so the preview knows who already has an account.
  useDocs('users', 'users', cells.flatMap((row) => row.map((c) => String(c ?? '').trim()).filter((v) => /^\d{8,20}$/.test(v))).slice(0, 300));
  const preview = useMemo(() => buildPreview(cells, state, { role, classId: classId || undefined, update }), [cells, state, role, classId, update]);
  const counts = useMemo(() => {
    const c: Record<RowStatus, number> = { BARU: 0, PERBARUI: 0, LEWATI: 0, GALAT: 0 };
    for (const r of preview) c[r.status] += 1;
    return c;
  }, [preview]);
  const newWithEmail = preview.filter((r) => r.status === 'BARU' && r.row.email).length;
  const sendMail = mailChoice ?? newWithEmail <= EMAIL_SOFT_LIMIT;
  const runnable = preview.filter((r) => r.status === 'BARU' || r.status === 'PERBARUI');
  const shown = filter === 'all' ? preview : preview.filter((r) => r.status === filter);
  const classes = useMemo(
    () => [...state.classes].sort((a, b) => classLabel(state, a.id).localeCompare(classLabel(state, b.id))),
    [state],
  );

  if (me.role !== 'SUPERADMIN') {
    return (
      <Screen header={<PageHeader title="Impor pengguna" />}>
        <EmptyState icon={Users} title="Khusus aslab" />
      </Screen>
    );
  }

  const run = async () => {
    const rows = runnable.map((r) => r.row);
    const total = rows.length;
    const report: ReportRow[] = preview
      .filter((r) => r.status === 'GALAT' || r.status === 'LEWATI')
      .map((r) => ({ line: r.line, nim: r.row.nim, name: r.row.name, status: STATUS[r.status].label, note: r.note }));
    const created = new Set<string>();
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        setPhase({ kind: 'running', done: i, total, step: 'Membuat akun' });
        const res = await importUsers(rows.slice(i, i + CHUNK), { update });
        res.created.forEach((n) => created.add(n));
      }
    } catch {
      setPhase({ kind: 'edit' });
      return; // the store already showed why
    }
    for (const r of runnable) {
      report.push({ line: r.line, nim: r.row.nim, name: r.row.name, status: created.has(r.row.nim) ? 'Dibuat' : 'Diperbarui', note: r.classLabels.length ? `Kelas: ${r.classLabels.join(', ')}` : undefined });
    }
    let mailed = 0;
    let mailFailed = 0;
    if (sendMail) {
      const targets = runnable.filter((r) => created.has(r.row.nim) && r.row.email);
      for (let i = 0; i < targets.length; i++) {
        setPhase({ kind: 'running', done: i, total: targets.length, step: 'Mengirim email atur kata sandi' });
        try {
          await resetPassword(targets[i].row.email!);
          mailed += 1;
        } catch {
          mailFailed += 1;
          const row = report.find((x) => x.nim === targets[i].row.nim);
          if (row) row.note = `${row.note ? `${row.note} · ` : ''}email gagal dikirim`;
        }
      }
    }
    report.sort((a, b) => a.line - b.line);
    setPhase({ kind: 'done', report, mailed, mailFailed });
    toast({ title: `${created.size} akun baru dibuat`, body: `${total - created.size} diperbarui.`, tone: 'success' });
  };

  if (phase.kind === 'running') {
    return (
      <Screen header={<PageHeader title="Mengimpor…" />}>
        <Surface className="items-center gap-4 p-8">
          <Icon as={Upload} className="text-primary size-10" />
          <Text className="font-display text-center text-3xl font-extrabold uppercase">{phase.step}</Text>
          <Text className="text-muted-foreground font-mono text-sm">
            {phase.done} / {phase.total}
          </Text>
          <View className="w-full max-w-sm">
            <Meter value={phase.total ? Math.round((phase.done / phase.total) * 100) : 0} />
          </View>
          <Text className="text-muted-foreground text-center text-xs">Biarkan halaman ini terbuka sampai selesai.</Text>
        </Surface>
      </Screen>
    );
  }

  if (phase.kind === 'done') {
    const made = phase.report.filter((r) => r.status === 'Dibuat').length;
    const updated = phase.report.filter((r) => r.status === 'Diperbarui').length;
    const failed = phase.report.filter((r) => r.status === 'Galat').length;
    return (
      <Screen header={<PageHeader title="Impor selesai" />}>
        <Surface className="bg-sage gap-3 p-5">
          <Icon as={CircleCheck} className="text-on-bright size-9" />
          <Text className="font-display text-on-bright text-[34px] font-extrabold uppercase leading-9">{made} akun baru</Text>
          <Text className="text-on-bright text-[15px] leading-6">
            {updated} diperbarui · {failed} galat · {phase.report.length - made - updated - failed} dilewati.
            {phase.mailed ? ` Email atur kata sandi terkirim ke ${phase.mailed} akun.` : ''}
            {phase.mailFailed ? ` ${phase.mailFailed} email gagal dikirim; mereka bisa pakai Lupa sandi di halaman login.` : ''}
          </Text>
        </Surface>
        <Button
          variant="outline"
          className="h-12 rounded-2xl"
          onPress={() => exportImportReport(phase.report).then(() => toast({ title: 'Laporan Excel siap', tone: 'success' })).catch((e) => toast({ title: exportErrorMessage(e), tone: 'danger' }))}
        >
          <Icon as={Download} className="size-4" />
          <Text>Unduh laporan (.xlsx)</Text>
        </Button>
        <Button className="h-12 rounded-2xl" onPress={() => router.replace('/admin')}>
          <Text>Kembali ke Pengguna</Text>
        </Button>
      </Screen>
    );
  }

  return (
    <Screen width="wide" header={<PageHeader title="Impor pengguna" subtitle="Praktikan dan asisten sekaligus" />}>
      <Surface className="gap-3 p-4">
        <View className="flex-row flex-wrap items-center gap-2">
          <Icon as={ClipboardPaste} className="size-5" />
          <Text className="min-w-0 flex-1 font-semibold">Tempel dari Excel / Google Sheets</Text>
          {Platform.OS === 'web' && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onPress={() =>
                void pickSheet()
                  .then((c) => {
                    if (!c) return;
                    setFileCells(c);
                    setFileName(`${c.length} baris dari file`);
                  })
                  .catch(() => toast({ title: 'File tidak bisa dibaca', body: 'Pakai .xlsx atau .csv.', tone: 'danger' }))
              }
            >
              <Icon as={FileSpreadsheet} className="size-4" />
              <Text>Pilih .xlsx / .csv</Text>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="rounded-full"
            onPress={() => exportImportTemplate(TEMPLATE).catch((e) => toast({ title: exportErrorMessage(e), tone: 'danger' }))}
          >
            <Icon as={Download} className="size-4" />
            <Text>Template</Text>
          </Button>
        </View>
        {fileCells ? (
          <View className="bg-muted flex-row items-center gap-3 rounded-2xl px-4 py-3">
            <Icon as={FileSpreadsheet} className="text-success-ink size-5" />
            <Text className="min-w-0 flex-1 text-sm font-semibold">{fileName}</Text>
            <Pressable accessibilityRole="button" onPress={() => setFileCells(null)} hitSlop={8}>
              <Text className="text-primary text-sm font-semibold">Ganti</Text>
            </Pressable>
          </View>
        ) : (
          <Textarea
            value={text}
            onChangeText={setText}
            placeholder={'NIM\tNama\tEmail\tPeran\tKelas\n24060124120001\tRaka Aditya\traka@students.undip.ac.id\tPraktikan\tPAB E'}
            className="min-h-36 font-mono text-[13px]"
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}
        <View className="flex-row items-start gap-2">
          <Icon as={Info} className="text-muted-foreground mt-0.5 size-4" />
          <Text className="text-muted-foreground min-w-0 flex-1 text-xs leading-5">
            Kolom: NIM, Nama, Email, Peran (Praktikan/Asisten), Kelas (mis. “PAB E”, boleh beberapa dipisah koma). Baris judul boleh ada, urutan kolom bebas. Angkatan
            diisi otomatis dari NIM.
          </Text>
        </View>
      </Surface>

      <Surface className="gap-4 p-4">
        <View className="gap-2">
          <Text className="text-sm font-semibold">Peran kalau kolom Peran kosong</Text>
          <Segmented<ImportRow['role']>
            value={role}
            onChange={setRole}
            options={[
              { value: 'PRAKTIKAN', label: 'Praktikan' },
              { value: 'ASISTEN', label: 'Asprak' },
            ]}
          />
        </View>
        <View className="gap-2">
          <Text className="text-sm font-semibold">Masukkan semua ke kelas (opsional)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            <Chip label="Tidak" active={!classId} onPress={() => setClassId('')} />
            {classes.map((c) => (
              <Chip key={c.id} label={classLabel(state, c.id)} active={classId === c.id} onPress={() => setClassId(c.id)} />
            ))}
          </ScrollView>
          <Text className="text-muted-foreground text-xs">Praktikan didaftarkan ke kelas itu, asisten ditugaskan ke kelas itu.</Text>
        </View>
        <ToggleRow
          title="Perbarui akun yang sudah ada"
          hint="Mengisi nama, email, dan angkatan yang kosong. Peran hanya bisa naik (praktikan → asisten), tidak pernah turun."
          checked={update}
          onChange={setUpdate}
        />
        <ToggleRow
          title={`Kirim email atur kata sandi (${newWithEmail} akun baru)`}
          hint={
            newWithEmail > EMAIL_SOFT_LIMIT
              ? `Firebase membatasi jumlah email per hari. Untuk lebih dari ${EMAIL_SOFT_LIMIT} akun, lebih aman matikan ini dan minta praktikan pakai "Lupa sandi".`
              : 'Tanpa email ini, akun baru bisa diaktifkan lewat "Lupa sandi" di halaman login.'
          }
          checked={sendMail}
          onChange={setMailChoice}
          icon={Mail}
        />
      </Surface>

      <Section title={`Pratinjau · ${preview.length} baris`}>
        {preview.length === 0 ? (
          <Surface>
            <EmptyState icon={ClipboardPaste} title="Belum ada data" body="Tempel baris dari spreadsheet di atas. Pratinjau muncul di sini sebelum ada yang disimpan." />
          </Surface>
        ) : (
          <>
            <View className="flex-row flex-wrap gap-2">
              <Chip label={`Semua ${preview.length}`} active={filter === 'all'} onPress={() => setFilter('all')} />
              {(Object.keys(STATUS) as RowStatus[]).map((k) => (
                <Chip key={k} label={`${STATUS[k].label} ${counts[k]}`} active={filter === k} onPress={() => setFilter(k)} />
              ))}
            </View>
            <Surface className="overflow-hidden p-0">
              {shown.slice(0, 300).map((r, i) => (
                <PreviewLine key={`${r.line}-${r.row.nim}`} r={r} first={i === 0} />
              ))}
              {shown.length > 300 && <Text className="text-muted-foreground p-3 text-center text-xs">+{shown.length - 300} baris lagi</Text>}
            </Surface>
          </>
        )}
      </Section>

      <View className="flex-row gap-2">
        <Button variant="outline" className="h-14 flex-1 rounded-2xl" onPress={() => goBack('/admin')}>
          <Text>Batal</Text>
        </Button>
        <Button className="h-14 flex-[2] rounded-2xl" disabled={!runnable.length} onPress={() => void run()}>
          <Icon as={Upload} className="text-primary-foreground size-4" />
          <Text className="font-bold">
            {runnable.length ? `Impor ${counts.BARU} baru${counts.PERBARUI ? ` · ${counts.PERBARUI} perbarui` : ''}` : 'Tidak ada yang diimpor'}
          </Text>
        </Button>
      </View>
      {counts.GALAT > 0 && (
        <View className="flex-row items-center gap-2">
          <Icon as={CircleX} className="text-destructive size-4" />
          <Text className="text-destructive text-xs">{counts.GALAT} baris galat tidak ikut diimpor. Perbaiki di spreadsheet lalu tempel ulang.</Text>
        </View>
      )}
    </Screen>
  );
}

function PreviewLine({ r, first }: { r: PreviewRow; first: boolean }) {
  return (
    <View className={cn('flex-row items-center gap-3 px-4 py-2.5', !first && 'border-border border-t', r.status === 'GALAT' && 'bg-danger-soft/40')}>
      <Text className="text-muted-foreground w-8 font-mono text-[11px]">{r.line}</Text>
      <View className="min-w-0 flex-1">
        <Text className="text-[14px] font-semibold" numberOfLines={1}>
          {r.row.name || '—'}
        </Text>
        <Text className="text-muted-foreground font-mono text-[11px]" numberOfLines={1}>
          {r.row.nim || '—'}
          {r.row.angkatan ? ` · ${r.row.angkatan}` : ''}
          {r.row.role === 'ASISTEN' ? ' · asisten' : ''}
          {r.classLabels.length ? ` · ${r.classLabels.join(', ')}` : ''}
        </Text>
        {!!r.note && (
          <Text className={cn('text-[11px]', r.status === 'GALAT' ? 'text-danger-ink' : 'text-muted-foreground')} numberOfLines={2}>
            {r.note}
          </Text>
        )}
      </View>
      <Pill tone={STATUS[r.status].tone} label={STATUS[r.status].label} />
    </View>
  );
}

function ToggleRow({ title, hint, checked, onChange, icon }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void; icon?: typeof Mail }) {
  return (
    <View className="flex-row items-center gap-3">
      {icon && <Icon as={icon} className="text-muted-foreground size-5" />}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-sm font-semibold">{title}</Text>
        <Text className="text-muted-foreground text-xs leading-5">{hint}</Text>
      </View>
      <Switch checked={checked} onCheckedChange={onChange} />
    </View>
  );
}
