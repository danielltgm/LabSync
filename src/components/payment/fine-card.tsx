import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { Surface } from '@/components/app/primitives';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { DemoState } from '@/data/demo-seed';
import type { Fine } from '@/data/types';
import { formatRupiah } from '@/lib/fine-rules';
import { formatDate } from '@/lib/format';
import { PaymentStatusPill } from './payment-status-pill';

export function paymentSessionLabel(state: DemoState, sessionId: string) {
  const session = state.sessions.find((item) => item.id === sessionId);
  if (!session) return `Sesi ${sessionId}`;
  const cls = state.classes.find((item) => item.id === session.classId);
  const course = state.courses.find((item) => item.id === cls?.courseId);
  return [course?.name ?? session.topic, `Pertemuan ${session.meetingNo}`].filter(Boolean).join(' · ');
}

export function FineCard({ fine, sessionLabel }: { fine: Fine; sessionLabel: string }) {
  return (
    <Surface className="overflow-hidden">
      <Pressable
        accessibilityRole="button"
        className="active:bg-accent flex-row items-center gap-3 p-4"
        onPress={() => router.push({ pathname: '/denda/[id]', params: { id: fine.id } })}
      >
        <View className="min-w-0 flex-1 gap-1">
          <Text className="font-semibold">{sessionLabel}</Text>
          <Text className="text-muted-foreground text-sm">Tagihan {formatDate(fine.createdAt, { year: true })}</Text>
          <View className="mt-1 self-start"><PaymentStatusPill status={fine.status} /></View>
        </View>
        <Text className="font-bold">{formatRupiah(fine.amount)}</Text>
        <Icon as={ChevronRight} className="text-muted-foreground size-4" />
      </Pressable>
    </Surface>
  );
}
