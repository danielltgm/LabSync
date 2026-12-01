import { Receipt, Wallet } from 'lucide-react-native';
import { View } from 'react-native';

import { Avatar, EmptyState, RowDivider, RowGroup, StackedMeter, Surface } from '@/components/app/primitives';
import { Pill, type Tone } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { formatRupiah, type FinanceDisplayStatus, type FinanceSummary } from '@/data/selectors-dashboard';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const STATUS_META: Record<FinanceDisplayStatus, { label: string; tone: Tone }> = {
  paid: { label: 'Lunas', tone: 'success' },
  pending: { label: 'Tertunda', tone: 'warning' },
  unpaid: { label: 'Belum bayar', tone: 'danger' },
  failed: { label: 'Gagal', tone: 'danger' },
  waived: { label: 'Dibebaskan', tone: 'info' },
};

const PAYMENT_TYPE_LABEL: Record<string, string> = {
  qris: 'QRIS',
  bank_transfer: 'Transfer Bank',
  gopay: 'GoPay',
  shopeepay: 'ShopeePay',
  echannel: 'Mandiri Bill',
  cstore: 'Minimarket',
};

export function FinanceSummaryCard({
  summary,
  periodLabel,
  maxRows,
}: {
  summary: FinanceSummary;
  periodLabel: string;
  maxRows?: number;
}) {
  const rows = maxRows !== undefined ? summary.transactions.slice(0, maxRows) : summary.transactions;

  return (
    <View className="gap-3">
      <Surface className="gap-4 p-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <Icon as={Wallet} className="text-success-ink size-4" strokeWidth={2.4} />
              <Text className="text-muted-foreground font-mono text-[11px] font-bold uppercase">
                Denda terbayar · {periodLabel}
              </Text>
            </View>
            <Text className="font-display text-[34px] font-extrabold leading-[38px]">
              {formatRupiah(summary.paidAmount)}
            </Text>
            <Text className="text-muted-foreground text-xs">
              Total tagihan periode ini: {formatRupiah(summary.totalBilledAmount)} ({summary.totalCount} catatan)
            </Text>
          </View>
          <Pill tone={summary.paidCount > 0 ? 'success' : 'neutral'} label={`${summary.paidCount} lunas`} />
        </View>

        <View className="flex-row gap-2">
          <FinanceBucket label="Lunas" amount={summary.paidAmount} count={summary.paidCount} tone="success" />
          <FinanceBucket label="Tertunda" amount={summary.pendingAmount} count={summary.pendingCount} tone="warning" />
          <FinanceBucket label="Belum bayar" amount={summary.unpaidAmount} count={summary.unpaidCount} tone="danger" />
        </View>

        {summary.totalBilledAmount > 0 && (
          <StackedMeter
            parts={[
              { value: summary.paidAmount, tone: 'success' },
              { value: summary.pendingAmount, tone: 'warning' },
              { value: summary.unpaidAmount, tone: 'danger' },
            ]}
          />
        )}

        {summary.waivedCount > 0 && (
          <Text className="text-info-ink text-xs font-medium">
            {summary.waivedCount} tagihan ({formatRupiah(summary.waivedAmount)}) dibebaskan karena izin disetujui.
          </Text>
        )}
      </Surface>

      {rows.length === 0 ? (
        <Surface>
          <EmptyState
            icon={Receipt}
            title="Belum ada transaksi denda"
            body={`Tidak ada catatan denda praktikum pada periode ${periodLabel.toLowerCase()}.`}
          />
        </Surface>
      ) : (
        <RowGroup>
          {rows.map((tx, i) => {
            const meta = STATUS_META[tx.displayStatus];
            const method = tx.paymentType ? (PAYMENT_TYPE_LABEL[tx.paymentType] ?? tx.paymentType.toUpperCase()) : undefined;
            return (
              <View key={`${tx.id}-${tx.fineId}`}>
                {i > 0 && <RowDivider />}
                <View className="flex-row items-center gap-3 px-4 py-3">
                  <Avatar name={tx.studentName} size="sm" />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-[14px] font-semibold" numberOfLines={1}>
                      {tx.studentName}
                    </Text>
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                      {tx.sessionTitle} · {tx.sessionSubtitle}
                    </Text>
                    <Text className="text-muted-foreground font-mono text-[11px]" numberOfLines={1}>
                      {formatDateTime(tx.timestamp)}
                      {method ? ` · ${method}` : ''}
                    </Text>
                  </View>
                  <View className="items-end gap-1">
                    <Text className="font-mono text-[13px] font-bold">{formatRupiah(tx.amount)}</Text>
                    <Pill tone={meta.tone} label={meta.label} />
                  </View>
                </View>
              </View>
            );
          })}
        </RowGroup>
      )}
    </View>
  );
}

function FinanceBucket({
  label,
  amount,
  count,
  tone,
}: {
  label: string;
  amount: number;
  count: number;
  tone: 'success' | 'warning' | 'danger';
}) {
  const bg = tone === 'success' ? 'bg-success-soft' : tone === 'warning' ? 'bg-warning-soft' : 'bg-danger-soft';
  const ink = tone === 'success' ? 'text-success-ink' : tone === 'warning' ? 'text-warning-ink' : 'text-danger-ink';
  return (
    <View className={cn('min-w-0 flex-1 rounded-2xl px-3 py-2.5', bg)}>
      <Text className={cn('font-mono text-[10px] font-bold uppercase', ink)} numberOfLines={1}>
        {label}
      </Text>
      <Text className={cn('mt-0.5 font-mono text-[13px] font-bold', ink)} numberOfLines={1}>
        {formatRupiah(amount)}
      </Text>
      <Text className={cn('text-[11px] font-medium opacity-80', ink)} numberOfLines={1}>
        {count} tagihan
      </Text>
    </View>
  );
}
