import { Platform } from 'react-native';

import type { Lab, User } from '@/data/types';

/**
 * CSV Bulk Insert Schemas (`SRS-4.1`) — 3 separated templates:
 *
 * 1. `template_labs.csv` (`/lab/bulk-lab`)
 *    Columns: `code,name,building,floor,lat,lng,radiusM,maxAccuracyM,capacity,defaultLateAfterMin,defaultFineAmount,directions`
 *    Required: `code`, `name`, `building`, `floor`, `lat`, `lng`
 *
 * 2. `template_praktikan.csv` (`/lab/bulk-praktikan`)
 *    Columns: `nim,name,email,angkatan`
 *    Required: `nim`, `name`, `email`
 *
 * 3. `template_asprak.csv` (`/lab/bulk-asprak`)
 *    Columns: `nim,name,email,phone`
 *    Required: `nim`, `name`, `email`
 */

export type BulkCsvKind = 'labs' | 'praktikan' | 'asprak';
export type ReviewDecision = 'accept' | 'deny';

export interface CsvColumnDef {
  key: string;
  label: string;
  required?: boolean;
  placeholder?: string;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad' | 'email-address' | 'phone-pad';
  aliases?: string[];
}

export interface BulkReviewRow {
  id: string;
  rowNumber: number;
  values: Record<string, string>;
  decision: ReviewDecision;
  errors: Record<string, string>;
}

export interface BulkValidationContext {
  existingLabCodes?: Set<string>;
  existingMemberNims?: Set<string>;
}

export const CSV_SCHEMA: Record<
  BulkCsvKind,
  {
    fileName: string;
    title: string;
    columns: CsvColumnDef[];
    sampleRows: Record<string, string>[];
  }
> = {
  labs: {
    fileName: 'template_labs.csv',
    title: 'Template CSV Laboratorium',
    columns: [
      { key: 'code', label: 'Kode Ruang', required: true, placeholder: 'E', aliases: ['kode', 'kode_ruang'] },
      { key: 'name', label: 'Nama Lab', required: true, placeholder: 'Lab Informatika E', aliases: ['nama', 'nama_lab'] },
      { key: 'building', label: 'Gedung', required: true, placeholder: 'Gedung E FSM UNDIP', aliases: ['gedung'] },
      { key: 'floor', label: 'Lantai', required: true, placeholder: 'Lantai 3', aliases: ['lantai'] },
      { key: 'lat', label: 'Latitude', required: true, placeholder: '-7.048238', keyboardType: 'decimal-pad', aliases: ['latitude'] },
      { key: 'lng', label: 'Longitude', required: true, placeholder: '110.440766', keyboardType: 'decimal-pad', aliases: ['longitude', 'lon'] },
      { key: 'radiusM', label: 'Radius (m)', placeholder: '45', keyboardType: 'number-pad', aliases: ['radius', 'radius_m'] },
      { key: 'maxAccuracyM', label: 'Akurasi Maks (m)', placeholder: '40', keyboardType: 'number-pad', aliases: ['akurasi', 'max_accuracy_m'] },
      { key: 'capacity', label: 'Kapasitas', placeholder: '40', keyboardType: 'number-pad', aliases: ['kapasitas'] },
      { key: 'defaultLateAfterMin', label: 'Grace Period (mnt)', placeholder: '15', keyboardType: 'number-pad', aliases: ['grace_period', 'late_after_min'] },
      { key: 'defaultFineAmount', label: 'Denda Default (Rp)', placeholder: '10000', keyboardType: 'number-pad', aliases: ['denda', 'fine_amount'] },
      { key: 'directions', label: 'Petunjuk Arah', placeholder: 'Dari tangga utara belok kiri', aliases: ['arah', 'petunjuk'] },
    ],
    sampleRows: [
      {
        code: 'E',
        name: 'Lab Informatika E',
        building: 'Gedung E FSM UNDIP',
        floor: 'Lantai 3',
        lat: '-7.048238',
        lng: '110.440766',
        radiusM: '45',
        maxAccuracyM: '40',
        capacity: '40',
        defaultLateAfterMin: '15',
        defaultFineAmount: '10000',
        directions: 'Dari tangga utara belok kiri pintu pertama',
      },
      {
        code: 'F',
        name: 'Lab Informatika F',
        building: 'Gedung E FSM UNDIP',
        floor: 'Lantai 3',
        lat: '-7.048310',
        lng: '110.440820',
        radiusM: '50',
        maxAccuracyM: '40',
        capacity: '36',
        defaultLateAfterMin: '15',
        defaultFineAmount: '10000',
        directions: 'Sebelah Lab Informatika E',
      },
    ],
  },
  praktikan: {
    fileName: 'template_praktikan.csv',
    title: 'Template CSV Praktikan',
    columns: [
      { key: 'nim', label: 'NIM', required: true, placeholder: '24060124120099', keyboardType: 'number-pad' },
      { key: 'name', label: 'Nama Lengkap', required: true, placeholder: 'Budi Santoso', aliases: ['nama', 'nama_lengkap'] },
      { key: 'email', label: 'Email', required: true, placeholder: 'budi@students.labsync.id', keyboardType: 'email-address' },
      { key: 'angkatan', label: 'Angkatan', placeholder: '2024', keyboardType: 'number-pad' },
    ],
    sampleRows: [
      { nim: '24060124120091', name: 'Aulia Putri Pratama', email: 'aulia91@students.labsync.id', angkatan: '2024' },
      { nim: '24060124120092', name: 'Bagas Prakoso', email: 'bagas92@students.labsync.id', angkatan: '2024' },
    ],
  },
  asprak: {
    fileName: 'template_asprak.csv',
    title: 'Template CSV Asprak',
    columns: [
      { key: 'nim', label: 'NIM', required: true, placeholder: '24060122130088', keyboardType: 'number-pad' },
      { key: 'name', label: 'Nama Lengkap', required: true, placeholder: 'Nadia Kusuma', aliases: ['nama', 'nama_lengkap'] },
      { key: 'email', label: 'Email', required: true, placeholder: 'nadia88@labsync.id', keyboardType: 'email-address' },
      { key: 'phone', label: 'No. HP', placeholder: '081234567890', keyboardType: 'phone-pad', aliases: ['hp', 'telepon', 'no_hp'] },
    ],
    sampleRows: [
      { nim: '24060122130081', name: 'Dewi Lestari', email: 'dewi81@labsync.id', phone: '081234567801' },
      { nim: '24060122130082', name: 'Rizky Maulana', email: 'rizky82@labsync.id', phone: '081234567802' },
    ],
  },
};

function escapeCsvCell(value: string) {
  const safe = value ?? '';
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function generateCsvTemplate(kind: BulkCsvKind): string {
  const schema = CSV_SCHEMA[kind];
  const header = schema.columns.map((c) => c.key).join(',');
  const lines = schema.sampleRows.map((row) => schema.columns.map((c) => escapeCsvCell(row[c.key] ?? '')).join(','));
  return [header, ...lines].join('\r\n');
}

export async function downloadCsvTemplate(kind: BulkCsvKind): Promise<string> {
  const { fileName } = CSV_SCHEMA[kind];
  const csv = generateCsvTemplate(kind);

  if (Platform.OS === 'web') {
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return fileName;
  }

  const { File, Paths } = await import('expo-file-system');
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(csv);
  const Sharing = await import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('SHARE_UNAVAILABLE');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: fileName,
    UTI: 'public.comma-separated-values-text',
  });
  return fileName;
}

export type PickCsvResult =
  | { canceled: true }
  | { canceled: false; name: string; content: string };

export async function pickCsvFile(): Promise<PickCsvResult> {
  if (Platform.OS === 'web') {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.csv,text/csv,text/plain';
      let settled = false;

      const cleanup = () => {
        window.removeEventListener('focus', onFocus);
        input.remove();
      };

      const onFocus = () => {
        setTimeout(() => {
          if (!settled && (!input.files || input.files.length === 0)) {
            settled = true;
            cleanup();
            resolve({ canceled: true });
          }
        }, 350);
      };

      input.onchange = async () => {
        if (settled) return;
        settled = true;
        const file = input.files?.[0];
        cleanup();
        if (!file) {
          resolve({ canceled: true });
          return;
        }
        try {
          resolve({ canceled: false, name: file.name, content: await file.text() });
        } catch (err) {
          reject(err);
        }
      };

      window.addEventListener('focus', onFocus, { once: true });
      input.click();
    });
  }

  const { File } = await import('expo-file-system');
  const picked = await File.pickFileAsync({
    mimeTypes: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', '*/*'],
    multipleFiles: false,
  });
  if (picked.canceled) return { canceled: true };
  return {
    canceled: false,
    name: picked.result.name || 'upload.csv',
    content: await picked.result.text(),
  };
}

function splitCsvLines(raw: string, delimiter: ',' | ';'): string[][] {
  const text = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function detectDelimiter(raw: string): ',' | ';' {
  const firstLine = raw.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  return semis > commas ? ';' : ',';
}

function resolveColumnKey(kind: BulkCsvKind, rawHeader: string): string | null {
  const normalized = rawHeader.trim().toLowerCase().replace(/\s+/g, '_');
  for (const col of CSV_SCHEMA[kind].columns) {
    if (col.key.toLowerCase() === normalized) return col.key;
    if (col.aliases?.some((a) => a.toLowerCase() === normalized)) return col.key;
  }
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NIM_RE = /^\d{8,20}$/;

function parseFiniteNum(v: string | undefined) {
  if (!v || !v.trim()) return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function validateSingleRow(
  kind: BulkCsvKind,
  values: Record<string, string>,
  duplicateKeys: Set<string>,
  ctx: BulkValidationContext,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (kind === 'labs') {
    const code = (values.code ?? '').trim().toUpperCase();
    const name = (values.name ?? '').trim();
    const building = (values.building ?? '').trim();
    const floor = (values.floor ?? '').trim();
    const lat = parseFiniteNum(values.lat);
    const lng = parseFiniteNum(values.lng);

    if (!code) errors.code = 'Kode ruang wajib diisi.';
    else if (duplicateKeys.has(code)) errors.code = 'Kode ruang duplikat di CSV.';
    else if (ctx.existingLabCodes?.has(code)) errors.code = 'Kode ruang sudah terdaftar.';

    if (name.length < 3) errors.name = 'Nama lab minimal 3 karakter.';
    if (!building) errors.building = 'Nama gedung wajib diisi.';
    if (!floor) errors.floor = 'Lantai wajib diisi.';
    if (lat === null || lat < -90 || lat > 90) errors.lat = 'Latitude tidak valid (-90..90).';
    if (lng === null || lng < -180 || lng > 180) errors.lng = 'Longitude tidak valid (-180..180).';

    for (const [key, min, label] of [
      ['radiusM', 10, 'Radius minimal 10 m'],
      ['maxAccuracyM', 10, 'Akurasi minimal 10 m'],
      ['capacity', 1, 'Kapasitas minimal 1'],
      ['defaultLateAfterMin', 0, 'Grace period tidak boleh negatif'],
      ['defaultFineAmount', 0, 'Nominal denda tidak boleh negatif'],
    ] as const) {
      const raw = (values[key] ?? '').trim();
      if (!raw) continue;
      const n = parseFiniteNum(raw);
      if (n === null || n < min) errors[key] = label;
    }
    return errors;
  }

  const nim = (values.nim ?? '').trim();
  const name = (values.name ?? '').trim();
  const email = (values.email ?? '').trim();

  if (!nim) errors.nim = 'NIM wajib diisi.';
  else if (!NIM_RE.test(nim)) errors.nim = 'NIM harus 8–20 digit angka.';
  else if (duplicateKeys.has(nim)) errors.nim = 'NIM duplikat di CSV.';
  else if (ctx.existingMemberNims?.has(nim)) errors.nim = 'NIM sudah terdaftar di kelas ini.';

  if (name.length < 3) errors.name = 'Nama minimal 3 karakter.';
  if (!email) errors.email = 'Email wajib diisi.';
  else if (!EMAIL_RE.test(email)) errors.email = 'Format email tidak valid.';

  if (kind === 'praktikan') {
    const angkatan = (values.angkatan ?? '').trim();
    if (angkatan && !/^\d{4}$/.test(angkatan)) errors.angkatan = 'Angkatan harus 4 digit tahun.';
  }

  return errors;
}

/** Re-validates all review rows so inline edits and duplicate detection stay consistent. */
export function revalidateBulkRows(
  kind: BulkCsvKind,
  rows: BulkReviewRow[],
  ctx: BulkValidationContext = {},
): BulkReviewRow[] {
  const keyField = kind === 'labs' ? 'code' : 'nim';
  const counts = new Map<string, number>();

  for (const r of rows) {
    if (r.decision === 'deny') continue;
    const rawKey = (r.values[keyField] ?? '').trim().toUpperCase();
    if (rawKey) counts.set(rawKey, (counts.get(rawKey) ?? 0) + 1);
  }

  const duplicates = new Set<string>();
  for (const [k, count] of counts) {
    if (count > 1) duplicates.add(k);
  }

  return rows.map((r) => ({
    ...r,
    errors: validateSingleRow(kind, r.values, duplicates, ctx),
  }));
}

/** Parses raw CSV text into validated review rows ready for interactive ScrollView preview. */
export function parseBulkCsv(
  kind: BulkCsvKind,
  csvText: string,
  ctx: BulkValidationContext = {},
): BulkReviewRow[] {
  const delimiter = detectDelimiter(csvText);
  const table = splitCsvLines(csvText, delimiter);
  if (table.length < 2) {
    throw new Error('File CSV harus memiliki baris header dan minimal 1 baris data.');
  }

  const headers = table[0];
  const mappedKeys = headers.map((h) => resolveColumnKey(kind, h));
  if (!mappedKeys.some(Boolean)) {
    throw new Error(`Header CSV tidak sesuai ${CSV_SCHEMA[kind].fileName}. Unduh template resmi untuk melihat kolom.`);
  }

  const schemaCols = CSV_SCHEMA[kind].columns;
  const rows: BulkReviewRow[] = table.slice(1).map((cells, idx) => {
    const values: Record<string, string> = {};
    for (const col of schemaCols) values[col.key] = '';
    mappedKeys.forEach((key, colIdx) => {
      if (key) values[key] = (cells[colIdx] ?? '').trim();
    });
    return {
      id: `${kind}-row-${idx + 1}-${Date.now().toString(36)}`,
      rowNumber: idx + 1,
      values,
      decision: 'accept',
      errors: {},
    };
  });

  return revalidateBulkRows(kind, rows, ctx);
}

export function rowToLab(values: Record<string, string>, courseId: string): Lab {
  const code = values.code.trim().toUpperCase();
  const numOr = (key: string, fallback: number) => {
    const parsed = parseFiniteNum(values[key]);
    return parsed === null ? fallback : Math.round(parsed);
  };
  return {
    id: `lab-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
    code,
    name: values.name.trim(),
    building: values.building.trim(),
    floor: values.floor.trim(),
    lat: parseFiniteNum(values.lat) ?? 0,
    lng: parseFiniteNum(values.lng) ?? 0,
    radiusM: Math.max(10, numOr('radiusM', 45)),
    maxAccuracyM: Math.max(10, numOr('maxAccuracyM', 40)),
    capacity: Math.max(1, numOr('capacity', 40)),
    defaultLateAfterMin: Math.max(0, numOr('defaultLateAfterMin', 15)),
    defaultFineAmount: Math.max(0, numOr('defaultFineAmount', 10_000)),
    courseId,
    facilities: [],
    photos: [],
    directions: values.directions?.trim() || undefined,
  };
}

export function rowToStudent(values: Record<string, string>): Pick<User, 'nim' | 'name' | 'email' | 'angkatan'> {
  const angkatanNum = parseFiniteNum(values.angkatan);
  return {
    nim: values.nim.trim(),
    name: values.name.trim(),
    email: values.email.trim().toLowerCase(),
    ...(angkatanNum ? { angkatan: Math.round(angkatanNum) } : {}),
  };
}

export function rowToAssistant(values: Record<string, string>): Pick<User, 'nim' | 'name' | 'email' | 'phone'> {
  const phone = values.phone?.trim();
  return {
    nim: values.nim.trim(),
    name: values.name.trim(),
    email: values.email.trim().toLowerCase(),
    ...(phone ? { phone } : {}),
  };
}
