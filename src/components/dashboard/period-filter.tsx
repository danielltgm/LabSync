import { CalendarDays } from 'lucide-react-native';
import { View } from 'react-native';

import { Segmented } from '@/components/app/primitives';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { DashboardPeriod } from '@/data/selectors-dashboard';
import { cn } from '@/lib/utils';

const OPTIONS: { value: DashboardPeriod; label: string }[] = [
  { value: 'day', label: 'Hari' },
  { value: 'week', label: 'Minggu' },
  { value: 'month', label: 'Bulan' },
];

export function PeriodFilter({
  value,
  onChange,
  rangeLabel,
  className,
}: {
  value: DashboardPeriod;
  onChange: (period: DashboardPeriod) => void;
  rangeLabel?: string;
  className?: string;
}) {
  return (
    <View className={cn('gap-2', className)}>
      <Segmented value={value} onChange={onChange} options={OPTIONS} />
      {!!rangeLabel && (
        <View className="flex-row items-center gap-1.5 px-1">
          <Icon as={CalendarDays} className="text-muted-foreground size-3.5" />
          <Text className="text-muted-foreground font-mono text-xs font-medium">Periode: {rangeLabel}</Text>
        </View>
      )}
    </View>
  );
}
