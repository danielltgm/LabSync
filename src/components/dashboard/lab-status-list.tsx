import { router } from 'expo-router';
import { Building, ChevronRight, Clock, MapPin, Monitor } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { EmptyState, IconTile, RowDivider, RowGroup, Surface } from '@/components/app/primitives';
import { Pill, type Tone } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { LabActivityStatus, LabStatusItem } from '@/data/selectors-dashboard';

const STATUS_META: Record<LabActivityStatus, { label: string; tone: Tone; dot?: boolean }> = {
  BERLANGSUNG: { label: 'Sedang berlangsung', tone: 'success', dot: true },
  TERJADWAL: { label: 'Terjadwal', tone: 'info' },
  KOSONG: { label: 'Kosong', tone: 'neutral' },
};

export function LabStatusList({ items, compact = false }: { items: LabStatusItem[]; compact?: boolean }) {
  if (items.length === 0) {
    return (
      <Surface>
        <EmptyState icon={Monitor} title="Belum ada laboratorium" body="Tambahkan data laboratorium terlebih dahulu untuk memantau aktivitas." />
      </Surface>
    );
  }

  return (
    <RowGroup>
      {items.map((item, i) => {
        const meta = STATUS_META[item.status];
        const focus = item.activeSession ?? item.nextSession;
        const targetHref = item.activeSession ? `/sesi/${item.activeSession.id}` : `/lab/${item.lab.id}`;
        return (
          <View key={item.lab.id}>
            {i > 0 && <RowDivider />}
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(targetHref as never)}
              className="active:bg-accent gap-2.5 px-4 py-3.5"
            >
              <View className="flex-row items-start gap-3">
                <IconTile
                  icon={Building}
                  size="sm"
                  tone={item.status === 'BERLANGSUNG' ? 'success' : item.status === 'TERJADWAL' ? 'info' : 'neutral'}
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="min-w-0 flex-1 text-[15px] font-bold" numberOfLines={1}>
                      {item.lab.name}
                    </Text>
                    <Pill tone={meta.tone} label={meta.label} dot={meta.dot} />
                  </View>
                  <View className="mt-0.5 flex-row items-center gap-1.5">
                    <Icon as={MapPin} className="text-muted-foreground size-3.5" />
                    <Text className="text-muted-foreground min-w-0 flex-1 text-xs" numberOfLines={1}>
                      Kode {item.lab.code} · {item.locationText}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1.5">
                    <Icon as={Clock} className="text-muted-foreground size-3.5" />
                    <Text className="text-muted-foreground min-w-0 flex-1 text-xs" numberOfLines={1}>
                      {item.timeText}
                    </Text>
                  </View>
                </View>
                <Icon as={ChevronRight} className="text-muted-foreground mt-1 size-4" />
              </View>

              {!compact && focus && (
                <View className="bg-muted flex-row items-center justify-between gap-2 rounded-2xl px-3 py-2">
                  <View className="min-w-0 flex-1">
                    <Text className="text-xs font-semibold" numberOfLines={1}>
                      {focus.course.name} · {focus.cls.label}
                    </Text>
                    <Text className="text-muted-foreground text-[11px]" numberOfLines={1}>
                      P{focus.meetingNo} · {focus.topic}
                    </Text>
                  </View>
                  <Text className="text-muted-foreground font-mono text-[11px] font-semibold">
                    {item.periodSessionCount} sesi
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        );
      })}
    </RowGroup>
  );
}
