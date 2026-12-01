import { DAY, HOUR, MINUTE, startOfDay } from '@/lib/format';

import { appendLog, type AuditDraft } from './audit';
import { summarizeReviews } from './reviews';
import type {
  AppNotification,
  Assignment,
  AuditEntry,
  Attendance,
  AttendanceStatus,
  CheckInAttempt,
  ClassGroup,
  Course,
  Grades,
  Lab,
  LeaveRequest,
  NavSlot,
  Quiz,
  QuizAttempt,
  Session,
  User,
  StudentNote,
  Fine,
  Payment,
  ClassCover,
  HomeLayout,
  ReviewSummary,
  SessionReview,
} from './types';

// Demo dataset, generated relative to "now" so there is always a live session to try.
// Lab coordinates: Lab Informatika B, C and D share one reference point for Gedung E FSM UNDIP
// (Google Maps Plus Code 6P4GXC2R+P82, WGS84). It is a building-level point, not a surveyed room
// centre, so GPS can confirm "inside Gedung E" but cannot tell the three rooms apart.

export interface DemoState {
  version: number;
  users: User[];
  labs: Lab[];
  courses: Course[];
  classes: ClassGroup[];
  sessions: Session[];
  attendance: Attendance[];
  leaves: LeaveRequest[];
  notifications: AppNotification[];
  attempts: CheckInAttempt[];
  assignments: Assignment[];
  grades: Grades;
  /** Append-only, oldest first. */
  log: AuditEntry[];
  quizzes: Quiz[];
  quizAttempts: QuizAttempt[];
  /** Bottom bar slots chosen by each user (3 middle slots). Missing = role default. */
  navPrefs: Record<string, NavSlot[]>;
  /** QR signing secrets of open sessions (staff only). */
  qrSecrets: Record<string, string>;
  /** Asisten notes about praktikan (per meeting or whole class). */
  notes: StudentNote[];
  /** Late-check-in fines (one per lateness) and their payment attempts. */
  fines: Fine[];
  payments: Payment[];
  /** Meeting reviews: own (praktikan) or all (aslab). Asprak get the anonymous summaries only. */
  reviews: SessionReview[];
  reviewSummaries: ReviewSummary[];
  /** Class cover photos (data URIs), one per class with a photo. */
  classCovers: ClassCover[];
  /** Beranda layout chosen by each user. Missing = the role default. */
  homePrefs: Record<string, HomeLayout>;
}

export const DEMO_VERSION = 8;

export const DEMO_ACCOUNTS = {
  praktikan: '24060124120001',
  asisten: '24060122130045',
  admin: '197905102006041001',
} as const;

/** Gedung E FSM UNDIP, building reference point (Plus Code 6P4GXC2R+P82). */
export const GEDUNG_E = { lat: -7.0482375, lng: 110.440765625 };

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

/*
 * A few reviews of finished meetings, so the asprak summary and the aslab view have something to show.
 * Sentiment is written out here: the model runs on the server only (demo mode has no server).
 */
const DEMO_COMMENTS: { rating: number; text: string; sentiment: SessionReview['sentiment'] }[] = [
  { rating: 5, text: 'Asisten menjelaskan langkah praktikum dengan jelas dan sabar.', sentiment: 'positif' },
  { rating: 4, text: 'Materinya bagus, contoh kodenya membantu.', sentiment: 'positif' },
  { rating: 3, text: 'Cukup, tapi waktunya agak kurang.', sentiment: 'netral' },
  { rating: 2, text: 'Penjelasan terlalu cepat dan kurang jelas.', sentiment: 'negatif' },
  { rating: 4, text: '', sentiment: undefined },
  { rating: 5, text: '', sentiment: undefined },
];

function demoReviews(sessions: Session[], attendance: Attendance[], classes: ClassGroup[]) {
  const reviews: SessionReview[] = [];
  const finished = sessions.filter((s) => s.status === 'SELESAI').sort((a, b) => b.endsAt - a.endsAt);
  for (const cls of classes) {
    for (const s of finished.filter((x) => x.classId === cls.id).slice(0, 2)) {
      const present = attendance.filter((a) => a.sessionId === s.id && (a.status === 'HADIR' || a.status === 'TERLAMBAT'));
      present.slice(0, 6).forEach((a, i) => {
        const c = DEMO_COMMENTS[(i + s.meetingNo) % DEMO_COMMENTS.length];
        reviews.push({
          id: `${s.id}__${a.nim}`,
          sessionId: s.id,
          classId: s.classId,
          nim: a.nim,
          rating: c.rating,
          ...(c.text ? { comment: c.text, sentiment: c.sentiment } : {}),
          createdAt: s.endsAt + (i + 1) * 20 * MINUTE,
        });
      });
    }
  }
  const reviewed = [...new Set(reviews.map((r) => r.sessionId))];
  const reviewSummaries: ReviewSummary[] = reviewed.map((id) => summarizeReviews(sessions.find((s) => s.id === id)!, reviews, Date.now()));
  return { reviews, reviewSummaries };
}

const roundTo5 = (ms: number) => Math.round(ms / (5 * MINUTE)) * 5 * MINUTE;

const STUDENT_NAMES = [
  'Raka Aditya Pratama', 'Alya Nur Rahmawati', 'Bima Satria Wibowo', 'Citra Ayu Lestari', 'Dimas Arya Nugraha',
  'Eka Putri Maharani', 'Farhan Hakim', 'Gita Permata Sari', 'Hafidz Maulana', 'Intan Kirana Dewi',
  'Joko Santoso', 'Kevin Wijaya', 'Laras Ayuningtyas', 'Muhammad Rizky', 'Nabila Zahra',
  'Oktavian Saputra', 'Putri Anindya', 'Qori Amalia', 'Rendi Firmansyah', 'Sekar Arum',
  'Taufik Hidayat', 'Umi Kalsum', 'Valentino Halim', 'Wulan Septiani', 'Yoga Prasetyo',
  'Zaskia Aurelia', 'Adit Kurniawan', 'Bella Safira', 'Cahyo Nugroho', 'Dinda Maharani',
  'Elang Perkasa', 'Fitri Handayani', 'Galih Ramadhan', 'Hana Pertiwi', 'Ilham Akbar',
  'Jasmine Oktaviani', 'Krisna Wardhana', 'Lutfi Hakim', 'Mira Ananda', 'Naufal Fadhil',
];

const TOPICS: Record<string, string[]> = {
  pab: ['Pengenalan React Native & Expo', 'Komponen & Styling', 'State, Props & Hooks', 'Navigasi dengan Expo Router', 'Form & Validasi', 'Firebase Authentication', 'Cloud Firestore Realtime', 'Lokasi, Geofence & Maps', 'Push Notification', 'Kamera & QR Code', 'Offline & Caching', 'Build & Rilis dengan EAS'],
  bd: ['ERD & Normalisasi', 'DDL & Constraint', 'DML Dasar', 'Join Antar Tabel', 'Subquery', 'Agregasi & Group By', 'View & Hak Akses', 'Stored Procedure', 'Trigger', 'Transaksi & Isolasi', 'Indexing & Query Plan', 'Pengenalan NoSQL'],
  jk: ['Pengenalan Packet Tracer', 'Subnetting IPv4', 'Switch & VLAN', 'Routing Statis', 'Routing Dinamis OSPF', 'DHCP & DNS', 'NAT & PAT', 'Access Control List', 'Wireless LAN', 'IPv6', 'Troubleshooting Jaringan', 'Proyek Topologi Kampus'],
  pbo: ['Class & Object', 'Enkapsulasi', 'Inheritance', 'Polimorfisme', 'Abstract Class & Interface', 'Exception Handling', 'Collections Framework', 'Generics', 'File I/O', 'GUI dengan JavaFX', 'Design Pattern Dasar', 'Proyek Akhir'],
  kb: ['Python untuk AI', 'Uninformed Search', 'Informed Search (A*)', 'Constraint Satisfaction', 'Logika Proposisi', 'Naive Bayes', 'Decision Tree', 'KNN & K-Means', 'Regresi Linear', 'Neural Network Dasar', 'Evaluasi Model', 'Proyek Akhir'],
};

// Keterangan uses light formatting: "# " heading, "- " list item, "~ " small note, **bold**.
const DESCRIPTIONS: Record<string, string> = {
  pab: '# Persiapan\n- Laptop dengan **Node.js** dan **Expo Go** terpasang\n- Starter project dari tautan materi\n~ Modul dibagikan sehari sebelum sesi.',
  bd: 'Gunakan PostgreSQL di PC lab.\n- **Pre-test** di awal sesi, 15 menit\n~ Bawa catatan ERD minggu lalu.',
  jk: 'Simulasi menggunakan **Cisco Packet Tracer 8**.\n~ Laporan dikumpulkan maksimal H+3.',
  pbo: 'Gunakan IntelliJ IDEA di PC lab.\n- Tugas pendahuluan **wajib** dikumpulkan sebelum sesi',
  kb: 'Notebook Jupyter disediakan.\n~ Siapkan akun Google Colab sebagai cadangan.',
};

export function createDemoState(now = Date.now()): DemoState {
  const rand = rng(20261119);
  const today = startOfDay(now);

  // Capacity and facilities are placeholders until the koordinator fills them in.
  const room = (letter: string): Lab => ({
    id: `lab-${letter.toLowerCase()}`,
    code: letter,
    name: `Lab Informatika ${letter}`,
    building: 'Gedung E FSM UNDIP',
    floor: 'Lantai 2',
    ...GEDUNG_E,
    radiusM: 45,
    maxAccuracyM: 40,
    capacity: 40,
    facilities: ['PC praktikum', 'Proyektor'],
    photos: [],
  });
  const labs: Lab[] = [room('B'), room('C'), room('D')];

  const courses: Course[] = [
    { id: 'pab', code: 'PAIK6502', name: 'Pemrograman Aplikasi Bergerak', semester: 'Ganjil 2026/2027' },
    { id: 'bd', code: 'PAIK6303', name: 'Basis Data', semester: 'Ganjil 2026/2027' },
    { id: 'jk', code: 'PAIK6304', name: 'Jaringan Komputer', semester: 'Ganjil 2026/2027' },
    { id: 'pbo', code: 'PAIK6301', name: 'Pemrograman Berorientasi Objek', semester: 'Ganjil 2026/2027' },
    { id: 'kb', code: 'PAIK6501', name: 'Kecerdasan Buatan', semester: 'Ganjil 2026/2027' },
  ];

  const students: User[] = STUDENT_NAMES.map((name, i) => ({
    nim: i === 0 ? DEMO_ACCOUNTS.praktikan : `2406012412${String(i + 1).padStart(4, '0')}`,
    name,
    email: `${name.split(' ')[0].toLowerCase()}${i}@students.labsync.id`,
    role: 'PRAKTIKAN',
    angkatan: 2024,
  }));
  const staff: User[] = [
    { nim: DEMO_ACCOUNTS.asisten, name: 'Nadia Kusuma Putri', email: 'nadia@labsync.id', role: 'ASISTEN', angkatan: 2022, phone: '0812-3456-7890' },
    { nim: '24060122140012', name: 'Fajar Ramadhan', email: 'fajar@labsync.id', role: 'ASISTEN', angkatan: 2022 },
    { nim: '24060121130077', name: 'Salsabila Azzahra', email: 'salsa@labsync.id', role: 'ASISTEN', angkatan: 2021 },
    { nim: DEMO_ACCOUNTS.admin, name: 'Dr. Hendra Wijaya', email: 'koordinator@labsync.id', role: 'SUPERADMIN' },
  ];
  const users = [...students, ...staff];
  const classE = students.slice(0, 26).map((s) => s.nim);
  const classF = students.slice(20).map((s) => s.nim);

  type Anchor = { start: number; durationMin: number; meetingNo: number; status?: Session['status'] };
  const plan: (Omit<ClassGroup, 'weekday' | 'startTime' | 'endTime'> & { anchor: Anchor })[] = [
    { id: 'pab-e', courseId: 'pab', label: 'Kelas E', labId: 'lab-b', assistantNims: [DEMO_ACCOUNTS.asisten], studentNims: classE,
      anchor: { start: roundTo5(now - 25 * MINUTE), durationMin: 120, meetingNo: 8, status: 'DIBUKA' } },
    { id: 'bd-e', courseId: 'bd', label: 'Kelas E', labId: 'lab-c', assistantNims: ['24060122140012'], studentNims: classE,
      anchor: { start: roundTo5(now + 3 * HOUR), durationMin: 100, meetingNo: 7 } },
    // The demo asisten also takes Jaringan Komputer as praktikan (asisten often take other courses).
    { id: 'jk-e', courseId: 'jk', label: 'Kelas E', labId: 'lab-d', assistantNims: ['24060121130077'], studentNims: [...classE, DEMO_ACCOUNTS.asisten],
      anchor: { start: roundTo5(now - 5 * HOUR), durationMin: 120, meetingNo: 7, status: 'SELESAI' } },
    { id: 'pbo-e', courseId: 'pbo', label: 'Kelas E', labId: 'lab-b', assistantNims: ['24060122140012'], studentNims: classE,
      anchor: { start: today + DAY + 13 * HOUR, durationMin: 100, meetingNo: 7 } },
    { id: 'kb-e', courseId: 'kb', label: 'Kelas E', labId: 'lab-c', assistantNims: ['24060121130077', DEMO_ACCOUNTS.asisten], studentNims: classE,
      anchor: { start: today + 3 * DAY + 9 * HOUR, durationMin: 120, meetingNo: 7 } },
    { id: 'pab-f', courseId: 'pab', label: 'Kelas F', labId: 'lab-d', assistantNims: [DEMO_ACCOUNTS.asisten], studentNims: classF,
      anchor: { start: today + DAY + 8 * HOUR, durationMin: 120, meetingNo: 8 } },
  ];

  const classes: ClassGroup[] = [];
  const sessions: Session[] = [];
  const hhmm = (ms: number) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // Each course's class theme, as an asprak would pick it (shows the feature in demos and screenshots).
  const THEMES: Record<string, ClassGroup['theme']> = {
    pab: { color: 'violet', icon: 'smartphone', pattern: 'cincin' },
    bd: { color: 'mustard', icon: 'database', pattern: 'titik' },
    jk: { color: 'aqua', icon: 'network', pattern: 'garis' },
    pbo: { color: 'rose', icon: 'code', pattern: 'titik' },
    kb: { color: 'forest', icon: 'brain', pattern: 'cincin' },
  };
  for (const { anchor, ...cls } of plan) {
    classes.push({
      ...cls,
      theme: THEMES[cls.courseId],
      weekday: new Date(anchor.start).getDay(),
      startTime: hhmm(anchor.start),
      endTime: hhmm(anchor.start + anchor.durationMin * MINUTE),
    });
    for (let no = 1; no <= 12; no++) {
      const startsAt = anchor.start + (no - anchor.meetingNo) * 7 * DAY;
      const endsAt = startsAt + anchor.durationMin * MINUTE;
      let status: Session['status'] = endsAt < now ? 'SELESAI' : 'TERJADWAL';
      if (no === anchor.meetingNo && anchor.status) status = anchor.status;
      sessions.push({
        id: `${cls.id}-p${no}`,
        classId: cls.id,
        meetingNo: no,
        topic: TOPICS[cls.courseId][no - 1],
        description: DESCRIPTIONS[cls.courseId],
        labId: cls.labId,
        startsAt,
        endsAt,
        status,
        lateAfterMin: 15,
        materials: [
          { label: `Modul ${no} (PDF)`, url: `https://example.com/${cls.courseId}/modul-${no}.pdf` },
          ...(cls.courseId === 'pab' ? [{ label: 'Starter project', url: 'https://github.com/' }] : []),
        ],
        openedAt: status !== 'TERJADWAL' ? startsAt - 5 * MINUTE : undefined,
        closedAt: status === 'SELESAI' ? endsAt : undefined,
      });
    }
  }

  // A schedule change the student should notice.
  // Class resources (placeholders until asisten paste their real links).
  for (const cls of classes) {
    cls.links = [
      { label: 'Grup WhatsApp kelas', url: 'https://chat.whatsapp.com/' },
      { label: 'Folder modul (Drive)', url: 'https://drive.google.com/' },
    ];
  }

  const kbNext = sessions.find((s) => s.id === 'kb-e-p7');
  if (kbNext) {
    kbNext.startsAt += HOUR;
    kbNext.endsAt += HOUR;
    kbNext.changeNote = 'Jadwal mundur 1 jam karena lab dipakai ujian.';
  }

  const attendance: Attendance[] = [];
  const me = DEMO_ACCOUNTS.praktikan;
  for (const session of sessions) {
    if (session.status !== 'SELESAI') continue;
    const cls = classes.find((c) => c.id === session.classId)!;
    for (const nim of cls.studentNims) {
      const r = rand();
      let status: AttendanceStatus = r < 0.8 ? 'HADIR' : r < 0.88 ? 'TERLAMBAT' : r < 0.93 ? 'IZIN' : 'ALPHA';
      if (nim === me) status = session.id === 'bd-e-p3' ? 'IZIN' : session.id === 'pbo-e-p2' ? 'ALPHA' : session.id === 'jk-e-p5' ? 'TERLAMBAT' : 'HADIR';
      const late = status === 'TERLAMBAT';
      attendance.push({
        id: `${session.id}__${nim}`,
        sessionId: session.id,
        nim,
        status,
        method: status === 'IZIN' || status === 'ALPHA' ? 'MANUAL' : rand() > 0.5 ? 'QR' : 'GEO',
        checkedInAt: session.startsAt + (late ? 18 + Math.floor(rand() * 20) : Math.floor(rand() * 12)) * MINUTE,
        distanceM: status === 'HADIR' || late ? Math.round(4 + rand() * 28) : undefined,
        accuracyM: status === 'HADIR' || late ? Math.round(6 + rand() * 14) : undefined,
      });
    }
  }

  // Live session: most of the class is already in.
  const live = sessions.find((s) => s.status === 'DIBUKA')!;
  classE.slice(1, 17).forEach((nim, i) => {
    const late = i > 12;
    attendance.push({
      id: `${live.id}__${nim}`,
      sessionId: live.id,
      nim,
      status: late ? 'TERLAMBAT' : 'HADIR',
      method: i % 3 === 0 ? 'GEO' : 'QR',
      checkedInAt: live.startsAt - 6 * MINUTE + i * 90_000,
      distanceM: Math.round(3 + rand() * 30),
      accuracyM: Math.round(5 + rand() * 12),
    });
  });

  const attempts: CheckInAttempt[] = [
    { id: 'att-1', sessionId: live.id, nim: classE[18], at: now - 9 * MINUTE, ok: false, method: 'GEO', failure: 'OUT_OF_RADIUS', distanceM: 186, accuracyM: 12 },
    { id: 'att-2', sessionId: live.id, nim: classE[21], at: now - 6 * MINUTE, ok: false, method: 'GEO', failure: 'MOCK_LOCATION', accuracyM: 3 },
    { id: 'att-3', sessionId: live.id, nim: classE[18], at: now - 4 * MINUTE, ok: false, method: 'GEO', failure: 'LOW_ACCURACY', distanceM: 42, accuracyM: 71 },
  ];

  // Sentiment values are what the local model (src/lib/sentiment) returns for these reasons.
  const leaves: LeaveRequest[] = [
    { id: `bd-e-p3__${me}`, sessionId: 'bd-e-p3', nim: me, category: 'Sakit', reason: 'Demam tinggi sejak malam, sudah periksa ke klinik kampus. Surat keterangan dokter terlampir.', sentiment: 'netral', attachmentName: 'surat-dokter.pdf', submittedAt: sessions.find((s) => s.id === 'bd-e-p3')!.startsAt - 6 * HOUR, decision: 'approved', reviewedBy: '24060122140012', reviewedAt: sessions.find((s) => s.id === 'bd-e-p3')!.startsAt - 2 * HOUR, reviewNote: 'Semoga cepat sembuh. Kerjakan modul 3 secara mandiri.' },
    { id: `pbo-e-p7__${me}`, sessionId: 'pbo-e-p7', nim: me, category: 'Akademik', reason: 'Mewakili jurusan di lomba GEMASTIK tingkat nasional pada hari yang sama.', sentiment: 'negatif', attachmentName: 'surat-tugas.pdf', submittedAt: now - 20 * HOUR, decision: 'pending' },
    { id: `pab-e-p9__${classE[5]}`, sessionId: 'pab-e-p9', nim: classE[5], category: 'Keluarga', reason: 'Menghadiri pernikahan kakak di luar kota.', sentiment: 'positif', submittedAt: now - 3 * HOUR, decision: 'pending' },
    { id: `pab-e-p8__${classE[19]}`, sessionId: 'pab-e-p8', nim: classE[19], category: 'Sakit', reason: 'Sakit perut dan muntah sejak pagi, tidak kuat berangkat.', sentiment: 'netral', attachmentName: 'foto-resep.jpg', submittedAt: now - 2 * HOUR, decision: 'pending' },
    { id: `pab-f-p8__${classF[3]}`, sessionId: 'pab-f-p8', nim: classF[3], category: 'Akademik', reason: 'Ikut kegiatan BEM: kunjungan industri ke Jakarta.', sentiment: 'netral', submittedAt: now - 26 * HOUR, decision: 'pending' },
    { id: `pab-e-p6__${classE[7]}`, sessionId: 'pab-e-p6', nim: classE[7], category: 'Lainnya', reason: 'Bangun kesiangan.', sentiment: 'tidak_terbaca', submittedAt: sessions.find((s) => s.id === 'pab-e-p6')!.startsAt + 10 * MINUTE, decision: 'rejected', reviewedBy: DEMO_ACCOUNTS.asisten, reviewedAt: sessions.find((s) => s.id === 'pab-e-p6')!.startsAt + 2 * HOUR, reviewNote: 'Alasan tidak memenuhi ketentuan izin.' },
  ];

  const notifications: AppNotification[] = [
    { id: 'n-1', nim: me, type: 'SESSION_OPENED', title: 'Sesi dibuka · Pemrograman Aplikasi Bergerak', body: 'Pertemuan 8: Lokasi, Geofence & Maps di Lab Informatika B. Presensi sekarang.', createdAt: live.openedAt ?? now - 30 * MINUTE, href: `/presensi/${live.id}` },
    { id: 'n-2', nim: me, type: 'SCHEDULE_CHANGED', title: 'Jadwal berubah · Kecerdasan Buatan', body: 'Pertemuan 7 mundur 1 jam karena lab dipakai ujian.', createdAt: now - 18 * HOUR, href: '/sesi/kb-e-p7' },
    { id: 'n-3', nim: me, type: 'REMINDER', title: 'Pengingat · Basis Data', body: 'Pertemuan 7 dimulai 3 jam lagi di Lab Informatika C.', createdAt: now - 10 * MINUTE, href: '/sesi/bd-e-p7' },
    { id: 'n-4', nim: me, type: 'LEAVE_APPROVED', title: 'Izin disetujui · Basis Data', body: 'Izin sakit untuk pertemuan 3 disetujui oleh Fajar Ramadhan.', createdAt: now - 30 * DAY, readAt: now - 29 * DAY, href: `/izin/bd-e-p3__${me}` },
    { id: 'n-5', nim: DEMO_ACCOUNTS.asisten, type: 'LEAVE_SUBMITTED', title: 'Izin baru · Pemrograman Aplikasi Bergerak', body: `${STUDENT_NAMES[19]} mengajukan izin sakit untuk pertemuan 8.`, createdAt: now - 2 * HOUR, href: `/izin/pab-e-p8__${classE[19]}` },
    { id: 'n-6', nim: DEMO_ACCOUNTS.asisten, type: 'LEAVE_SUBMITTED', title: 'Izin baru · Pemrograman Aplikasi Bergerak', body: `${STUDENT_NAMES[5]} mengajukan izin keluarga untuk pertemuan 9.`, createdAt: now - 3 * HOUR, href: `/izin/pab-e-p9__${classE[5]}` },
    { id: 'n-7', nim: DEMO_ACCOUNTS.admin, type: 'SYSTEM', title: 'Permintaan akses asisten', body: 'Galih Ramadhan meminta akses asisten untuk Jaringan Komputer.', createdAt: now - 5 * HOUR, href: '/admin' },
  ];

  // Grade book: three weighted items per class. The last one is not graded yet for most classes.
  const assignments: Assignment[] = [];
  const grades: Grades = {};
  for (const cls of classes) {
    // PAB Kelas E also has the quiz of the live meeting as a graded item.
    const items: [string, number][] = cls.id === 'pab-e'
      ? [['Tugas pendahuluan', 20], ['Laporan praktikum', 30], ['Responsi', 40]]
      : [['Tugas pendahuluan', 20], ['Laporan praktikum', 40], ['Responsi', 40]];
    items.forEach(([title, weight], i) => {
      const a: Assignment = { id: `${cls.id}-t${i + 1}`, classId: cls.id, title, weight, maxScore: 100, createdAt: now - (30 - i * 10) * DAY };
      assignments.push(a);
      if (i === 2 && cls.id !== 'jk-e') return;
      for (const nim of cls.studentNims) {
        if (rand() < 0.05) continue;
        grades[`${a.id}__${nim}`] = Math.round(62 + rand() * 36);
      }
    });
  }

  // Quiz in the live meeting of PAB Kelas E, open now, linked to the grade book.
  const quizAssignment: Assignment = { id: 'pab-e-kuis8', classId: 'pab-e', title: 'Kuis P8', weight: 10, maxScore: 100, createdAt: live.startsAt };
  assignments.push(quizAssignment);
  const quiz: Quiz = {
    id: 'kuis-pab-e-p8',
    sessionId: live.id,
    classId: 'pab-e',
    title: 'Kuis Lokasi & Geofence',
    durationMin: 20,
    maxWarnings: 3,
    shuffle: true,
    requireAttendance: true,
    assignmentId: quizAssignment.id,
    status: 'DIBUKA',
    createdBy: DEMO_ACCOUNTS.asisten,
    createdAt: live.startsAt - DAY,
    openedAt: now - 14 * MINUTE,
    questions: [
      { id: 'q1', type: 'PILGAN', points: 20, prompt: 'Modul Expo yang dipakai untuk membaca posisi GPS perangkat adalah…', options: ['expo-location', 'expo-sensors', 'expo-maps', 'expo-device'], correct: 0 },
      { id: 'q2', type: 'PILGAN', points: 20, prompt: 'Jika akurasi GPS 60 m sedangkan radius lab 45 m, presensi sebaiknya…', options: ['Diterima, karena posisi tetap di dalam radius', 'Ditolak dan diminta mencoba lagi atau memakai QR', 'Diterima dengan status terlambat', 'Dicatat sebagai alpha'], correct: 1 },
      { id: 'q3', type: 'PILGAN', points: 20, prompt: 'Rumus untuk menghitung jarak dua titik koordinat di permukaan bumi adalah…', options: ['Pythagoras', 'Haversine', 'Dijkstra', 'Euclid 3D'], correct: 1 },
      { id: 'q4', type: 'ISIAN', points: 20, prompt: 'Sebutkan izin Android yang dibutuhkan untuk lokasi presisi.', options: [], answerKey: 'ACCESS_FINE_LOCATION|android.permission.ACCESS_FINE_LOCATION' },
      { id: 'q5', type: 'ISIAN', points: 20, prompt: 'Jelaskan singkat mengapa presensi tidak cukup hanya dengan GPS.', options: [] },
    ],
  };
  const ids = quiz.questions.map((q) => q.id);
  const opened = quiz.openedAt!;
  const quizAttempts: QuizAttempt[] = [
    { nim: classE[1], status: 'DIKUMPULKAN', answers: { q1: 0, q2: 1, q3: 1, q4: 'ACCESS_FINE_LOCATION', q5: 'GPS bisa dipalsukan dan akurasinya turun di dalam gedung.' }, violations: [], done: 9 },
    { nim: classE[2], status: 'DIKUMPULKAN', answers: { q1: 0, q2: 0, q3: 1, q4: 'fine location', q5: 'Karena bisa fake GPS.' }, violations: [{ kind: 'KELUAR_APLIKASI', min: 3 }], done: 11 },
    { nim: classE[3], status: 'MENGERJAKAN', answers: { q1: 0, q2: 1 }, violations: [{ kind: 'KELUAR_APLIKASI', min: 4 }, { kind: 'SCREENSHOT', min: 6 }] },
    { nim: classE[4], status: 'MENGERJAKAN', answers: { q1: 2 }, violations: [] },
    { nim: classE[6], status: 'DIKELUARKAN', answers: { q1: 0, q2: 1, q3: 0 }, violations: [{ kind: 'KELUAR_APLIKASI', min: 2 }, { kind: 'KELUAR_APLIKASI', min: 3 }, { kind: 'SCREENSHOT', min: 5 }, { kind: 'KELUAR_APLIKASI', min: 7 }], done: 7 },
  ].map((a, i) => ({
    id: `${quiz.id}__${a.nim}`,
    quizId: quiz.id,
    nim: a.nim,
    startedAt: opened + i * MINUTE,
    deadline: opened + i * MINUTE + quiz.durationMin * MINUTE,
    order: ids,
    answers: a.answers as Record<string, number | string>,
    violations: a.violations.map((v) => ({ at: opened + (i + v.min) * MINUTE, kind: v.kind as 'KELUAR_APLIKASI' | 'SCREENSHOT' })),
    allowance: 0,
    status: a.status as QuizAttempt['status'],
    submittedAt: a.done ? opened + (i + a.done) * MINUTE : undefined,
    manual: {},
  }));

  // Audit history consistent with the records above (reviews, an override, grade edits, lab update).
  const overridden = attendance.find((a) => a.id === `pab-e-p7__${classE[3]}`);
  const overriddenFrom = overridden?.status ?? 'ALPHA';
  if (overridden) {
    overridden.status = 'IZIN';
    overridden.method = 'MANUAL';
    overridden.note = 'Surat sakit menyusul';
    overridden.overriddenBy = DEMO_ACCOUNTS.asisten;
  }
  const revised = `pab-e-t2__${classE[1]}`;
  grades[revised] = 85;
  const nameOf = (nim: string) => users.find((u) => u.nim === nim)?.name ?? nim;
  const drafts: AuditDraft[] = [
    { at: now - 32 * DAY, actor: DEMO_ACCOUNTS.admin, actorRole: 'SUPERADMIN', kind: 'KELAS', classId: 'pab-e', target: 'Pemrograman Aplikasi Bergerak · Kelas E', summary: 'Membuat kelas dengan 12 pertemuan', changes: [{ label: 'Asisten', to: nameOf(DEMO_ACCOUNTS.asisten) }, { label: 'Praktikan', to: `${classE.length} orang` }] },
    { at: sessions.find((s) => s.id === 'bd-e-p3')!.startsAt - 2 * HOUR, actor: '24060122140012', actorRole: 'ASISTEN', kind: 'IZIN', classId: 'bd-e', target: `${nameOf(me)} · Pertemuan 3`, summary: 'Menyetujui izin sakit', changes: [{ label: 'Keputusan', from: 'Menunggu', to: 'Disetujui' }] },
    { at: sessions.find((s) => s.id === 'pab-e-p6')!.startsAt + 2 * HOUR, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'IZIN', classId: 'pab-e', target: `${nameOf(classE[7])} · Pertemuan 6`, summary: 'Menolak izin', changes: [{ label: 'Keputusan', from: 'Menunggu', to: 'Ditolak' }], reason: 'Alasan tidak memenuhi ketentuan izin.' },
    { at: now - 9 * DAY, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'NILAI', classId: 'pab-e', target: 'Laporan praktikum', summary: `Mengisi ${classE.length} nilai`, changes: [{ label: 'Laporan praktikum', from: 'kosong', to: `${classE.length} nilai` }] },
    { at: now - 6 * DAY, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'PRESENSI', classId: 'pab-e', target: `${nameOf(classE[3])} · Pertemuan 7`, summary: 'Mengubah status presensi', changes: [{ label: 'Status', from: overriddenFrom, to: 'IZIN' }], reason: 'Surat sakit menyusul' },
    { at: now - 2 * DAY, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'NILAI', classId: 'pab-e', target: `${nameOf(classE[1])} · Laporan praktikum`, summary: 'Mengubah nilai', changes: [{ label: 'Laporan praktikum', from: '78', to: '85' }], reason: 'Revisi laporan diterima' },
    { at: now - 1 * DAY, actor: DEMO_ACCOUNTS.admin, actorRole: 'SUPERADMIN', kind: 'LAB', target: 'Lab Informatika B, C, D', summary: 'Memperbarui koordinat ke patokan Gedung E', changes: [{ label: 'Titik', to: `${GEDUNG_E.lat.toFixed(5)}, ${GEDUNG_E.lng.toFixed(5)}` }], reason: 'Koordinat presisi per ruangan belum tersedia.' },
    { at: quiz.createdAt, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'KUIS', classId: 'pab-e', target: quiz.title, summary: 'Membuat kuis 5 soal', changes: [{ label: 'Masuk penilaian', to: 'Kuis P8 · 10%' }] },
    { at: opened, actor: DEMO_ACCOUNTS.asisten, actorRole: 'ASISTEN', kind: 'KUIS', classId: 'pab-e', target: quiz.title, summary: 'Membuka kuis', changes: [{ label: 'Status', from: 'Draft', to: 'Dibuka' }] },
  ];
  // A couple of asisten notes so both sides of the feature show up in the demo.
  const p8 = sessions.find((x) => x.classId === 'pab-e' && x.meetingNo === 7);
  const notes: StudentNote[] = [
    {
      id: 'note-1',
      classId: 'pab-e',
      sessionId: p8?.id,
      nim: DEMO_ACCOUNTS.praktikan,
      authorNim: DEMO_ACCOUNTS.asisten,
      body: 'Laporan P7 sudah rapi. Nilai belum maksimal karena analisis hasil pengujian masih pendek; tambahkan perbandingan akurasi GPS indoor vs outdoor.',
      visibility: 'PRAKTIKAN',
      createdAt: (p8?.endsAt ?? Date.now()) + 2 * 3600_000,
    },
    {
      id: 'note-2',
      classId: 'pab-e',
      nim: DEMO_ACCOUNTS.praktikan,
      authorNim: DEMO_ACCOUNTS.asisten,
      body: 'Aktif bertanya, tapi dua kali telat lebih dari 10 menit. Sudah diingatkan.',
      visibility: 'STAF',
      createdAt: Date.now() - 86400_000,
    },
  ];
  const log = drafts.sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).reduce<AuditEntry[]>((acc, d) => appendLog(acc, d), []);

  // Lateness fines: one bill per late check-in. Older ones are mostly paid; the demo praktikan has one open.
  const fines: Fine[] = [];
  const payments: Payment[] = [];
  for (const a of attendance) {
    if (a.status !== 'TERLAMBAT') continue;
    const s = sessions.find((x) => x.id === a.sessionId)!;
    const lateMin = Math.max(0, Math.ceil((a.checkedInAt - s.startsAt) / MINUTE));
    const paid = a.nim !== me && s.status === 'SELESAI' && rand() < 0.6;
    const fine: Fine = { id: a.id, sessionId: s.id, classId: s.classId, nim: a.nim, attendanceId: a.id, amount: 5000, lateMin, createdAt: a.checkedInAt, status: paid ? 'PAID' : 'UNPAID' };
    if (paid) {
      const orderId = `DENDA-DEMO${String(fines.length).padStart(3, '0')}`;
      const at = Math.min(now - MINUTE, a.checkedInAt + Math.round((1 + rand() * 48) * HOUR));
      fine.paidAt = at;
      fine.orderId = orderId;
      payments.push({ id: orderId, fineId: a.id, sessionId: s.id, classId: s.classId, nim: a.nim, amount: 5000, status: 'SUCCESS', gatewayStatus: 'settlement', method: rand() > 0.5 ? 'qris' : 'gopay', createdAt: at - 3 * MINUTE, updatedAt: at, settledAt: at });
    }
    if (a.nim === me) {
      // An earlier attempt that expired, so the history shows a failed payment too.
      payments.push({ id: 'DENDA-DEMO-EXP', fineId: a.id, sessionId: s.id, classId: s.classId, nim: me, amount: 5000, status: 'FAILED', gatewayStatus: 'expire', method: 'bank_transfer', createdAt: a.checkedInAt + 2 * HOUR, updatedAt: a.checkedInAt + 3 * HOUR });
    }
    fines.push(fine);
  }

  return {
    version: DEMO_VERSION,
    users,
    labs,
    courses,
    classes,
    sessions,
    attendance,
    leaves,
    notifications,
    attempts,
    assignments,
    grades,
    log,
    quizzes: [quiz],
    quizAttempts,
    navPrefs: {},
    notes,
    fines,
    payments,
    ...demoReviews(sessions, attendance, classes),
    classCovers: [],
    homePrefs: {},
    // Demo mode signs QR codes with these; the Firebase seed makes random ones in sessionSecrets.
    qrSecrets: Object.fromEntries(sessions.filter((x) => x.status === 'DIBUKA').map((x) => [x.id, `demo-${x.id}-${Math.floor(rand() * 1e9).toString(16)}`])),
  };
}
