/*
 * LabSync seed from the lab's real participant lists (Gasal 2026/2027).
 *
 *   npx tsx scripts/seed-real.ts plan             read the Excel files, build everything, print a
 *                                                  summary and the exact write count (writes nothing;
 *                                                  saves .secrets/seed-plan.json)
 *   npx tsx scripts/seed-real.ts backup           export every collection to .secrets/backup-*.json
 *   npx tsx scripts/seed-real.ts wipe --confirm   delete Firestore data (rooms and their photos are
 *                                                  kept) and every Auth user
 *   npx tsx scripts/seed-real.ts seed             write the saved plan; resumable: if the daily
 *                                                  quota runs out, run it again tomorrow and it
 *                                                  continues where it stopped
 *   npx tsx scripts/seed-real.ts logins           create the test logins of the plan
 *
 * Input: .secrets/seed-data/*.xlsx (git-ignored; real names and NIMs, used with the lab's consent).
 * WhatsApp group links in the files are not imported.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import * as XLSX from 'read-excel-file/node';

import { appendLog, type AuditDraft } from '../src/data/audit';
import { GEDUNG_E } from '../src/data/demo-seed';
import { computeClassStats } from '../src/data/selectors';
import type {
  AppNotification,
  Assignment,
  Attendance,
  AttendanceStatus,
  AuditEntry,
  CheckInMethod,
  CheckInMode,
  ClassGroup,
  Course,
  Lab,
  LeaveRequest,
  Role,
  Session,
  StudentNote,
  User,
} from '../src/data/types';
import { angkatanFromNim } from '../src/lib/nim';

const ROOT = join(__dirname, '..');
const DATA = join(ROOT, '.secrets', 'seed-data');
const PLAN = join(ROOT, '.secrets', 'seed-plan.json');
const PROGRESS = join(ROOT, '.secrets', 'seed-progress.json');
const KEY = join(ROOT, '.secrets', 'firebase-admin.json');
const PROJECT = 'labsync-sprint2-dev';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Collections the wipe keeps: the koordinator's room settings and photos. */
const KEEP = new Set(['labs', 'labPhotos']);
/** Extra test logins by NIM (must be in the participant lists). */
const EXTRA_LOGINS = ['24060124110142', '24060124130069'];

const readXlsx = ((XLSX as unknown as { default?: unknown }).default ?? XLSX) as (path: string) => Promise<{ sheet: string; data: unknown[][] }[]>;

/* ------------------------------------------------------------- reference */

const SEMESTER = 'Gasal 2026/2027';

interface CourseDef {
  id: string;
  code: string;
  name: string;
  file: string;
  /** First praktikum week (Monday). Staggered like the lab's announcement; kept short so the
   * history fits the free daily write quota. */
  start: string;
  topics: string[];
}

const COURSES: CourseDef[] = [
  {
    id: 'daspro',
    code: 'PAIK6102',
    name: 'Dasar Pemrograman',
    file: 'DASAR PEMROGRAMAN',
    start: '2026-11-02',
    topics: ['Pengenalan Python & lingkungan kerja', 'Variabel, tipe data, dan operator', 'Percabangan', 'Perulangan', 'Fungsi', 'List dan tuple', 'Dictionary dan set', 'String processing', 'File I/O', 'Rekursi', 'Studi kasus terpadu', 'Responsi'],
  },
  {
    id: 'strukdat',
    code: 'PAIK6202',
    name: 'Struktur Data',
    file: 'STRUKTUR DATA',
    start: '2026-11-02',
    topics: ['Review C++ & pointer', 'Array dinamis', 'Linked list', 'Stack', 'Queue', 'Rekursi & backtracking', 'Binary tree', 'Binary search tree', 'Heap & priority queue', 'Hash table', 'Graph & traversal', 'Responsi'],
  },
  {
    id: 'sisop',
    code: 'PAIK6301',
    name: 'Sistem Operasi',
    file: 'SISTEM OPERASI',
    start: '2026-11-09',
    topics: ['Shell Linux dasar', 'Manajemen file & permission', 'Proses & sinyal', 'Shell scripting', 'Thread', 'Sinkronisasi & semaphore', 'Penjadwalan CPU', 'Manajemen memori', 'Virtual memory', 'File system', 'Docker dasar', 'Responsi'],
  },
  {
    id: 'ppk',
    code: 'PAIK6504',
    name: 'Pengembangan Platform Khusus',
    file: 'PENGEMBANGAN PLATFORM KHUSUS',
    start: '2026-11-09',
    topics: ['Arsitektur platform & studi kasus', 'Setup proyek & Git flow', 'REST API dasar', 'Autentikasi & otorisasi', 'Basis data platform', 'Integrasi layanan pihak ketiga', 'Testing otomatis', 'CI/CD', 'Observability & logging', 'Keamanan aplikasi', 'Deploy ke cloud', 'Presentasi proyek'],
  },
  {
    id: 'basdat',
    code: 'PAIK6203',
    name: 'Basis Data',
    file: 'BASIS DATA',
    start: '2026-11-16',
    topics: ['ERD & pemodelan', 'DDL & constraint', 'DML dasar', 'SELECT & filter', 'JOIN', 'Agregasi & GROUP BY', 'Subquery', 'View & index', 'Normalisasi', 'Stored procedure & trigger', 'Transaksi', 'Responsi'],
  },
  {
    id: 'dasis',
    code: 'PAIK6104',
    name: 'Dasar Sistem',
    file: 'DASAR SISTEM',
    start: '2026-11-16',
    topics: ['Sistem bilangan', 'Gerbang logika', 'Aljabar Boolean', 'Rangkaian kombinasional', 'Multiplexer & decoder', 'Flip-flop', 'Register & counter', 'Arsitektur CPU sederhana', 'Assembly dasar', 'Memori', 'I/O & interupsi', 'Responsi'],
  },
  {
    id: 'pm',
    code: 'PAIK6502',
    name: 'Pembelajaran Mesin',
    file: 'PEMBELAJARAN MESIN',
    start: '2026-11-16',
    topics: ['NumPy & Pandas', 'Eksplorasi data', 'Regresi linear', 'Regresi logistik', 'k-NN & evaluasi', 'Decision tree', 'Ensemble', 'SVM', 'Clustering', 'Reduksi dimensi', 'Neural network dasar', 'Presentasi proyek'],
  },
];

const WEEKDAY: Record<string, number> = { minggu: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6 };

/** Gedung AP lantai 5 (Lab 502, depan studio FSM). Approximate; move it in the room editor. */
const AP = { lat: -7.04935, lng: 110.44112 };

/* -------------------------------------------------------------------- util */

/** Deterministic random numbers, so a plan can be rebuilt identically. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261125);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '');
const titleCase = (s: string) =>
  s
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
const cellText = (v: unknown) => String(v ?? '').replace(/^\s*:\s*/, '').trim();

/** Local (WIB) wall-clock time of a date string + "HH.MM", as epoch ms. */
function wib(date: string, hhmm: string) {
  const [h, m] = hhmm.split(/[.:]/).map(Number);
  return Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+07:00`);
}
function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------- parse */

interface SheetClass {
  course: CourseDef;
  sheet: string;
  weekday: number;
  startTime: string;
  endTime: string;
  lab: string;
  assistants: string[];
  students: { nim: string; name: string }[];
  note?: string;
}

async function readClasses() {
  const files = readdirSync(DATA).filter((f) => f.startsWith('Daftar Peserta'));
  const out: SheetClass[] = [];
  const problems: string[] = [];
  for (const f of files) {
    const course = COURSES.find((c) => f.toUpperCase().includes(c.file));
    if (!course) {
      problems.push(`file tidak dikenali: ${f}`);
      continue;
    }
    for (const { sheet, data } of await readXlsx(join(DATA, f))) {
      const at = (label: string) => data.findIndex((r) => String(r[1] ?? '').trim().toUpperCase() === label);
      const jadwal = cellText(data[at('JADWAL')]?.[3]);
      const m = jadwal.match(/^([A-Za-z']+),\s*(\d{1,2}[.:]\d{2})\s*-\s*(\d{1,2}[.:]\d{2})/);
      if (!m) {
        problems.push(`${course.name} ${sheet}: jadwal tidak terbaca "${jadwal}"`);
        continue;
      }
      const mk = cellText(data[at('MATA KULIAH')]?.[3]);
      const labCell = cellText(data[at('LAB TEMPAT / KELAS')]?.[3]);
      const lab = labCell.match(/Lab\s*([A-Z]+)/i)?.[1]?.toUpperCase() ?? '';
      const head = at('NO');
      const ai = at('ASISTEN PRAKTIKUM');
      const assistants: string[] = [];
      for (let i = ai; i >= 0 && i < head; i++) {
        const v = cellText(data[i]?.[3]);
        // "TBD" and dashes are placeholders for an asisten not chosen yet.
        if (v && !/^(tbd|-+|–|belum ada)$/i.test(v)) assistants.push(titleCase(v));
      }
      const students = data
        .slice(head + 1)
        .filter((r) => r[2] !== null && r[2] !== undefined && /^\d{8,20}$/.test(String(r[2]).trim()))
        .map((r) => ({ nim: String(r[2]).trim(), name: titleCase(String(r[3] ?? '')) }));
      out.push({
        course,
        sheet,
        weekday: WEEKDAY[m[1].toLowerCase()] ?? 1,
        startTime: m[2].replace(':', '.'),
        endTime: m[3].replace(':', '.'),
        lab,
        assistants,
        students,
        note: mk && norm(mk) !== norm(course.name) ? `sheet menulis "${mk}", dianggap ${course.name}` : undefined,
      });
    }
  }
  return { classes: out, problems };
}

/* -------------------------------------------------------------------- plan */

interface Write {
  path: string;
  data: Record<string, unknown>;
}

interface Plan {
  createdAt: string;
  now: number;
  writes: Write[];
  logins: { label: string; nim: string; name: string; role: Role }[];
  summary: string[];
}

async function buildPlan(): Promise<Plan> {
  const now = Date.now();
  const { classes: sheets, problems } = await readClasses();

  /* people */
  const studentName = new Map<string, string>();
  const nimsByName = new Map<string, Set<string>>();
  for (const c of sheets) {
    for (const s of c.students) {
      if (!studentName.has(s.nim)) studentName.set(s.nim, s.name);
      const k = norm(s.name);
      nimsByName.set(k, (nimsByName.get(k) ?? new Set()).add(s.nim));
    }
  }
  // Asisten by name: most are also praktikan in another course, so they get that NIM (one account,
  // both roles). The rest get a placeholder NIM in the same format (angkatan 2022).
  const asistenNim = new Map<string, string>();
  const synthetic: string[] = [];
  const ambiguous: string[] = [];
  let seq = 9001;
  for (const name of [...new Set(sheets.flatMap((c) => c.assistants))].sort()) {
    const nims = nimsByName.get(norm(name));
    if (nims?.size === 1) asistenNim.set(name, [...nims][0]);
    else {
      if (nims && nims.size > 1) ambiguous.push(name);
      const nim = `24060122130${seq++}`;
      asistenNim.set(name, nim);
      synthetic.push(name);
    }
  }
  const KOORDINATOR = 'Gege Centiana Putra';
  if (!asistenNim.has(KOORDINATOR)) throw new Error(`${KOORDINATOR} tidak ada di daftar asisten`);

  /* rooms: B, C, D (kept as they are when they already exist) and the new AP */
  const room = (code: string): Lab => ({
    id: `lab-${code.toLowerCase()}`,
    code,
    name: `Lab Informatika ${code}`,
    building: 'Gedung E FSM UNDIP',
    floor: 'Lantai 2',
    ...GEDUNG_E,
    radiusM: 45,
    maxAccuracyM: 40,
    capacity: 40,
    facilities: ['PC praktikum', 'Proyektor'],
    photos: [],
  });
  const labs: Lab[] = [
    room('B'),
    room('C'),
    room('D'),
    {
      id: 'lab-ap',
      code: 'AP',
      name: 'Lab AP',
      building: 'Gedung AP FSM UNDIP',
      floor: 'Lantai 5 · Lab 502',
      ...AP,
      radiusM: 40,
      maxAccuracyM: 40,
      capacity: 40,
      facilities: ['PC praktikum', 'Proyektor'],
      photos: [],
      directions: 'Gedung AP lantai 5, ruang 502, di depan studio FSM.',
    },
  ];
  const labId = (code: string) => (code === 'AP' ? 'lab-ap' : `lab-${code.toLowerCase()}`);

  /* courses, classes */
  const courses: Course[] = COURSES.map((c) => ({ id: c.id, code: c.code, name: c.name, semester: SEMESTER }));
  const modes: CheckInMode[] = ['BEBAS', 'BEBAS', 'BEBAS', 'QR', 'LOKASI'];
  const conflicts: string[] = [];
  const classes: ClassGroup[] = sheets.map((c) => {
    const assistantNims = [...new Set(c.assistants.map((a) => asistenNim.get(a)!))];
    const studentNims = [...new Set(c.students.map((s) => s.nim))].filter((n) => {
      if (!assistantNims.includes(n)) return true;
      conflicts.push(`${c.course.name} ${c.sheet}: ${studentName.get(n)} asisten sekaligus peserta, dikeluarkan dari peserta`);
      return false;
    });
    return {
      id: `${c.course.id}-${c.sheet.toLowerCase()}`,
      courseId: c.course.id,
      label: `Kelas ${c.sheet}`,
      labId: labId(c.lab),
      assistantNims,
      studentNims,
      weekday: c.weekday,
      startTime: c.startTime.replace('.', ':'),
      endTime: c.endTime.replace('.', ':'),
      checkInMode: pick(modes),
      showFinalGrade: false,
    };
  });

  /* users */
  const roleOf = new Map<string, Role>();
  for (const n of studentName.keys()) roleOf.set(n, 'PRAKTIKAN');
  for (const [name, nim] of asistenNim) roleOf.set(nim, name === KOORDINATOR ? 'SUPERADMIN' : 'ASISTEN');
  const nameOf = (nim: string) => studentName.get(nim) ?? [...asistenNim].find(([, n]) => n === nim)?.[0] ?? nim;
  const classCount = new Map<string, number>();
  for (const c of classes) for (const n of [...c.studentNims, ...c.assistantNims]) classCount.set(n, (classCount.get(n) ?? 0) + 1);
  const users: User[] = [...roleOf.entries()].map(([nim, role]) => {
    const name = nameOf(nim);
    const angkatan = angkatanFromNim(nim);
    return { nim, name, email: '', role, ...(angkatan ? { angkatan } : {}), nameLower: name.toLowerCase(), classCount: classCount.get(nim) ?? 0 };
  });
  const koordinatorNim = asistenNim.get(KOORDINATOR)!;

  /* behaviour per praktikan: most are diligent, some are often late, a few skip */
  const profile = new Map<string, { present: number; late: number }>();
  for (const nim of studentName.keys()) {
    const r = rand();
    profile.set(nim, r < 0.68 ? { present: 0.97, late: 0.06 } : r < 0.88 ? { present: 0.88, late: 0.12 } : r < 0.96 ? { present: 0.9, late: 0.45 } : { present: 0.55, late: 0.15 });
  }

  /* meetings */
  const sessions: Session[] = [];
  for (const cls of classes) {
    const def = COURSES.find((c) => c.id === cls.courseId)!;
    // First meeting: the class's weekday in its course's first praktikum week.
    const first = addDays(def.start, (cls.weekday + 6) % 7);
    for (let i = 0; i < 12; i++) {
      const date = addDays(first, i * 7);
      const startsAt = wib(date, cls.startTime);
      const endsAt = wib(date, cls.endTime);
      const status = endsAt <= now ? 'SELESAI' : startsAt <= now ? 'DIBUKA' : 'TERJADWAL';
      sessions.push({
        id: `${cls.id}-p${i + 1}`,
        classId: cls.id,
        meetingNo: i + 1,
        topic: def.topics[i],
        description: i === 11 ? 'Responsi: kerjakan soal secara mandiri, materi pertemuan 1–11.' : `Materi dan modul ${def.topics[i].toLowerCase()} dibagikan di grup kelas.`,
        labId: cls.labId,
        startsAt,
        endsAt,
        status,
        lateAfterMin: 15,
        materials: [],
        ...(status !== 'TERJADWAL' ? { openedAt: startsAt - between(2, 10) * MINUTE } : {}),
        ...(status === 'SELESAI' ? { closedAt: endsAt + between(0, 12) * MINUTE } : {}),
      });
    }
  }

  /* attendance, leaves */
  const attendance: Attendance[] = [];
  const leaves: LeaveRequest[] = [];
  const reasons: Record<string, string[]> = {
    Sakit: ['Demam sejak semalam, sudah periksa ke klinik kampus.', 'Sakit maag kambuh, ada surat dokter.', 'Flu berat dan disarankan istirahat.'],
    Keluarga: ['Ada acara keluarga di luar kota.', 'Menemani orang tua berobat.'],
    Akademik: ['Bentrok dengan lomba mewakili fakultas.', 'Ada kegiatan resmi himpunan yang wajib diikuti.'],
    'Transportasi / Kendala': ['Motor mogok di jalan, tidak sempat sampai.', 'Hujan deras dan banjir di jalan menuju kampus.'],
  };
  const classById = new Map(classes.map((c) => [c.id, c]));
  for (const s of sessions) {
    const cls = classById.get(s.classId)!;
    if (s.status === 'TERJADWAL') continue;
    const method = (): CheckInMethod => (cls.checkInMode === 'QR' ? 'QR' : cls.checkInMode === 'LOKASI' ? 'GEO' : rand() < 0.6 ? 'GEO' : 'QR');
    for (const nim of cls.studentNims) {
      const p = profile.get(nim)!;
      const live = s.status === 'DIBUKA';
      // Open meeting: only part of the class has checked in so far.
      if (live && rand() < 0.4) continue;
      let status: AttendanceStatus;
      if (rand() < p.present) status = rand() < p.late ? 'TERLAMBAT' : 'HADIR';
      else if (live) continue;
      else status = rand() < 0.45 ? 'IZIN' : 'ALPHA';
      const id = `${s.id}__${nim}`;
      if (status === 'IZIN' || (status === 'ALPHA' && rand() < 0.15)) {
        const category = pick(Object.keys(reasons));
        leaves.push({
          id: `leave-${s.id}-${nim}`,
          sessionId: s.id,
          nim,
          category: category as LeaveRequest['category'],
          reason: pick(reasons[category]),
          submittedAt: s.startsAt - between(3, 30) * HOUR,
          decision: status === 'IZIN' ? 'approved' : 'rejected',
          reviewedBy: cls.assistantNims[0],
          reviewedAt: s.startsAt - between(1, 3) * HOUR,
          ...(status === 'ALPHA' ? { reviewNote: 'Tidak ada bukti pendukung.' } : {}),
        });
      }
      const present = status === 'HADIR' || status === 'TERLAMBAT';
      const m = present ? method() : 'MANUAL';
      attendance.push({
        id,
        sessionId: s.id,
        nim,
        status,
        method: m,
        checkedInAt: present ? s.startsAt + (status === 'TERLAMBAT' ? between(16, 40) : between(-5, 14)) * MINUTE : (s.closedAt ?? s.endsAt),
        ...(present ? { distanceM: between(4, 38), accuracyM: between(5, 25) } : {}),
        ...(status === 'IZIN' ? { note: 'Izin disetujui' } : status === 'ALPHA' ? { note: 'Tidak presensi sampai sesi ditutup' } : {}),
      });
    }
  }
  // A few leaves waiting for a decision, for next week's meeting.
  for (const cls of classes) {
    if (rand() > 0.35) continue;
    const next = sessions.find((s) => s.classId === cls.id && s.status === 'TERJADWAL');
    const nim = cls.studentNims.length ? pick(cls.studentNims) : undefined;
    if (!next || !nim) continue;
    const category = pick(Object.keys(reasons));
    leaves.push({ id: `leave-${next.id}-${nim}`, sessionId: next.id, nim, category: category as LeaveRequest['category'], reason: pick(reasons[category]), submittedAt: now - between(1, 20) * HOUR, decision: 'pending' });
  }

  /* grades: a published pre-test for everyone, a report still in draft for part of the class */
  const assignments: Assignment[] = [];
  const grades: { key: string; score: number; published: boolean; classId: string }[] = [];
  for (const cls of classes) {
    const done = sessions.filter((s) => s.classId === cls.id && s.status === 'SELESAI').length;
    if (!done) continue;
    const tp: Assignment = { id: `${cls.id}-tp1`, classId: cls.id, title: 'Tugas Pendahuluan 1', weight: 20, maxScore: 100, createdAt: now - 10 * DAY, published: true, publishedAt: now - 6 * DAY };
    const lap: Assignment = { id: `${cls.id}-lap1`, classId: cls.id, title: 'Laporan Praktikum 1', weight: 30, maxScore: 100, createdAt: now - 5 * DAY, published: false };
    assignments.push(tp, lap);
    for (const nim of cls.studentNims) {
      const p = profile.get(nim)!;
      const base = p.present > 0.9 ? 82 : p.present > 0.8 ? 74 : 60;
      grades.push({ key: `${tp.id}__${nim}`, score: Math.min(100, Math.max(40, base + between(-12, 16))), published: true, classId: cls.id });
      if (rand() < 0.45) grades.push({ key: `${lap.id}__${nim}`, score: Math.min(100, Math.max(45, base + between(-10, 14))), published: false, classId: cls.id });
    }
  }

  /* asisten notes on a few praktikan */
  const notes: StudentNote[] = [];
  const noteBodies = ['Logika sudah benar, tapi kode belum rapi. Perhatikan penamaan variabel.', 'Laporan kurang analisis hasil. Tambahkan pembahasan kenapa output seperti itu.', 'Sudah bagus, pertahankan. Coba bantu teman sekelompok.', 'Sering terlambat, mohon datang tepat waktu agar tidak tertinggal penjelasan awal.'];
  for (const cls of classes) {
    if (!cls.assistantNims.length || rand() > 0.5) continue;
    const last = sessions.filter((s) => s.classId === cls.id && s.status === 'SELESAI').pop();
    for (const nim of cls.studentNims.filter(() => rand() < 0.06)) {
      notes.push({ id: `note-${cls.id}-${nim}`, classId: cls.id, ...(last ? { sessionId: last.id } : {}), nim, authorNim: cls.assistantNims[0], body: pick(noteBodies), visibility: rand() < 0.8 ? 'PRAKTIKAN' : 'STAF', createdAt: now - between(1, 72) * HOUR });
    }
  }

  /* class summaries */
  for (const cls of classes) {
    cls.stats = computeClassStats(
      cls,
      sessions.filter((s) => s.classId === cls.id),
      attendance.filter((a) => a.sessionId.startsWith(`${cls.id}-p`)),
      grades.some((g) => g.classId === cls.id),
      now,
    );
  }

  /* audit log: what the koordinator did to set the semester up */
  let log: AuditEntry[] = [];
  const add = (d: AuditDraft) => (log = appendLog(log, d));
  add({ at: now - 30 * DAY, actor: koordinatorNim, actorRole: 'SUPERADMIN', kind: 'PERAN', target: `${users.length} baris`, summary: 'Impor pengguna', changes: [{ label: 'Akun baru', to: String(users.length) }, { label: 'Masuk kelas', to: `${classes.reduce((a, c) => a + c.studentNims.length, 0)} praktikan · ${classes.length} kelas` }] });
  add({ at: now - 29 * DAY, actor: koordinatorNim, actorRole: 'SUPERADMIN', kind: 'LAB', target: 'Lab AP', summary: 'Menambah lab', changes: [{ label: 'Lokasi', to: 'Gedung AP lantai 5, Lab 502' }] });
  for (const cls of classes.slice(0, 12)) {
    const course = courses.find((c) => c.id === cls.courseId)!;
    add({ at: now - 28 * DAY + classes.indexOf(cls) * MINUTE, actor: koordinatorNim, actorRole: 'SUPERADMIN', kind: 'ANGGOTA', classId: cls.id, target: `${course.name} ${cls.label}`, summary: 'Mengatur asisten kelas', changes: cls.assistantNims.map((n) => ({ label: 'Ditugaskan', to: nameOf(n) })) });
  }

  /* notifications for the open meetings' classes (staff and praktikan) */
  const notifications: AppNotification[] = [];
  for (const s of sessions.filter((x) => x.status === 'DIBUKA')) {
    const cls = classById.get(s.classId)!;
    const course = courses.find((c) => c.id === cls.courseId)!;
    for (const nim of cls.studentNims) notifications.push({ id: `n-open-${s.id}-${nim}`, nim, type: 'SESSION_OPENED', title: `Sesi dibuka · ${course.name}`, body: `Pertemuan ${s.meetingNo} · ${s.topic}. Presensi sekarang.`, createdAt: s.openedAt ?? s.startsAt, href: `/presensi/${s.id}` });
  }

  /* test logins */
  const taught = (nim: string) => classes.filter((c) => c.assistantNims.includes(nim)).length;
  const taken = (nim: string) => classes.filter((c) => c.studentNims.includes(nim)).length;
  const liveClassIds = new Set(sessions.filter((s) => s.status === 'DIBUKA' || (s.startsAt > now && s.startsAt < now + DAY)).map((s) => s.classId));
  const asisten = users.filter((u) => u.role === 'ASISTEN');
  const dual = asisten.filter((u) => taught(u.nim) >= 2 && taken(u.nim) >= 2).sort((a, b) => taken(b.nim) - taken(a.nim))[0];
  const pureAsisten = asisten.find((u) => taken(u.nim) === 0 && taught(u.nim) >= 2) ?? asisten.find((u) => u.nim !== dual?.nim);
  const praktikan = users.filter((u) => u.role === 'PRAKTIKAN');
  const busy = praktikan.find((u) => classes.some((c) => liveClassIds.has(c.id) && c.studentNims.includes(u.nim)) && taken(u.nim) >= 3) ?? praktikan[0];
  const shaky = praktikan.find((u) => profile.get(u.nim)!.present < 0.6 && taken(u.nim) >= 2) ?? praktikan[1];
  const logins = [
    { label: 'koordinator', u: users.find((u) => u.nim === koordinatorNim)! },
    { label: 'asisten (juga praktikan)', u: dual },
    { label: 'asisten', u: pureAsisten },
    { label: 'praktikan', u: busy },
    { label: 'praktikan (kehadiran rendah)', u: shaky },
    // People who asked for their own test login.
    ...EXTRA_LOGINS.map((nim) => ({ label: `akun ${nim}`, u: users.find((u) => u.nim === nim) })),
  ]
    .filter((x): x is { label: string; u: User } => !!x.u)
    .map(({ label, u }) => ({ label, nim: u.nim, name: u.name, role: u.role }));

  /* writes */
  const staffOf = (classId: string) => classById.get(classId)?.assistantNims ?? [];
  const sessionClass = new Map(sessions.map((s) => [s.id, s.classId]));
  const scoped = (sessionId: string) => ({ classId: sessionClass.get(sessionId), staffNims: staffOf(sessionClass.get(sessionId)!) });
  const writes: Write[] = [];
  const put = (path: string, data: object) => writes.push({ path, data: JSON.parse(JSON.stringify(data)) });
  for (const l of labs) put(`labs/${l.id}`, l);
  for (const c of courses) put(`courses/${c.id}`, c);
  for (const c of classes) put(`classes/${c.id}`, c);
  for (const u of users) put(`users/${u.nim}`, { ...u, createdAt: now });
  for (const s of sessions) put(`sessions/${s.id}`, s);
  for (const s of sessions.filter((x) => x.status === 'DIBUKA')) put(`sessionSecrets/${s.id}`, { secret: randomBytes(16).toString('hex'), classId: s.classId, staffNims: staffOf(s.classId) });
  for (const a of assignments) put(`assignments/${a.id}`, a);
  for (const a of attendance) put(`attendance/${a.id}`, { ...a, ...scoped(a.sessionId) });
  for (const l of leaves) put(`leaves/${l.id}`, { ...l, ...scoped(l.sessionId) });
  for (const g of grades) {
    const [assignmentId, nim] = g.key.split('__');
    put(`${g.published ? 'grades' : 'gradeDrafts'}/${g.key}`, { assignmentId, nim, classId: g.classId, score: g.score, staffNims: staffOf(g.classId) });
  }
  for (const n of notes) put(`notes/${n.id}`, { ...n, staffNims: staffOf(n.classId) });
  for (const n of notifications) put(`notifications/${n.id}`, n);
  for (const e of log) put(`log/${e.id}`, { ...e, staffNims: e.classId ? staffOf(e.classId) : [] });
  if (log.length) put('meta/auditHead', { lastId: log[log.length - 1].id, hash: log[log.length - 1].hash });

  const count = (prefix: string) => writes.filter((w) => w.path.startsWith(`${prefix}/`)).length;
  const past = sessions.filter((s) => s.status === 'SELESAI').length;
  const summary = [
    `Mata praktikum ${courses.length} · kelas ${classes.length} · pertemuan ${sessions.length} (${past} selesai, ${sessions.filter((s) => s.status === 'DIBUKA').length} sedang dibuka)`,
    `Pengguna ${users.length}: praktikan ${users.filter((u) => u.role === 'PRAKTIKAN').length}, asisten ${asisten.length}, koordinator 1 (${KOORDINATOR}, ${taught(koordinatorNim)} kelas diajar)`,
    `Asisten yang juga praktikan: ${asisten.filter((u) => taken(u.nim) > 0).length} · NIM pengganti (tidak ada di daftar peserta): ${synthetic.length}`,
    `Peserta per kelas: ${Math.min(...classes.map((c) => c.studentNims.length))}–${Math.max(...classes.map((c) => c.studentNims.length))} · lab ${[...new Set(classes.map((c) => c.labId))].join(', ')}`,
    `Presensi ${attendance.length} · izin ${leaves.length} (${leaves.filter((l) => l.decision === 'pending').length} menunggu) · nilai ${grades.length} · catatan ${notes.length} · log ${log.length}`,
    `TOTAL WRITE: ${writes.length} (users ${count('users')}, sessions ${count('sessions')}, attendance ${count('attendance')}, grades ${count('grades') + count('gradeDrafts')})`,
    ...(ambiguous.length ? [`Nama asisten cocok ke >1 NIM (pakai NIM pengganti): ${ambiguous.join(', ')}`] : []),
    ...(synthetic.length ? [`Asisten tanpa NIM di daftar: ${synthetic.join(', ')}`] : []),
    ...conflicts,
    ...sheets.filter((c) => c.note).map((c) => `${c.course.name} ${c.sheet}: ${c.note}`),
    ...problems,
    `Akun uji: ${logins.map((l) => `${l.label} = ${l.name}`).join(' · ')}`,
  ];
  return { createdAt: new Date(now).toISOString(), now, writes, logins, summary };
}

/* ---------------------------------------------------------------- firebase */

function firebase() {
  if (!existsSync(KEY)) throw new Error(`Missing ${KEY}`);
  const credentials = JSON.parse(readFileSync(KEY, 'utf8'));
  if (credentials.project_id !== PROJECT) throw new Error(`Key is for ${credentials.project_id}, expected ${PROJECT}`);
  const app = initializeApp({ credential: cert(credentials), projectId: PROJECT });
  const db = getFirestore(app);
  db.settings({ ignoreUndefinedProperties: true });
  return { db, auth: getAuth(app) };
}

async function plan() {
  const p = await buildPlan();
  writeFileSync(PLAN, JSON.stringify(p));
  if (existsSync(PROGRESS)) writeFileSync(PROGRESS, JSON.stringify({ plan: p.createdAt, done: 0 }));
  console.log(p.summary.join('\n'));
  console.log(`\nPlan saved to ${PLAN}`);
}

async function backup() {
  const { db, auth } = firebase();
  const out: Record<string, Record<string, unknown>> = {};
  let reads = 0;
  for (const c of await db.listCollections()) {
    const snap = await c.get();
    reads += snap.size;
    out[c.id] = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  }
  const users: unknown[] = [];
  let page: string | undefined;
  do {
    const res = await auth.listUsers(1000, page);
    users.push(...res.users.map((u) => ({ uid: u.uid, email: u.email, displayName: u.displayName })));
    page = res.pageToken;
  } while (page);
  const file = join(ROOT, '.secrets', `backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ project: PROJECT, at: new Date().toISOString(), firestore: out, authUsers: users }, null, 1));
  console.log(`Backed up ${Object.keys(out).length} collections (${reads} docs) and ${users.length} Auth users to ${file}`);
}

async function wipe() {
  if (!process.argv.includes('--confirm')) throw new Error('wipe deletes data. Re-run with --confirm.');
  const { db, auth } = firebase();
  for (const c of await db.listCollections()) {
    if (KEEP.has(c.id)) {
      console.log(`kept ${c.id}`);
      continue;
    }
    await db.recursiveDelete(c);
    console.log(`deleted ${c.id}`);
  }
  let page: string | undefined;
  let n = 0;
  do {
    const res = await auth.listUsers(1000, page);
    if (res.users.length) await auth.deleteUsers(res.users.map((u) => u.uid));
    n += res.users.length;
    page = res.pageToken;
  } while (page);
  console.log(`deleted ${n} Auth users`);
}

async function seed() {
  if (!existsSync(PLAN)) throw new Error('No plan. Run `plan` first.');
  const p = JSON.parse(readFileSync(PLAN, 'utf8')) as Plan;
  const prog = existsSync(PROGRESS) ? (JSON.parse(readFileSync(PROGRESS, 'utf8')) as { plan: string; done: number }) : null;
  let done = prog?.plan === p.createdAt ? prog.done : 0;
  const { db } = firebase();
  console.log(`Writing ${p.writes.length - done} of ${p.writes.length} documents${done ? ` (resuming after ${done})` : ''}`);
  // Rooms that already exist keep the settings and photos edited in the app.
  const existingLabs = new Set((await db.collection('labs').get()).docs.map((d) => d.id));
  for (let i = done; i < p.writes.length; i += 400) {
    const batch = db.batch();
    for (const w of p.writes.slice(i, i + 400)) {
      if (w.path.startsWith('labs/') && existingLabs.has(w.path.slice(5))) continue;
      batch.set(db.doc(w.path), w.data);
    }
    try {
      await batch.commit();
    } catch (e) {
      console.error(`Stopped at ${done}: ${(e as Error).message}. Run seed again (tomorrow if the daily quota ran out).`);
      writeFileSync(PROGRESS, JSON.stringify({ plan: p.createdAt, done }));
      process.exit(2);
    }
    done = Math.min(p.writes.length, i + 400);
    writeFileSync(PROGRESS, JSON.stringify({ plan: p.createdAt, done }));
    process.stdout.write(`\r${done}/${p.writes.length}`);
  }
  console.log('\nDone.');
}

async function logins() {
  const p = JSON.parse(readFileSync(PLAN, 'utf8')) as Plan;
  const { db, auth } = firebase();
  const accounts: { role: string; nim: string; name: string; email: string; password: string }[] = [];
  for (const l of p.logins) {
    const email = `uji.${l.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}@labsync-dev.test`;
    const password = randomBytes(9).toString('base64url');
    try {
      await auth.createUser({ uid: l.nim, email, password, displayName: l.name });
    } catch (e) {
      if ((e as { code?: string }).code !== 'auth/uid-already-exists') throw e;
      await auth.updateUser(l.nim, { email, password, displayName: l.name });
    }
    await db.doc(`users/${l.nim}`).set({ email }, { merge: true });
    accounts.push({ role: l.label, nim: l.nim, name: l.name, email, password });
  }
  const out = join(ROOT, 'scripts', '.seed-accounts.local.json');
  writeFileSync(out, JSON.stringify({ project: PROJECT, createdAt: new Date().toISOString(), accounts }, null, 2));
  console.log(`${accounts.length} test logins written to ${out} (git-ignored): ${accounts.map((a) => a.role).join(', ')}`);
}

const cmd = process.argv[2];
const run = { plan, backup, wipe, seed, logins }[cmd ?? ''];
if (!run) {
  console.error('usage: npx tsx scripts/seed-real.ts plan | backup | wipe --confirm | seed | logins');
  process.exit(1);
}
run().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
