import { BookOpen, ShieldCheck, Timer, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { useConfirm } from '@/components/app/confirm';
import { Chip, EmptyState, Surface } from '@/components/app/primitives';
import { PageHeader, Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { DEFAULT_GRACE_MIN, fineAmountOf, rupiah } from '@/data/fines';
import { useMe, useStore } from '@/data/store';
import type { Course } from '@/data/types';

const GRACE = [0, 5, 10, 15, 20, 30];
const AMOUNTS = [0, 2000, 5000, 10000];

/**
 * Aslab: practicum policy per course. Grace period (late = after start + grace) and the fixed fine
 * per lateness. Applies to check-ins from now on; existing bills keep their amount.
 */
export default function PolicyScreen() {
  const { state } = useStore();
  const me = useMe();
  if (me.role !== 'SUPERADMIN') {
    return (
      <Screen header={<PageHeader title="Kebijakan" />}>
        <EmptyState icon={ShieldCheck} title="Khusus aslab" body="Toleransi terlambat dan denda diatur asisten laboratorium." />
      </Screen>
    );
  }
  const courses = [...state.courses].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Screen header={<PageHeader title="Kebijakan" subtitle="Toleransi terlambat & denda per mata kuliah" />}>
      <Text className="text-muted-foreground text-[13px] leading-5">
        Presensi sampai tepat di akhir toleransi dihitung tepat waktu; lewat dari itu terlambat dan otomatis dapat satu tagihan denda. Izin yang disetujui
        membebaskan denda. Perubahan berlaku untuk presensi berikutnya.
      </Text>
      {courses.map((c) => (
        <CoursePolicy key={c.id} course={c} classes={state.classes.filter((k) => k.courseId === c.id).length} />
      ))}
    </Screen>
  );
}

function CoursePolicy({ course, classes }: { course: Course; classes: number }) {
  const { setCoursePolicy, toast } = useStore();
  const { confirm, dialog } = useConfirm();
  const [grace, setGrace] = useState(course.lateAfterMin ?? DEFAULT_GRACE_MIN);
  const [amount, setAmount] = useState(String(fineAmountOf(course)));
  const amountN = Math.round(Number(amount.replace(/\D/g, '')) || 0);
  const dirty = grace !== (course.lateAfterMin ?? DEFAULT_GRACE_MIN) || course.lateAfterMin === undefined || amountN !== fineAmountOf(course);
  const valid = amountN <= 1_000_000;

  return (
    <Surface className="gap-4 p-4">
      <View className="flex-row items-center gap-3">
        <Icon as={BookOpen} className="text-muted-foreground size-5" />
        <View className="min-w-0 flex-1">
          <Text className="text-[16px] font-bold" numberOfLines={1}>{course.name}</Text>
          <Text className="text-muted-foreground font-mono text-xs">
            {course.code} · {classes} kelas{course.lateAfterMin === undefined ? ' · belum diatur' : ''}
          </Text>
        </View>
      </View>

      <View className="gap-2">
        <View className="flex-row items-center gap-2">
          <Icon as={Timer} className="size-4" />
          <Text className="text-sm font-semibold">Toleransi terlambat</Text>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {GRACE.map((m) => (
            <Chip key={m} label={m ? `${m} mnt` : 'Tanpa toleransi'} active={grace === m} onPress={() => setGrace(m)} />
          ))}
        </View>
      </View>

      <View className="gap-2">
        <View className="flex-row items-center gap-2">
          <Icon as={Wallet} className="size-4" />
          <Text className="text-sm font-semibold">Denda per keterlambatan</Text>
        </View>
        <View className="flex-row flex-wrap gap-2">
          {AMOUNTS.map((a) => (
            <Chip key={a} label={a ? rupiah(a) : 'Tanpa denda'} active={amountN === a} onPress={() => setAmount(String(a))} />
          ))}
        </View>
        <Input keyboardType="number-pad" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} placeholder="Nominal lain, mis. 3000" />
        <Text className="text-muted-foreground text-xs">Nominal tetap untuk setiap kejadian terlambat: {amountN ? rupiah(amountN) : 'tidak ada denda'}.</Text>
      </View>

      <Button
        className="h-11 rounded-2xl"
        disabled={!dirty || !valid}
        onPress={() =>
          confirm({
            title: `Simpan kebijakan ${course.name}?`,
            body: 'Berlaku untuk presensi berikutnya di semua kelas mata kuliah ini. Tagihan yang sudah ada tidak berubah.',
            confirmLabel: 'Simpan',
            changes: [
              { label: 'Toleransi', from: course.lateAfterMin === undefined ? 'per pertemuan' : `${course.lateAfterMin} mnt`, to: `${grace} mnt` },
              { label: 'Denda', from: rupiah(fineAmountOf(course)), to: amountN ? rupiah(amountN) : 'tanpa denda' },
            ],
            onConfirm: () =>
              void setCoursePolicy(course.id, { lateAfterMin: grace, fineAmount: amountN }).then(() =>
                toast({ title: 'Kebijakan disimpan', body: course.name, tone: 'success' }),
              ),
          })
        }
      >
        <Text>{dirty ? 'Simpan' : 'Tersimpan'}</Text>
      </Button>
      {dialog}
    </Surface>
  );
}
