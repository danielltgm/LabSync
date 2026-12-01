import { Check, Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Avatar, Chip, EmptyState, RowDivider, RowGroup, SearchField, Surface } from '@/components/app/primitives';
import { Section } from '@/components/app/screen';
import { Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { DemoState } from '@/data/demo-seed';
import { cn } from '@/lib/utils';

interface TransferPickerProps {
  state: DemoState;
  fromClassId: string;
  toClassId: string;
  selectedNims: string[];
  onChangeFrom: (classId: string) => void;
  onChangeTo: (classId: string) => void;
  onChangeSelected: (nims: string[]) => void;
}

/** Selector for source lab/class, multi-select student roster, and destination lab/class. */
export function TransferPicker({
  state,
  fromClassId,
  toClassId,
  selectedNims,
  onChangeFrom,
  onChangeTo,
  onChangeSelected,
}: TransferPickerProps) {
  const [query, setQuery] = useState('');

  const classLabel = (classId: string) => {
    const cls = state.classes.find((c) => c.id === classId);
    if (!cls) return classId;
    const course = state.courses.find((c) => c.id === cls.courseId);
    const lab = state.labs.find((l) => l.id === cls.labId);
    return `${course?.name ?? cls.courseId} · ${cls.label}${lab ? ` (${lab.code})` : ''}`;
  };

  const fromClass = state.classes.find((c) => c.id === fromClassId);
  const toClass = state.classes.find((c) => c.id === toClassId);
  const selectedSet = useMemo(() => new Set(selectedNims), [selectedNims]);
  const targetMemberSet = useMemo(() => new Set(toClass?.studentNims ?? []), [toClass]);

  const students = useMemo(() => {
    if (!fromClass) return [];
    const q = query.trim().toLowerCase();
    return fromClass.studentNims
      .map((nim) => state.users.find((u) => u.nim === nim) ?? { nim, name: nim, email: '', role: 'PRAKTIKAN' as const })
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.nim.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [fromClass, state.users, query]);

  const toggleNim = (nim: string) => {
    if (selectedSet.has(nim)) onChangeSelected(selectedNims.filter((n) => n !== nim));
    else onChangeSelected([...selectedNims, nim]);
  };

  const selectVisible = () => {
    const merged = new Set([...selectedNims, ...students.map((s) => s.nim)]);
    onChangeSelected(Array.from(merged));
  };

  const targetClasses = state.classes.filter((c) => c.id !== fromClassId);

  return (
    <View className="gap-5">
      <Section title="1. Lab / kelas asal">
        <View className="flex-row flex-wrap gap-2">
          {state.classes.map((c) => (
            <Chip
              key={c.id}
              label={`${classLabel(c.id)} · ${c.studentNims.length}`}
              active={fromClassId === c.id}
              onPress={() => onChangeFrom(c.id)}
            />
          ))}
        </View>
      </Section>

      <Section title={`2. Pilih praktikan (${selectedNims.length} dipilih)`}>
        {!fromClass || !fromClass.studentNims.length ? (
          <Surface className="p-4">
            <EmptyState icon={Users} title="Belum ada praktikan" body="Kelas asal ini belum memiliki praktikan terdaftar." />
          </Surface>
        ) : (
          <Surface className="gap-3 p-4">
            <View className="flex-row flex-wrap items-center gap-2">
              <SearchField
                className="min-w-[180px] flex-1"
                placeholder="Cari nama atau NIM praktikan"
                value={query}
                onChangeText={setQuery}
              />
              <Button size="sm" variant="outline" className="rounded-full" onPress={selectVisible}>
                <Text>Pilih semua</Text>
              </Button>
              {selectedNims.length > 0 && (
                <Button size="sm" variant="ghost" className="rounded-full" onPress={() => onChangeSelected([])}>
                  <Text>Kosongkan</Text>
                </Button>
              )}
            </View>

            <ScrollView nestedScrollEnabled className="max-h-80">
              <RowGroup>
                {students.map((s, idx) => {
                  const checked = selectedSet.has(s.nim);
                  const alreadyInTarget = targetMemberSet.has(s.nim);
                  return (
                    <View key={s.nim}>
                      {idx > 0 && <RowDivider />}
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        onPress={() => toggleNim(s.nim)}
                        className={cn(
                          'flex-row items-center gap-3 px-3 py-3',
                          checked ? 'bg-brand-soft/40' : 'active:bg-accent',
                        )}
                      >
                        <View
                          className={cn(
                            'size-5 items-center justify-center rounded-md border',
                            checked ? 'border-primary bg-primary' : 'border-input bg-background',
                          )}
                        >
                          {checked && <Icon as={Check} className="text-primary-foreground size-3.5" />}
                        </View>
                        <Avatar name={s.name} size="sm" />
                        <View className="min-w-0 flex-1">
                          <Text className="text-sm font-semibold" numberOfLines={1}>{s.name}</Text>
                          <Text className="text-muted-foreground font-mono text-xs">{s.nim}</Text>
                        </View>
                        {alreadyInTarget && <Pill tone="warning" label="Sudah di tujuan" />}
                      </Pressable>
                    </View>
                  );
                })}
              </RowGroup>
            </ScrollView>
          </Surface>
        )}
      </Section>

      <Section title="3. Lab / kelas tujuan">
        {targetClasses.length === 0 ? (
          <Surface className="p-4">
            <Text className="text-muted-foreground text-sm">Minimal butuh 2 kelas untuk memindahkan praktikan.</Text>
          </Surface>
        ) : (
          <View className="flex-row flex-wrap gap-2">
            {targetClasses.map((c) => (
              <Chip
                key={c.id}
                label={`${classLabel(c.id)} · ${c.studentNims.length}`}
                active={toClassId === c.id}
                onPress={() => onChangeTo(c.id)}
              />
            ))}
          </View>
        )}
      </Section>
    </View>
  );
}
