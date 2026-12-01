import { AlertCircle, Check, CheckCircle2, X } from 'lucide-react-native';
import { Pressable, ScrollView, View } from 'react-native';

import { Surface } from '@/components/app/primitives';
import { Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import {
  CSV_SCHEMA,
  revalidateBulkRows,
  type BulkCsvKind,
  type BulkReviewRow,
  type BulkValidationContext,
  type ReviewDecision,
} from '@/lib/csv-bulk';
import { cn } from '@/lib/utils';

interface BulkReviewListProps {
  kind: BulkCsvKind;
  rows: BulkReviewRow[];
  validationContext?: BulkValidationContext;
  onChangeRows: (next: BulkReviewRow[]) => void;
  onSubmitAccepted: (acceptedRows: BulkReviewRow[]) => void;
  submitting?: boolean;
  submitLabel?: string;
}

/**
 * Interactive ScrollView preview list for CSV bulk insert.
 * Allows Aslab to accept/deny each row and edit or fill empty fields inline before saving.
 */
export function BulkReviewList({
  kind,
  rows,
  validationContext,
  onChangeRows,
  onSubmitAccepted,
  submitting = false,
  submitLabel = 'Simpan Semua yang Diterima',
}: BulkReviewListProps) {
  const columns = CSV_SCHEMA[kind].columns;
  const accepted = rows.filter((r) => r.decision === 'accept');
  const denied = rows.filter((r) => r.decision === 'deny');
  const invalidAccepted = accepted.filter((r) => Object.keys(r.errors).length > 0);
  const canSubmit = accepted.length > 0 && invalidAccepted.length === 0 && !submitting;

  const updateDecision = (rowId: string, decision: ReviewDecision) => {
    const next = rows.map((r) => (r.id === rowId ? { ...r, decision } : r));
    onChangeRows(revalidateBulkRows(kind, next, validationContext));
  };

  const updateCell = (rowId: string, key: string, value: string) => {
    const next = rows.map((r) =>
      r.id === rowId ? { ...r, values: { ...r.values, [key]: value } } : r,
    );
    onChangeRows(revalidateBulkRows(kind, next, validationContext));
  };

  const setAllDecisions = (decision: ReviewDecision) => {
    const next = rows.map((r) => ({ ...r, decision }));
    onChangeRows(revalidateBulkRows(kind, next, validationContext));
  };

  const denyInvalidRows = () => {
    const next = rows.map((r) =>
      Object.keys(r.errors).length > 0 ? { ...r, decision: 'deny' as const } : r,
    );
    onChangeRows(revalidateBulkRows(kind, next, validationContext));
  };

  if (!rows.length) return null;

  return (
    <View className="gap-3">
      <Surface className="gap-3 p-4">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <View className="flex-row flex-wrap items-center gap-2">
            <Pill tone="success" label={`${accepted.length} diterima`} dot />
            <Pill tone="neutral" label={`${denied.length} ditolak`} />
            {invalidAccepted.length > 0 && (
              <Pill tone="danger" label={`${invalidAccepted.length} perlu diperbaiki`} />
            )}
          </View>
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="outline" className="rounded-full" onPress={() => setAllDecisions('accept')}>
              <Text>Terima semua</Text>
            </Button>
            {invalidAccepted.length > 0 && (
              <Button size="sm" variant="outline" className="rounded-full" onPress={denyInvalidRows}>
                <Text>Tolak yg error</Text>
              </Button>
            )}
          </View>
        </View>

        <ScrollView
          nestedScrollEnabled
          className="max-h-[520px]"
          contentContainerStyle={{ gap: 12, paddingBottom: 4 }}
        >
          {rows.map((row) => {
            const errorEntries = Object.entries(row.errors);
            const isAccepted = row.decision === 'accept';
            const hasErrors = errorEntries.length > 0;

            return (
              <View
                key={row.id}
                className={cn(
                  'rounded-2xl border p-3.5 gap-3',
                  !isAccepted
                    ? 'border-border bg-muted/40 opacity-65'
                    : hasErrors
                      ? 'border-destructive/60 bg-danger-soft/30'
                      : 'border-border bg-background',
                )}
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2">
                    <Text className="font-mono text-xs font-bold">BARIS #{row.rowNumber}</Text>
                    {!isAccepted ? (
                      <Pill tone="neutral" label="Deny (dilewati)" />
                    ) : hasErrors ? (
                      <Pill tone="danger" label={`${errorEntries.length} error`} />
                    ) : (
                      <Pill tone="success" label="Accept · valid" />
                    )}
                  </View>

                  <View className="flex-row items-center gap-1.5">
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Accept baris ${row.rowNumber}`}
                      onPress={() => updateDecision(row.id, 'accept')}
                      className={cn(
                        'flex-row items-center gap-1 rounded-full border px-3 py-1.5',
                        isAccepted ? 'border-success bg-success-soft' : 'border-border bg-card',
                      )}
                    >
                      <Icon as={Check} className={cn('size-3.5', isAccepted ? 'text-success-ink' : 'text-muted-foreground')} />
                      <Text className={cn('text-xs font-semibold', isAccepted ? 'text-success-ink' : 'text-muted-foreground')}>
                        Accept
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Deny baris ${row.rowNumber}`}
                      onPress={() => updateDecision(row.id, 'deny')}
                      className={cn(
                        'flex-row items-center gap-1 rounded-full border px-3 py-1.5',
                        !isAccepted ? 'border-destructive bg-danger-soft' : 'border-border bg-card',
                      )}
                    >
                      <Icon as={X} className={cn('size-3.5', !isAccepted ? 'text-danger-ink' : 'text-muted-foreground')} />
                      <Text className={cn('text-xs font-semibold', !isAccepted ? 'text-danger-ink' : 'text-muted-foreground')}>
                        Deny
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {hasErrors && isAccepted && (
                  <View className="bg-danger-soft flex-row items-start gap-2 rounded-xl p-2.5">
                    <Icon as={AlertCircle} className="text-danger-ink mt-0.5 size-4" />
                    <Text className="text-danger-ink min-w-0 flex-1 text-xs leading-4">
                      {errorEntries.map(([, msg]) => msg).join(' · ')}
                    </Text>
                  </View>
                )}

                <View className="gap-2.5">
                  {columns.map((col) => {
                    const val = row.values[col.key] ?? '';
                    const fieldErr = isAccepted ? row.errors[col.key] : undefined;
                    return (
                      <View key={col.key} className="gap-1">
                        <Label className="text-xs">
                          {col.label}
                          {col.required ? ' *' : ''}
                        </Label>
                        <Input
                          value={val}
                          onChangeText={(text) => updateCell(row.id, col.key, text)}
                          placeholder={col.placeholder}
                          keyboardType={col.keyboardType ?? 'default'}
                          autoCapitalize={col.key === 'email' ? 'none' : col.key === 'code' ? 'characters' : 'sentences'}
                          className={cn('h-10 rounded-xl text-sm', fieldErr && 'border-destructive')}
                        />
                        {!!fieldErr && <Text className="text-destructive text-[11px]">{fieldErr}</Text>}
                      </View>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </ScrollView>
      </Surface>

      {invalidAccepted.length > 0 && (
        <Text className="text-destructive text-xs font-medium">
          Perbaiki {invalidAccepted.length} baris berstatus Accept yang masih error atau ubah ke Deny sebelum menyimpan.
        </Text>
      )}

      <Button size="lg" className="h-14 rounded-2xl" disabled={!canSubmit} onPress={() => onSubmitAccepted(accepted)}>
        <Icon as={CheckCircle2} className="text-primary-foreground size-5" />
        <Text className="text-base font-bold">
          {submitting ? 'Menyimpan...' : `${submitLabel} (${accepted.length})`}
        </Text>
      </Button>
    </View>
  );
}
