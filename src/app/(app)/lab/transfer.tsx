import { ArrowRight, Info, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { useConfirm } from '@/components/app/confirm';
import { EmptyState, Surface } from '@/components/app/primitives';
import { PageHeader, Screen } from '@/components/app/screen';
import { TransferPicker } from '@/components/aslab/transfer-picker';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useMe, useStore } from '@/data/store';

export default function TransferPraktikanScreen() {
  const { state, transferStudent, toast } = useStore();
  const me = useMe();
  const { confirm, dialog } = useConfirm();

  const [fromClassId, setFromClassId] = useState(state.classes[0]?.id ?? '');
  const [toClassId, setToClassId] = useState(state.classes[1]?.id ?? '');
  const [selectedNims, setSelectedNims] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  if (me.role !== 'ASLAB') {
    return (
      <Screen header={<PageHeader title="Pindah praktikan" />}>
        <EmptyState icon={ShieldCheck} title="Khusus Aslab" body="Pemindahan praktikan antar laboratorium hanya dapat dilakukan oleh Aslab." />
      </Screen>
    );
  }

  const fromClass = state.classes.find((c) => c.id === fromClassId);
  const toClass = state.classes.find((c) => c.id === toClassId);

  const describeClass = (classId: string) => {
    const cls = state.classes.find((c) => c.id === classId);
    if (!cls) return '-';
    const course = state.courses.find((c) => c.id === cls.courseId);
    const lab = state.labs.find((l) => l.id === cls.labId);
    return `${course?.name ?? cls.courseId} · ${cls.label}${lab ? ` (${lab.name})` : ''}`;
  };

  const handleChangeFrom = (nextFromId: string) => {
    setFromClassId(nextFromId);
    setSelectedNims([]);
    if (toClassId === nextFromId) {
      setToClassId(state.classes.find((c) => c.id !== nextFromId)?.id ?? '');
    }
  };

  const canTransfer = Boolean(fromClass && toClass && fromClass.id !== toClass.id && selectedNims.length > 0 && !submitting);

  const handleSubmit = () => {
    if (!fromClass || !toClass || fromClass.id === toClass.id || !selectedNims.length) return;
    const fromDesc = describeClass(fromClass.id);
    const toDesc = describeClass(toClass.id);
    const count = selectedNims.length;

    confirm({
      title: `Pindahkan ${count} praktikan?`,
      body: `Keanggotaan praktikan akan dipindahkan secara atomik. Riwayat presensi lama tetap tersimpan dan perubahan dicatat di audit log.`,
      confirmLabel: 'Pindahkan',
      changes: [
        { label: 'Asal', to: fromDesc },
        { label: 'Tujuan', to: toDesc },
        { label: 'Jumlah', to: `${count} praktikan` },
      ],
      onConfirm: async () => {
        setSubmitting(true);
        try {
          const moved = await transferStudent({
            fromClassId: fromClass.id,
            toClassId: toClass.id,
            nims: selectedNims,
          });
          setSelectedNims([]);
          toast({
            title: moved ? `${moved} praktikan dipindahkan` : 'Tidak ada praktikan yang dipindahkan',
            body: moved ? `Dipindah ke ${toDesc}.` : 'Periksa pilihan kelas asal, tujuan, dan daftar NIM.',
            tone: moved ? 'success' : 'default',
          });
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <Screen header={<PageHeader title="Pindah praktikan" subtitle="Pindahkan praktikan antar laboratorium / kelas secara atomik" />}>
      <TransferPicker
        state={state}
        fromClassId={fromClassId}
        toClassId={toClassId}
        selectedNims={selectedNims}
        onChangeFrom={handleChangeFrom}
        onChangeTo={setToClassId}
        onChangeSelected={setSelectedNims}
      />

      <Surface className="gap-3 p-4">
        <Text className="text-muted-foreground text-xs font-semibold uppercase tracking-wider">Ringkasan pemindahan</Text>
        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 text-sm font-semibold" numberOfLines={2}>
            {describeClass(fromClassId)}
          </Text>
          <Icon as={ArrowRight} className="text-primary size-4" />
          <Text className="min-w-0 flex-1 text-right text-sm font-semibold" numberOfLines={2}>
            {describeClass(toClassId)}
          </Text>
        </View>
        <View className="bg-muted flex-row items-start gap-2 rounded-xl p-3">
          <Icon as={Info} className="text-muted-foreground mt-0.5 size-4" />
          <Text className="text-muted-foreground min-w-0 flex-1 text-xs leading-4">
            Hanya memindahkan keanggotaan praktikan (tanpa memindahkan jadwal praktikum). Riwayat presensi lama tidak dihapus dan dicatat di log audit.
          </Text>
        </View>
      </Surface>

      <Button size="lg" className="h-14 rounded-2xl" disabled={!canTransfer} onPress={handleSubmit}>
        <Text className="text-base font-bold">
          {submitting ? 'Memindahkan...' : `Pindahkan ${selectedNims.length} Praktikan`}
        </Text>
      </Button>
      {dialog}
    </Screen>
  );
}
