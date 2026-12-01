import { router } from 'expo-router';
import { Building2, ShieldCheck } from 'lucide-react-native';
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
import { Textarea } from '@/components/ui/textarea';
import { GEDUNG_E } from '@/data/demo-seed';
import { useMe, useStore } from '@/data/store';
import {
  revalidateBulkRows,
  rowToLab,
  type BulkReviewRow,
} from '@/lib/csv-bulk';

type Mode = 'csv' | 'single';

export default function BulkLabScreen() {
  const { state, bulkInsertLabs, toast } = useStore();
  const me = useMe();
  const { confirm, dialog } = useConfirm();

  const [courseId, setCourseId] = useState(state.courses[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('csv');
  const [rows, setRows] = useState<BulkReviewRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [single, setSingle] = useState(() => ({
    code: '',
    name: '',
    building: 'Gedung E FSM UNDIP',
    floor: 'Lantai 2',
    lat: String(state.labs[0]?.lat ?? GEDUNG_E.lat),
    lng: String(state.labs[0]?.lng ?? GEDUNG_E.lng),
    radiusM: '45',
    maxAccuracyM: '40',
    capacity: '40',
    defaultLateAfterMin: '15',
    defaultFineAmount: '10000',
    directions: '',
  }));
  const [singleError, setSingleError] = useState('');

  const validationContext = useMemo(
    () => ({ existingLabCodes: new Set(state.labs.map((l) => l.code.trim().toUpperCase())) }),
    [state.labs],
  );

  if (me.role !== 'ASLAB') {
    return (
      <Screen header={<PageHeader title="Bulk insert lab" />}>
        <EmptyState icon={ShieldCheck} title="Khusus Aslab" body="Halaman ini hanya dapat diakses oleh Aslab." />
      </Screen>
    );
  }

  const selectedCourse = state.courses.find((c) => c.id === courseId);

  const handleSubmitCsv = (accepted: BulkReviewRow[]) => {
    if (!courseId) {
      toast({ title: 'Pilih mata kuliah terlebih dahulu', tone: 'danger' });
      return;
    }
    const labs = accepted.map((r) => rowToLab(r.values, courseId));
    confirm({
      title: `Simpan ${labs.length} lab baru?`,
      body: `Semua lab diterima akan ditautkan ke ${selectedCourse?.name ?? courseId}. Baris berstatus Deny dilewati.`,
      confirmLabel: 'Simpan lab',
      changes: labs.slice(0, 6).map((l) => ({ label: l.code, to: l.name })),
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertLabs({ courseId, labs });
          toast({
            title: inserted ? `${inserted} lab ditambahkan` : 'Tidak ada lab baru yang disimpan',
            body: inserted ? `Ditautkan ke ${selectedCourse?.name ?? courseId}.` : 'Kode ruang mungkin sudah terdaftar.',
            tone: inserted ? 'success' : 'default',
          });
          if (inserted) router.replace('/lab');
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  const handleSubmitSingle = () => {
    if (!courseId) return setSingleError('Pilih mata kuliah terlebih dahulu.');
    const checked = revalidateBulkRows(
      'labs',
      [{ id: 'single', rowNumber: 1, values: single, decision: 'accept', errors: {} }],
      validationContext,
    )[0];
    const firstErr = Object.values(checked.errors)[0];
    if (firstErr) return setSingleError(firstErr);

    setSingleError('');
    const lab = rowToLab(single, courseId);
    confirm({
      title: `Tambah ${lab.name}?`,
      body: `Lab kode ${lab.code} akan ditautkan ke ${selectedCourse?.name ?? courseId}.`,
      confirmLabel: 'Tambah lab',
      changes: [
        { label: 'Kode & Nama', to: `${lab.code} · ${lab.name}` },
        { label: 'Mata kuliah', to: selectedCourse?.name ?? courseId },
      ],
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const inserted = await bulkInsertLabs({ courseId, labs: [lab] });
          toast({
            title: inserted ? 'Lab ditambahkan' : 'Gagal menambah lab',
            body: inserted ? `${lab.name} siap dipakai untuk sesi praktikum.` : 'Kode ruang sudah terdaftar.',
            tone: inserted ? 'success' : 'danger',
          });
          if (inserted) router.replace('/lab');
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <Screen header={<PageHeader title="Bulk / Single Insert Lab" subtitle="Tambah banyak atau satu lab per mata kuliah" />}>
      <Section title="1. Pilih mata kuliah target">
        {state.courses.length === 0 ? (
          <Surface className="p-4">
            <Text className="text-muted-foreground text-sm">Belum ada mata kuliah tersedia.</Text>
          </Surface>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {state.courses.map((c) => (
              <Chip
                key={c.id}
                label={`${c.code} · ${c.name}`}
                active={courseId === c.id}
                onPress={() => setCourseId(c.id)}
              />
            ))}
          </View>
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
            kind="labs"
            validationContext={validationContext}
            uploadedFileName={fileName}
            rowCount={rows.length}
            onParsed={(parsed, name) => {
              setRows(parsed);
              setFileName(name);
            }}
          />
          <BulkReviewList
            kind="labs"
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
            <Icon as={Building2} className="text-primary size-4" />
            <Text className="text-sm font-bold">Tambah 1 Laboratorium</Text>
          </View>
          <View className="flex-row gap-3">
            <View className="w-28 gap-1.5">
              <Label>Kode *</Label>
              <Input
                value={single.code}
                onChangeText={(code) => setSingle((s) => ({ ...s, code }))}
                placeholder="E"
                autoCapitalize="characters"
              />
            </View>
            <View className="flex-1 gap-1.5">
              <Label>Nama Lab *</Label>
              <Input
                value={single.name}
                onChangeText={(name) => setSingle((s) => ({ ...s, name }))}
                placeholder="Lab Informatika E"
              />
            </View>
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1 gap-1.5">
              <Label>Gedung *</Label>
              <Input value={single.building} onChangeText={(building) => setSingle((s) => ({ ...s, building }))} />
            </View>
            <View className="w-32 gap-1.5">
              <Label>Lantai *</Label>
              <Input value={single.floor} onChangeText={(floor) => setSingle((s) => ({ ...s, floor }))} />
            </View>
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1 gap-1.5">
              <Label>Latitude *</Label>
              <Input
                keyboardType="numbers-and-punctuation"
                value={single.lat}
                onChangeText={(lat) => setSingle((s) => ({ ...s, lat }))}
              />
            </View>
            <View className="flex-1 gap-1.5">
              <Label>Longitude *</Label>
              <Input
                keyboardType="numbers-and-punctuation"
                value={single.lng}
                onChangeText={(lng) => setSingle((s) => ({ ...s, lng }))}
              />
            </View>
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1 gap-1.5">
              <Label>Radius (m)</Label>
              <Input
                keyboardType="number-pad"
                value={single.radiusM}
                onChangeText={(radiusM) => setSingle((s) => ({ ...s, radiusM: radiusM.replace(/\D/g, '') }))}
              />
            </View>
            <View className="flex-1 gap-1.5">
              <Label>Akurasi maks (m)</Label>
              <Input
                keyboardType="number-pad"
                value={single.maxAccuracyM}
                onChangeText={(maxAccuracyM) => setSingle((s) => ({ ...s, maxAccuracyM: maxAccuracyM.replace(/\D/g, '') }))}
              />
            </View>
            <View className="flex-1 gap-1.5">
              <Label>Kapasitas</Label>
              <Input
                keyboardType="number-pad"
                value={single.capacity}
                onChangeText={(capacity) => setSingle((s) => ({ ...s, capacity: capacity.replace(/\D/g, '') }))}
              />
            </View>
          </View>
          <View className="flex-row gap-3">
            <View className="flex-1 gap-1.5">
              <Label>Grace period (mnt)</Label>
              <Input
                keyboardType="number-pad"
                value={single.defaultLateAfterMin}
                onChangeText={(defaultLateAfterMin) => setSingle((s) => ({ ...s, defaultLateAfterMin: defaultLateAfterMin.replace(/\D/g, '') }))}
              />
            </View>
            <View className="flex-1 gap-1.5">
              <Label>Denda default (Rp)</Label>
              <Input
                keyboardType="number-pad"
                value={single.defaultFineAmount}
                onChangeText={(defaultFineAmount) => setSingle((s) => ({ ...s, defaultFineAmount: defaultFineAmount.replace(/\D/g, '') }))}
              />
            </View>
          </View>
          <View className="gap-1.5">
            <Label>Petunjuk arah</Label>
            <Textarea
              value={single.directions}
              onChangeText={(directions) => setSingle((s) => ({ ...s, directions }))}
              placeholder="Contoh: Dari tangga utara belok kiri"
              className="min-h-16"
            />
          </View>
          {!!singleError && <Text className="text-destructive text-xs font-medium">{singleError}</Text>}
          <Button size="lg" className="h-13 rounded-2xl" disabled={submitting} onPress={handleSubmitSingle}>
            <Text className="text-base font-bold">{submitting ? 'Menyimpan...' : 'Tambah 1 Laboratorium'}</Text>
          </Button>
        </Surface>
      )}
      {dialog}
    </Screen>
  );
}
