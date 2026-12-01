import { router } from 'expo-router';
import { ShieldCheck, UserCheck } from 'lucide-react-native';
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
  rowToAssistant,
  type BulkReviewRow,
} from '@/lib/csv-bulk';

type Mode = 'csv' | 'single';

export default function BulkAsprakScreen() {
  const { state, bulkInsertAssistants, toast } = useStore();
  const me = useMe();
  const { confirm, dialog } = useConfirm();

  const [classId, setClassId] = useState(state.classes[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('csv');
  const [rows, setRows] = useState<BulkReviewRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [single, setSingle] = useState({ nim: '', name: '', email: '', phone: '' });
  const [singleError, setSingleError] = useState('');

  const selectedClass = state.classes.find((c) => c.id === classId);
  const selectedCourse = selectedClass ? state.courses.find((c) => c.id === selectedClass.courseId) : undefined;
  const selectedLab = selectedClass ? state.labs.find((l) => l.id === selectedClass.labId) : undefined;

  const validationContext = useMemo(
    () => ({ existingMemberNims: new Set(selectedClass?.assistantNims ?? []) }),
    [selectedClass],
  );

  const availableAsprak = useMemo(
    () => state.users.filter((u) => u.role === 'ASPRAK' && !selectedClass?.assistantNims.includes(u.nim)),
    [state.users, selectedClass],
  );

  if (me.role !== 'ASLAB') {
    return (
      <Screen header={<PageHeader title="Bulk insert asprak" />}>
        <EmptyState icon={ShieldCheck} title="Khusus Aslab" body="Halaman ini hanya dapat diakses oleh Aslab." />
      </Screen>
    );
  }

  const selectClass = (nextId: string) => {
    setClassId(nextId);
    const nextCls = state.classes.find((c) => c.id === nextId);
    const nextCtx = { existingMemberNims: new Set(nextCls?.assistantNims ?? []) };
    if (rows.length) setRows((prev) => revalidateBulkRows('asprak', prev, nextCtx));
  };

  const existingUser = state.users.find((u) => u.nim === single.nim.trim());

  const handleSubmitCsv = (accepted: BulkReviewRow[]) => {
    if (!classId) {
      toast({ title: 'Pilih kelas/lab tujuan terlebih dahulu', tone: 'danger' });
      return;
    }
    const assistants = accepted.map((r) => rowToAssistant(r.values));
    confirm({
      title: `Tugaskan ${assistants.length} asprak?`,
      body: `Asprak diterima akan ditugaskan ke ${selectedCourse?.name ?? ''} · ${selectedClass?.label ?? ''} (${selectedLab?.name ?? '-'}).`,
      confirmLabel: 'Simpan asprak',
      changes: assistants.slice(0, 6).map((a) => ({ label: a.nim, to: a.name })),
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertAssistants({ classId, assistants });
          toast({
            title: inserted ? `${inserted} asprak ditugaskan` : 'Tidak ada asprak baru',
            body: inserted ? `Ditugaskan ke ${selectedCourse?.name ?? ''} ${selectedClass?.label ?? ''}.` : 'Semua NIM sudah menjadi asprak kelas ini.',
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
          phone: single.phone.trim() || existingUser.phone || '',
        }
      : single;

    const checked = revalidateBulkRows(
      'asprak',
      [{ id: 'single', rowNumber: 1, values: prepared, decision: 'accept', errors: {} }],
      validationContext,
    )[0];
    const firstErr = Object.values(checked.errors)[0];
    if (firstErr) return setSingleError(firstErr);

    setSingleError('');
    const assistant = rowToAssistant(prepared);
    confirm({
      title: `Tugaskan ${assistant.name}?`,
      body: `NIM ${assistant.nim} akan ditugaskan sebagai Asprak di ${selectedCourse?.name ?? ''} · ${selectedClass?.label ?? ''}.`,
      confirmLabel: 'Tugaskan',
      changes: [{ label: assistant.nim, to: assistant.name }],
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertAssistants({ classId, assistants: [assistant] });
          toast({
            title: inserted ? 'Asprak ditugaskan' : 'Asprak sudah terdaftar',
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
    <Screen header={<PageHeader title="Bulk / Single Insert Asprak" subtitle="Tugaskan asprak ke laboratorium / kelas" />}>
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
            Saat ini terdapat {selectedClass.assistantNims.length} asprak di {selectedLab?.name ?? 'lab terkait'}.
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
            kind="asprak"
            validationContext={validationContext}
            uploadedFileName={fileName}
            rowCount={rows.length}
            onParsed={(parsed, name) => {
              setRows(parsed);
              setFileName(name);
            }}
          />
          <BulkReviewList
            kind="asprak"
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
            <Icon as={UserCheck} className="text-primary size-4" />
            <Text className="text-sm font-bold">Tambah / Tugaskan 1 Asprak</Text>
          </View>
          {availableAsprak.length > 0 && (
            <View className="gap-1.5">
              <Text className="text-muted-foreground text-xs">Isi cepat dari akun Asprak terdaftar:</Text>
              <View className="flex-row flex-wrap gap-2">
                {availableAsprak.map((u) => (
                  <Chip
                    key={u.nim}
                    label={u.name}
                    active={single.nim === u.nim}
                    onPress={() => setSingle({ nim: u.nim, name: u.name, email: u.email, phone: u.phone ?? '' })}
                  />
                ))}
              </View>
            </View>
          )}
          <View className="gap-1.5">
            <Label>NIM *</Label>
            <Input
              keyboardType="number-pad"
              value={single.nim}
              onChangeText={(nim) => setSingle((s) => ({ ...s, nim: nim.replace(/\D/g, '') }))}
              placeholder="24060122130088"
            />
            {existingUser && (
              <Text className="text-success-ink text-xs">
                Akun ditemukan: {existingUser.name} ({existingUser.role})
              </Text>
            )}
          </View>
          <View className="gap-1.5">
            <Label>Nama Lengkap *</Label>
            <Input
              value={single.name}
              onChangeText={(name) => setSingle((s) => ({ ...s, name }))}
              placeholder={existingUser?.name ?? 'Nadia Kusuma'}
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
                placeholder={existingUser?.email ?? 'nadia@labsync.id'}
              />
            </View>
            <View className="w-36 gap-1.5">
              <Label>No. HP</Label>
              <Input
                keyboardType="phone-pad"
                value={single.phone}
                onChangeText={(phone) => setSingle((s) => ({ ...s, phone }))}
                placeholder="081234567890"
              />
            </View>
          </View>
          {!!singleError && <Text className="text-destructive text-xs font-medium">{singleError}</Text>}
          <Button size="lg" className="h-13 rounded-2xl" disabled={submitting} onPress={handleSubmitSingle}>
            <Text className="text-base font-bold">{submitting ? 'Menyimpan...' : 'Tugaskan 1 Asprak'}</Text>
          </Button>
        </Surface>
      )}
      {dialog}
    </Screen>
  );
}
