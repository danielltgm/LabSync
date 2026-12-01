import { router } from 'expo-router';
import { ShieldCheck, UserPlus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { useConfirm } from '@/components/app/confirm';
import { Chip, EmptyState, Segmented, Surface } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { BulkReviewList } from '@/components/aslab/bulk-review-list';
import { CsvUploadCard } from '@/components/aslab/csv-upload-card';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import { useMe, useStore } from '@/data/store';
import {
  revalidateBulkRows,
  rowToStudent,
  type BulkReviewRow,
} from '@/lib/csv-bulk';

type Mode = 'csv' | 'single';

export default function BulkPraktikanScreen() {
  const { state, bulkInsertStudents, toast } = useStore();
  const me = useMe();
  const { confirm, dialog } = useConfirm();

  const [classId, setClassId] = useState(state.classes[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('csv');
  const [rows, setRows] = useState<BulkReviewRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [single, setSingle] = useState({ nim: '', name: '', email: '', angkatan: '2024' });
  const [singleError, setSingleError] = useState('');

  const selectedClass = state.classes.find((c) => c.id === classId);
  const selectedCourse = selectedClass ? state.courses.find((c) => c.id === selectedClass.courseId) : undefined;
  const selectedLab = selectedClass ? state.labs.find((l) => l.id === selectedClass.labId) : undefined;

  const validationContext = useMemo(
    () => ({ existingMemberNims: new Set(selectedClass?.studentNims ?? []) }),
    [selectedClass],
  );

  if (me.role !== 'ASLAB') {
    return (
      <Screen header={<PageHeader title="Bulk insert praktikan" />}>
        <EmptyState icon={ShieldCheck} title="Khusus Aslab" body="Halaman ini hanya dapat diakses oleh Aslab." />
      </Screen>
    );
  }

  const selectClass = (nextId: string) => {
    setClassId(nextId);
    const nextCls = state.classes.find((c) => c.id === nextId);
    const nextCtx = { existingMemberNims: new Set(nextCls?.studentNims ?? []) };
    if (rows.length) setRows((prev) => revalidateBulkRows('praktikan', prev, nextCtx));
  };

  const existingUser = state.users.find((u) => u.nim === single.nim.trim());

  const handleSubmitCsv = (accepted: BulkReviewRow[]) => {
    if (!classId) {
      toast({ title: 'Pilih kelas/lab tujuan terlebih dahulu', tone: 'danger' });
      return;
    }
    const students = accepted.map((r) => rowToStudent(r.values));
    confirm({
      title: `Daftarkan ${students.length} praktikan?`,
      body: `Praktikan diterima akan dimasukkan ke ${selectedCourse?.name ?? ''} · ${selectedClass?.label ?? ''} (${selectedLab?.name ?? '-'}).`,
      confirmLabel: 'Simpan praktikan',
      changes: students.slice(0, 6).map((s) => ({ label: s.nim, to: s.name })),
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertStudents({ classId, students });
          toast({
            title: inserted ? `${inserted} praktikan ditambahkan` : 'Tidak ada praktikan baru',
            body: inserted ? `Masuk ke ${selectedCourse?.name ?? ''} ${selectedClass?.label ?? ''}.` : 'Semua NIM sudah terdaftar di kelas ini.',
            tone: inserted ? 'success' : 'default',
          });
          if (inserted) router.replace(`/kelas/${classId}`);
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  const handleSubmitSingle = () => {
    if (!classId) return setSingleError('Pilih kelas/lab tujuan terlebih dahulu.');
    const prepared = existingUser
      ? {
          nim: existingUser.nim,
          name: single.name.trim() || existingUser.name,
          email: single.email.trim() || existingUser.email,
          angkatan: single.angkatan.trim() || (existingUser.angkatan ? String(existingUser.angkatan) : ''),
        }
      : single;

    const checked = revalidateBulkRows(
      'praktikan',
      [{ id: 'single', rowNumber: 1, values: prepared, decision: 'accept', errors: {} }],
      validationContext,
    )[0];
    const firstErr = Object.values(checked.errors)[0];
    if (firstErr) return setSingleError(firstErr);

    setSingleError('');
    const student = rowToStudent(prepared);
    confirm({
      title: `Tambah ${student.name}?`,
      body: `NIM ${student.nim} akan didaftarkan ke ${selectedCourse?.name ?? ''} · ${selectedClass?.label ?? ''}.`,
      confirmLabel: 'Daftarkan',
      changes: [{ label: student.nim, to: student.name }],
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertStudents({ classId, students: [student] });
          toast({
            title: inserted ? 'Praktikan ditambahkan' : 'Praktikan sudah terdaftar',
            tone: inserted ? 'success' : 'default',
          });
          if (inserted) router.replace(`/kelas/${classId}`);
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <Screen header={<PageHeader title="Bulk / Single Insert Praktikan" subtitle="Masukkan praktikan ke laboratorium / kelas" />}>
      <Section title="1. Pilih laboratorium / kelas target">
        {state.classes.length === 0 ? (
          <Surface className="p-4">
            <Text className="text-muted-foreground text-sm">Belum ada kelas tersedia.</Text>
          </Surface>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {state.classes.map((c) => {
              const course = state.courses.find((x) => x.id === c.courseId);
              const lab = state.labs.find((l) => l.id === c.labId);
              return (
                <Chip
                  key={c.id}
                  label={`${course?.name ?? c.courseId} · ${c.label}${lab ? ` (${lab.code})` : ''}`}
                  active={classId === c.id}
                  onPress={() => selectClass(c.id)}
                />
              );
            })}
          </View>
        )}
        {selectedClass && (
          <Text className="text-muted-foreground text-xs">
            Saat ini terdapat {selectedClass.studentNims.length} praktikan di {selectedLab?.name ?? 'lab terkait'}.
          </Text>
        )}
      </Section>

      <Segmented
        value={mode}
        onChange={setMode}
        options={[
          { value: 'csv', label: 'Upload CSV', count: rows.length || undefined },
          { value: 'single', label: 'Input Satuan' },
        ]}
      />

      {mode === 'csv' ? (
        <View className="gap-4">
          <CsvUploadCard
            kind="praktikan"
            validationContext={validationContext}
            uploadedFileName={fileName}
            rowCount={rows.length}
            onParsed={(parsed, name) => {
              setRows(parsed);
              setFileName(name);
            }}
          />
          <BulkReviewList
            kind="praktikan"
            rows={rows}
            validationContext={validationContext}
            onChangeRows={setRows}
            onSubmitAccepted={handleSubmitCsv}
            submitting={submitting}
            submitLabel="Simpan Semua yang Diterima"
          />
        </View>
      ) : (
        <Surface className="gap-3 p-4">
          <View className="flex-row items-center gap-2">
            <Icon as={UserPlus} className="text-primary size-4" />
            <Text className="text-sm font-bold">Tambah 1 Praktikan</Text>
          </View>
          <View className="gap-1.5">
            <Label>NIM *</Label>
            <Input
              keyboardType="number-pad"
              value={single.nim}
              onChangeText={(nim) => setSingle((s) => ({ ...s, nim: nim.replace(/\D/g, '') }))}
              placeholder="24060124120099"
            />
            {existingUser && (
              <Text className="text-success-ink text-xs">
                Akun ditemukan: {existingUser.name} ({existingUser.email})
              </Text>
            )}
          </View>
          <View className="gap-1.5">
            <Label>Nama Lengkap *</Label>
            <Input
              value={single.name}
              onChangeText={(name) => setSingle((s) => ({ ...s, name }))}
              placeholder={existingUser?.name ?? 'Budi Santoso'}
            />
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1 gap-1.5">
              <Label>Email *</Label>
              <Input
                keyboardType="email-address"
                autoCapitalize="none"
                value={single.email}
                onChangeText={(email) => setSingle((s) => ({ ...s, email }))}
                placeholder={existingUser?.email ?? 'budi@students.labsync.id'}
              />
            </View>
            <View className="w-28 gap-1.5">
              <Label>Angkatan</Label>
              <Input
                keyboardType="number-pad"
                value={single.angkatan}
                onChangeText={(angkatan) => setSingle((s) => ({ ...s, angkatan: angkatan.replace(/\D/g, '') }))}
                placeholder="2024"
              />
            </View>
          </View>
          {!!singleError && <Text className="text-destructive text-xs font-medium">{singleError}</Text>}
          <Button size="lg" className="h-13 rounded-2xl" disabled={submitting} onPress={handleSubmitSingle}>
            <Text className="text-base font-bold">{submitting ? 'Menyimpan...' : 'Daftarkan 1 Praktikan'}</Text>
          </Button>
        </Surface>
      )}
      {dialog}
    </Screen>
  );
}
