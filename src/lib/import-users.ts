import type { ImportRow } from '@/data/actions';
import type { DemoState } from '@/data/demo-seed';
import type { User } from '@/data/types';
import { angkatanFromNim } from '@/lib/nim';

/*
 * Koordinator import: rows pasted from Excel / Google Sheets (tab separated), CSV, or an .xlsx
 * sheet (web). The first row may be a header; columns are matched by name in Indonesian or English.
 * Without a header the order is: NIM, Nama, Email, Peran, Kelas.
 */

export type Cell = string | number | boolean | Date | null | undefined;

export type RowStatus = 'BARU' | 'PERBARUI' | 'LEWATI' | 'GALAT';

export interface PreviewRow {
  line: number;
  row: ImportRow;
  status: RowStatus;
  /** Why a row is skipped or invalid, or what will change. */
  note?: string;
  classLabels: string[];
}

const HEADERS: Record<keyof Omit<ImportRow, 'classIds' | 'angkatan'> | 'kelas' | 'angkatan', RegExp> = {
  nim: /^(nim|nip|nomor induk|npm|id)$/i,
  name: /^(nama|nama lengkap|name|full ?name)$/i,
  email: /^(e-?mail|surel)$/i,
  role: /^(peran|role|jabatan|status)$/i,
  kelas: /^(kelas|class|kelas praktikum)$/i,
  angkatan: /^(angkatan|tahun masuk|year)$/i,
};

const clean = (c: Cell) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString() : String(c)).trim();

/** Splits pasted text into cells: tabs (Excel/Sheets), else semicolons or commas (CSV). */
export function parseText(text: string): Cell[][] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines[0].includes(';') ? ';' : ',';
  return lines.map((l) => splitLine(l, sep));
}

function splitLine(line: string, sep: string): string[] {
  if (sep === '\t') return line.split('\t');
  // Minimal CSV: quoted fields may contain the separator.
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === sep && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Role words people actually type. Empty falls back to the import's default role. */
function roleOf(raw: string, fallback: ImportRow['role']): ImportRow['role'] | null {
  const r = raw.toLowerCase();
  if (!r) return fallback;
  if (/^(asisten|asprak|assistant|asst)/.test(r)) return 'ASISTEN';
  if (/^(praktikan|mahasiswa|student|mhs)/.test(r)) return 'PRAKTIKAN';
  return null;
}

/** "PAB E", "pab-e", "Pemrograman Aplikasi Bergerak E" or a class id → class ids. Several separated by commas. */
export function classMatcher(state: Pick<DemoState, 'classes' | 'courses'>) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const keys = new Map<string, string>();
  for (const c of state.classes) {
    const course = state.courses.find((x) => x.id === c.courseId);
    const label = c.label.replace(/^kelas\s*/i, '');
    for (const k of [c.id, `${course?.code ?? ''}${label}`, `${course?.name ?? ''}${label}`, `${course?.code ?? ''}kelas${label}`]) keys.set(norm(k), c.id);
  }
  return (raw: string) => {
    const ids: string[] = [];
    const missing: string[] = [];
    for (const part of raw.split(/[,;/]+/).map((p) => p.trim()).filter(Boolean)) {
      const id = keys.get(norm(part));
      if (id) ids.push(id);
      else missing.push(part);
    }
    return { ids, missing };
  };
}

export function classLabel(state: Pick<DemoState, 'classes' | 'courses'>, id: string) {
  const c = state.classes.find((x) => x.id === id);
  const course = c && state.courses.find((x) => x.id === c.courseId);
  return c ? `${course?.code ?? course?.name ?? ''} ${c.label}`.trim() : id;
}

/**
 * Turns cells into checked rows. `defaults` fill empty columns; `extraClassId` is added to every row
 * (the "masukkan semua ke kelas" option). Duplicates inside the file and invalid values become GALAT.
 */
export function buildPreview(
  cells: Cell[][],
  state: Pick<DemoState, 'users' | 'classes' | 'courses'>,
  defaults: { role: ImportRow['role']; classId?: string; update: boolean },
): PreviewRow[] {
  if (!cells.length) return [];
  const first = cells[0].map(clean);
  const col: Partial<Record<keyof typeof HEADERS, number>> = {};
  first.forEach((h, i) => {
    for (const [k, re] of Object.entries(HEADERS) as [keyof typeof HEADERS, RegExp][]) if (col[k] === undefined && re.test(h)) col[k] = i;
  });
  const hasHeader = col.nim !== undefined || col.name !== undefined;
  const at = hasHeader ? col : { nim: 0, name: 1, email: 2, role: 3, kelas: 4 };
  const body = hasHeader ? cells.slice(1) : cells;
  const match = classMatcher(state);
  const seen = new Set<string>();

  return body
    .map((cellsOfRow, i): PreviewRow | null => {
      const get = (k: keyof typeof HEADERS) => (at[k] === undefined ? '' : clean(cellsOfRow[at[k]!]));
      const nim = get('nim').replace(/\s/g, '').replace(/\.0$/, '');
      const name = get('name').replace(/\s+/g, ' ');
      const email = get('email').toLowerCase();
      const role = roleOf(get('role'), defaults.role);
      const angkatanRaw = Number(get('angkatan'));
      const angkatan = Number.isFinite(angkatanRaw) && angkatanRaw > 2000 ? angkatanRaw : angkatanFromNim(nim);
      const { ids, missing } = match(get('kelas'));
      const classIds = Array.from(new Set([...ids, ...(defaults.classId ? [defaults.classId] : [])]));
      const row: ImportRow = { nim, name, ...(email ? { email } : {}), role: role ?? defaults.role, ...(angkatan ? { angkatan } : {}), classIds };
      const line = i + (hasHeader ? 2 : 1);
      const base = { line, row, classLabels: classIds.map((id) => classLabel(state, id)) };

      if (!nim && !name) return null; // blank line
      const problems: string[] = [];
      if (!/^\d{8,20}$/.test(nim)) problems.push('NIM harus 8–20 angka');
      if (name.length < 3) problems.push('nama kosong');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('email tidak valid');
      if (!role) problems.push(`peran "${get('role')}" tidak dikenal`);
      if (missing.length) problems.push(`kelas ${missing.join(', ')} tidak ditemukan`);
      if (seen.has(nim)) problems.push('NIM dobel di file ini');
      seen.add(nim);
      if (problems.length) return { ...base, status: 'GALAT' as const, note: problems.join(' · ') };

      const existing: User | undefined = state.users.find((u) => u.nim === nim);
      if (!existing) {
        const emailTaken = email && state.users.some((u) => u.email?.toLowerCase() === email);
        if (emailTaken) return { ...base, status: 'GALAT' as const, note: 'email sudah dipakai akun lain' };
        return { ...base, status: 'BARU' as const, note: email ? undefined : 'tanpa email: belum bisa login sampai email diisi' };
      }
      const joins = classIds.filter((id) => {
        const c = state.classes.find((x) => x.id === id);
        return c && !c.studentNims.includes(nim) && !c.assistantNims.includes(nim);
      }).length;
      if (!defaults.update) {
        return joins
          ? { ...base, status: 'PERBARUI' as const, note: `sudah ada (${existing.name}); hanya ditambah ke ${joins} kelas` }
          : { ...base, status: 'LEWATI' as const, note: `sudah ada: ${existing.name}` };
      }
      return { ...base, status: 'PERBARUI' as const, note: `sudah ada: ${existing.name}` };
    })
    .filter((r): r is PreviewRow => r !== null);
}

/** Header row of the downloadable template, with one example row. */
export const TEMPLATE: string[][] = [
  ['NIM', 'Nama', 'Email', 'Peran', 'Kelas'],
  ['24060124120001', 'Raka Aditya Pratama', 'raka@students.undip.ac.id', 'Praktikan', 'PAB E'],
  ['24060122130045', 'Nadia Kusuma Putri', 'nadia@students.undip.ac.id', 'Asisten', 'PAB E, PAB F'],
];
