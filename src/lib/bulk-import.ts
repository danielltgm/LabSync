import { Platform } from 'react-native';

import type { NewClassRow } from '@/data/actions';
import type { DemoState } from '@/data/demo-seed';
import type { ClassGroup, Course, Lab, User } from '@/data/types';
import { DAY, MINUTE, startOfDay } from '@/lib/format';
import { parseText, type Cell } from '@/lib/import-users';
import { angkatanFromNim } from '@/lib/nim';

/*
 * Aslab bulk inserts (Sprint 4), three separate kinds:
 *   kelas      several classes ("laboratorium") of one course at once
 *   praktikan  people into one class
 *   asprak     assistants into one class
 * Each file row becomes an editable draft the aslab accepts or denies, fixes and fills in before
 * anything is saved. The server checks everything again when it runs the action.
 */

export type ImportKind = 'kelas' | 'praktikan' | 'asprak';

export interface FieldDef {
  key: string;
  label: string;
  placeholder: string;
  header: RegExp;
  keyboard?: 'number-pad' | 'email-address';
  /** Narrow input on wide rows. */
  short?: boolean;
}

const PEOPLE: FieldDef[] = [
  { key: 'nim', label: 'NIM', placeholder: '24060124120001', header: /^(nim|nip|npm|nomor induk)$/i, keyboard: 'number-pad' },
  { key: 'nama', label: 'Nama', placeholder: 'Nama lengkap', header: /^(nama|nama lengkap|name)$/i },
  { key: 'email', label: 'Email', placeholder: 'nama@students.undip.ac.id', header: /^(e-?mail|surel)$/i, keyboard: 'email-address' },
];

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  kelas: [
    { key: 'kelas', label: 'Kelas', placeholder: 'Kelas A', header: /^(kelas|nama kelas|label|laboratorium|lab praktikum)$/i },
    { key: 'hari', label: 'Hari', placeholder: 'Senin', header: /^(hari|day)$/i, short: true },
    { key: 'jam', label: 'Jam mulai', placeholder: '07:00', header: /^(jam|jam mulai|mulai|start)$/i, short: true },
    { key: 'durasi', label: 'Durasi (mnt)', placeholder: '120', header: /^(durasi|lama|menit|durasi \(mnt\))$/i, keyboard: 'number-pad', short: true },
    { key: 'ruang', label: 'Ruang lab', placeholder: 'B', header: /^(ruang|ruang lab|ruangan|lab|lokasi)$/i, short: true },
    { key: 'pertemuan', label: 'Pertemuan', placeholder: '14', header: /^(pertemuan|jumlah pertemuan|minggu)$/i, keyboard: 'number-pad', short: true },
    { key: 'tanggal', label: 'Tanggal mulai', placeholder: '2026-12-01', header: /^(tanggal|tanggal mulai|mulai tanggal|tgl)$/i },
  ],
  praktikan: PEOPLE,
  asprak: PEOPLE,
};

export const TEMPLATES: Record<ImportKind, string[][]> = {
  kelas: [
    ['Kelas', 'Hari', 'Jam mulai', 'Durasi (mnt)', 'Ruang lab', 'Pertemuan', 'Tanggal mulai'],
    ['Kelas A', 'Senin', '07:00', '120', 'B', '14', ''],
    ['Kelas B', 'Selasa', '09:40', '120', 'C', '14', '2026-12-02'],
  ],
  praktikan: [
    ['NIM', 'Nama', 'Email'],
    ['24060124120001', 'Raka Aditya Pratama', 'raka@students.undip.ac.id'],
    ['24060124120002', 'Salsa Nur Aini', ''],
  ],
  asprak: [
    ['NIM', 'Nama', 'Email'],
    ['24060122130045', 'Nadia Kusuma Putri', 'nadia@students.undip.ac.id'],
  ],
};

export const KIND_TEXT: Record<ImportKind, { title: string; subtitle: string; sheet: string; file: string }> = {
  kelas: { title: 'Impor kelas', subtitle: 'Buat beberapa kelas praktikum satu mata kuliah', sheet: 'Kelas', file: 'Template impor kelas LabSync.xlsx' },
  praktikan: { title: 'Impor praktikan', subtitle: 'Masukkan praktikan ke satu kelas', sheet: 'Praktikan', file: 'Template impor praktikan LabSync.xlsx' },
  asprak: { title: 'Impor asprak', subtitle: 'Tugaskan asprak ke satu kelas', sheet: 'Asprak', file: 'Template impor asprak LabSync.xlsx' },
};

export interface Draft {
  key: string;
  /** Line in the file (1 = first data row when there is no header). */
  line: number;
  values: Record<string, string>;
  accepted: boolean;
  /** praktikan: leave the other class of this course (default on when there is one). */
  move: boolean;
}

export type DraftStatus = 'SIAP' | 'LENGKAPI' | 'SUDAH' | 'GALAT';

export interface DraftCheck {
  status: DraftStatus;
  notes: string[];
  /** Neutral information (existing account, will move from…). */
  info: string[];
  /** praktikan already in another class of the same course. */
  otherClass?: ClassGroup;
  existing?: User;
}

const clean = (c: Cell) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim();

/** Cells (pasted text or the first sheet) → drafts. Header row optional; columns matched by name. */
export function toDrafts(kind: ImportKind, cells: Cell[][]): Draft[] {
  if (!cells.length) return [];
  const fields = FIELDS[kind];
  const first = cells[0].map(clean);
  const at: Record<string, number> = {};
  first.forEach((h, i) => {
    for (const f of fields) if (at[f.key] === undefined && f.header.test(h)) at[f.key] = i;
  });
  const hasHeader = Object.keys(at).length > 0;
  if (!hasHeader) fields.forEach((f, i) => (at[f.key] = i));
  const body = hasHeader ? cells.slice(1) : cells;
  return body
    .map((row, i) => {
      const values: Record<string, string> = {};
      for (const f of fields) values[f.key] = at[f.key] === undefined ? '' : clean(row[at[f.key]]);
      if (values.nim) values.nim = values.nim.replace(/\s/g, '').replace(/\.0$/, '');
      return { key: `r${i}-${Date.now().toString(36)}`, line: i + (hasHeader ? 2 : 1), values, accepted: true, move: true };
    })
    .filter((d) => Object.values(d.values).some(Boolean));
}

/* ------------------------------------------------------------- kelas */

const DAYS: Record<string, number> = { minggu: 0, ahad: 0, sunday: 0, senin: 1, monday: 1, selasa: 2, tuesday: 2, rabu: 3, wednesday: 3, kamis: 4, thursday: 4, jumat: 5, "jum'at": 5, friday: 5, sabtu: 6, saturday: 6 };

export function parseWeekday(raw: string): number | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v in DAYS) return DAYS[v];
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n % 7 : null;
}

export function parseTime(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}

/** "2026-12-01", "01/12/2026", "1-12-2026" → start of that day (local). */
export function parseDate(raw: string): number | null {
  const v = raw.trim();
  let y: number, m: number, d: number;
  let r = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  const t = new Date(y, m - 1, d).getTime();
  return Number.isFinite(t) && new Date(t).getDate() === d ? t : null;
}

export function matchLab(labs: Lab[], raw: string) {
  const norm = (s: string) => s.toLowerCase().replace(/^lab(oratorium)?\s*/, '').replace(/^informatika\s*/, '').replace(/[^a-z0-9]/g, '');
  const v = norm(raw);
  if (!v) return undefined;
  return labs.find((l) => norm(l.code) === v || norm(l.name) === v || l.id === raw.trim());
}

/** First day with this weekday whose start time (minutes after midnight) hasn't passed yet. */
function nextWeekday(weekday: number, now: number, startMin = 0) {
  let day = startOfDay(now);
  while (new Date(day).getDay() !== weekday || day + startMin * MINUTE < now) day += DAY;
  return day;
}

export function checkClassDraft(d: Draft, all: Draft[], ctx: { course?: Course; classes: ClassGroup[]; labs: Lab[]; now: number }): DraftCheck & { row?: NewClassRow } {
  const v = d.values;
  const notes: string[] = [];
  const missing: string[] = [];
  const info: string[] = [];
  const label = v.kelas.trim();
  if (!label) missing.push('nama kelas');
  else {
    const norm = (s: string) => s.toLowerCase().replace(/^kelas\s*/, '').trim();
    if (ctx.classes.some((c) => c.courseId === ctx.course?.id && norm(c.label) === norm(label))) return { status: 'SUDAH', notes: [`${label} sudah ada di mata kuliah ini`], info };
    if (all.some((o) => o.key !== d.key && o.accepted && norm(o.values.kelas) === norm(label) && o.line < d.line)) notes.push('nama kelas dobel di file');
  }
  const date = v.tanggal ? parseDate(v.tanggal) : null;
  if (v.tanggal && date === null) notes.push(`tanggal "${v.tanggal}" tidak dikenali (pakai 2026-12-01)`);
  const weekday = date !== null ? new Date(date).getDay() : parseWeekday(v.hari);
  if (weekday === null) {
    if (v.hari) notes.push(`hari "${v.hari}" tidak dikenali`);
    else missing.push('hari');
  }
  if (date !== null && v.hari && parseWeekday(v.hari) !== null && parseWeekday(v.hari) !== weekday) info.push('hari mengikuti tanggal mulai');
  const time = parseTime(v.jam);
  if (!time) {
    if (v.jam) notes.push(`jam "${v.jam}" tidak dikenali (pakai 07:00)`);
    else missing.push('jam mulai');
  }
  const lab = matchLab(ctx.labs, v.ruang);
  if (!lab) {
    if (v.ruang) notes.push(`ruang "${v.ruang}" tidak ada di daftar lab`);
    else missing.push('ruang lab');
  }
  const duration = v.durasi ? Number(v.durasi) : 120;
  if (!Number.isFinite(duration) || duration < 30 || duration > 300) notes.push('durasi 30–300 menit');
  else if (!v.durasi) info.push('durasi 120 mnt');
  const meetings = v.pertemuan ? Number(v.pertemuan) : 14;
  if (!Number.isInteger(meetings) || meetings < 1 || meetings > 16) notes.push('pertemuan 1–16');
  else if (!v.pertemuan) info.push('14 pertemuan');
  if (notes.length) return { status: 'GALAT', notes: [...notes, ...missing.map((m) => `${m} kosong`)], info };
  if (missing.length) return { status: 'LENGKAPI', notes: missing.map((m) => `${m} kosong`), info };
  const [h, m] = time!.split(':').map(Number);
  if (date !== null && date + (h * 60 + m) * MINUTE < ctx.now) return { status: 'GALAT', notes: ['tanggal mulai sudah lewat'], info };
  const firstDay = date ?? nextWeekday(weekday!, ctx.now, h * 60 + m);
  if (date === null) info.push(`mulai ${new Date(firstDay).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`);
  return { status: 'SIAP', notes: [], info, row: { label, labId: lab!.id, firstDay, startTime: time!, durationMin: duration, meetings } };
}

/* ------------------------------------------------------------ people */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkPersonDraft(
  kind: 'praktikan' | 'asprak',
  d: Draft,
  all: Draft[],
  ctx: { state: Pick<DemoState, 'users' | 'classes' | 'courses'>; target?: ClassGroup },
): DraftCheck {
  const v = d.values;
  const info: string[] = [];
  const nim = v.nim.trim();
  if (!nim) return { status: 'LENGKAPI', notes: ['NIM kosong'], info };
  if (!/^\d{8,20}$/.test(nim)) return { status: 'GALAT', notes: ['NIM harus 8–20 angka'], info };
  if (all.some((o) => o.key !== d.key && o.values.nim.trim() === nim && o.line < d.line)) return { status: 'GALAT', notes: ['NIM dobel di file'], info };
  const existing = ctx.state.users.find((u) => u.nim === nim);
  const target = ctx.target;
  if (existing) {
    info.push(`akun ada: ${existing.name}`);
    if (target?.studentNims.includes(nim)) return kind === 'praktikan' ? { status: 'SUDAH', notes: ['sudah di kelas ini'], info, existing } : { status: 'GALAT', notes: ['praktikan di kelas ini, tidak bisa jadi asprak-nya'], info, existing };
    if (target?.assistantNims.includes(nim)) return kind === 'asprak' ? { status: 'SUDAH', notes: ['sudah asprak kelas ini'], info, existing } : { status: 'GALAT', notes: ['asprak kelas ini, tidak bisa jadi praktikan-nya'], info, existing };
    if (kind === 'asprak' && existing.role === 'PRAKTIKAN') info.push('perannya naik jadi asprak');
    if (kind === 'praktikan' && target) {
      const other = ctx.state.classes.find((c) => c.id !== target.id && c.courseId === target.courseId && c.studentNims.includes(nim));
      if (other) return { status: 'SIAP', notes: [], info: [...info, `terdaftar di ${other.label}`], otherClass: other, existing };
    }
    return { status: 'SIAP', notes: [], info, existing };
  }
  const name = v.nama.trim();
  const email = v.email.trim().toLowerCase();
  const notes: string[] = [];
  if (email && !EMAIL.test(email)) notes.push('email tidak valid');
  if (email && ctx.state.users.some((u) => u.email?.toLowerCase() === email)) notes.push('email dipakai akun lain');
  if (notes.length) return { status: 'GALAT', notes, info };
  if (name.length < 3) return { status: 'LENGKAPI', notes: ['nama kosong (akun baru)'], info };
  info.push(email ? 'akun baru' : 'akun baru tanpa email: belum bisa login sampai email diisi');
  const year = angkatanFromNim(nim);
  if (year) info.push(`angkatan ${year}`);
  return { status: 'SIAP', notes: [], info };
}

/* ------------------------------------------------------------ files */

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Picks an .xlsx or .csv (phone or web) and returns its first sheet as cells. */
export async function pickSpreadsheet(): Promise<{ cells: Cell[][]; name: string } | null> {
  const DocumentPicker = await import('expo-document-picker');
  const res = await DocumentPicker.getDocumentAsync({
    type: [XLSX_MIME, 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'application/octet-stream'],
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const csv = /\.csv$/i.test(asset.name) || /csv/.test(asset.mimeType ?? '');
  if (Platform.OS === 'web' && asset.file) {
    if (csv) return { cells: parseText(await asset.file.text()), name: asset.name };
    const { readSheet } = await import('read-excel-file/browser');
    return { cells: (await readSheet(asset.file)) as Cell[][], name: asset.name };
  }
  const { File } = await import('expo-file-system');
  const file = new File(asset.uri);
  if (csv) return { cells: parseText(await file.text()), name: asset.name };
  const { readSheet } = await import('read-excel-file/universal');
  return { cells: (await readSheet(await file.bytes())) as Cell[][], name: asset.name };
}
