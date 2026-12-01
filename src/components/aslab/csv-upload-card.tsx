import { Download, FileSpreadsheet, Upload } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Surface } from '@/components/app/primitives';
import { Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useStore } from '@/data/store';
import {
  CSV_SCHEMA,
  downloadCsvTemplate,
  parseBulkCsv,
  pickCsvFile,
  type BulkCsvKind,
  type BulkReviewRow,
  type BulkValidationContext,
} from '@/lib/csv-bulk';

interface CsvUploadCardProps {
  kind: BulkCsvKind;
  validationContext?: BulkValidationContext;
  onParsed: (rows: BulkReviewRow[], fileName: string) => void;
  uploadedFileName?: string;
  rowCount?: number;
}

/** Card providing template `.csv` download and cross-platform `.csv` file upload + parsing. */
export function CsvUploadCard({
  kind,
  validationContext,
  onParsed,
  uploadedFileName,
  rowCount,
}: CsvUploadCardProps) {
  const { toast } = useStore();
  const [busy, setBusy] = useState<'download' | 'upload' | null>(null);
  const [error, setError] = useState('');
  const schema = CSV_SCHEMA[kind];

  const handleDownload = async () => {
    setBusy('download');
    setError('');
    try {
      const fileName = await downloadCsvTemplate(kind);
      toast({ title: 'Template siap', body: `${fileName} berhasil diunduh.`, tone: 'success' });
    } catch (e) {
      const msg = e instanceof Error && e.message === 'SHARE_UNAVAILABLE'
        ? 'Perangkat ini tidak mendukung share file.'
        : 'Gagal mengunduh template CSV.';
      setError(msg);
      toast({ title: 'Gagal unduh template', body: msg, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  const handlePick = async () => {
    setBusy('upload');
    setError('');
    try {
      const res = await pickCsvFile();
      if (res.canceled) return;
      const rows = parseBulkCsv(kind, res.content, validationContext);
      onParsed(rows, res.name);
      toast({ title: 'CSV terbaca', body: `${rows.length} baris dari ${res.name} siap ditinjau.`, tone: 'success' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'File CSV gagal diproses.';
      setError(msg);
      toast({ title: 'CSV tidak valid', body: msg, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Surface className="gap-3 p-4">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Icon as={FileSpreadsheet} className="text-primary size-4" />
            <Text className="text-sm font-bold">{schema.title}</Text>
          </View>
          <Text className="text-muted-foreground text-xs leading-4">
            Kolom wajib: {schema.columns.filter((c) => c.required).map((c) => c.key).join(', ')}
            {schema.columns.some((c) => !c.required)
              ? ` · Opsional: ${schema.columns.filter((c) => !c.required).map((c) => c.key).join(', ')}`
              : ''}
          </Text>
        </View>
        {!!uploadedFileName && (
          <Pill tone="info" label={`${rowCount ?? 0} baris`} />
        )}
      </View>

      <View className="flex-row gap-2">
        <Button variant="outline" className="h-11 flex-1 rounded-2xl" disabled={busy !== null} onPress={handleDownload}>
          <Icon as={Download} className="size-4" />
          <Text>{busy === 'download' ? 'Menyiapkan...' : 'Download Template'}</Text>
        </Button>
        <Button className="h-11 flex-1 rounded-2xl" disabled={busy !== null} onPress={handlePick}>
          <Icon as={Upload} className="text-primary-foreground size-4" />
          <Text>{busy === 'upload' ? 'Membaca...' : 'Upload .CSV'}</Text>
        </Button>
      </View>

      {!!uploadedFileName && (
        <Text className="text-muted-foreground text-xs">File aktif: {uploadedFileName}</Text>
      )}
      {!!error && <Text className="text-destructive text-xs font-medium">{error}</Text>}
    </Surface>
  );
}
