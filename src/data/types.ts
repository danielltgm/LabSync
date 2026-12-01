import type { LeaveCategory } from '@/firebase/ai-classifier';
import type { Sentiment } from '@/lib/sentiment';

// Domain model for the Sprint 3 UI. Identity is keyed by NIM (PM feedback: "uid pake nim").
// Timestamps are epoch milliseconds so the same shapes work for demo state and Firestore Timestamps.

export type Role = 'PRAKTIKAN' | 'ASISTEN' | 'SUPERADMIN';

export interface User {
  nim: string;
  name: string;
  email: string;
  role: Role;
  angkatan?: number;
  phone?: string;
  /** Lower-case name, kept by the server for prefix search. */
  nameLower?: string;
  /** Classes this person is in (as praktikan or asisten), kept by the server; 0 = not in any class. */
  classCount?: number;
  /** How Beranda is laid out for this account (written by the app itself, see src/data/home-layout.ts). */
  home?: HomeLayout;
}

/* ------------------------------------------------------------- beranda */

/** A block of Beranda that can be moved or hidden. The live meeting card itself is always shown. */
export type HomeBlock = 'jadwal' | 'pintasan' | 'ringkasan' | 'hari-ini' | 'berikutnya' | 'izin-masuk' | 'praktikum-kamu' | 'ulasan' | 'perhatian' | 'berlangsung';

export interface HomeLayout {
  /** Top to bottom. Blocks missing from the list keep their default place at the end. */
  order: HomeBlock[];
  hidden: HomeBlock[];
  /** Size of the next / live meeting card. */
  hero: 'besar' | 'ringkas';
  /** Shortcut keys shown in the Pintasan grid, in order (see src/data/nav.ts). */
  shortcuts: string[];
}

export interface Lab {
  id: string;
  code: string;
  name: string;
  building: string;
  floor: string;
  lat: number;
  lng: number;
  radiusM: number;
  maxAccuracyM: number;
  capacity: number;
  facilities: string[];
  /** Room photos (URIs), first one is the cover. Lets students recognise the room. */
  photos: string[];
  /** Short directions, e.g. "Naik tangga utara, pintu kedua kiri". */
  directions?: string;
  updatedBy?: string;
  updatedAt?: number;
}

/** A practicum subject, e.g. "Pemrograman Mobile". */
export interface Course {
  id: string;
  code: string;
  name: string;
  semester: string;
  /**
   * Practicum policy, set by the aslab. Grace period: a check-in up to this many minutes after the
   * start is on time, later is late. Overrides each meeting's own value when set.
   */
  lateAfterMin?: number;
  /** Fixed fine per late check-in, in rupiah. Unset = DEFAULT_FINE. 0 = no fines for this course. */
  fineAmount?: number;
}

/* ------------------------------------------------------------- fines */

/**
 * UNPAID: waiting for payment · PENDING: a payment was started and Midtrans hasn't settled it
 * PAID: verified by the server from Midtrans · VOID: cancelled (izin approved, status corrected).
 */
export type FineStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'VOID';

/**
 * One late-check-in fine. The id equals the attendance record's id (`${sessionId}__${nim}`), so a
 * lateness can never produce a second bill. Paying never touches the attendance record.
 */
export interface Fine {
  id: string;
  sessionId: string;
  classId: string;
  nim: string;
  /** The attendance record this bill is for (same id). */
  attendanceId: string;
  amount: number;
  /** How late, in minutes after the start of the meeting. */
  lateMin: number;
  createdAt: number;
  status: FineStatus;
  /** Last payment attempt (Midtrans order id). */
  orderId?: string;
  paidAt?: number;
  voidedAt?: number;
  voidReason?: string;
  /** Paid, then voided (izin approved or status corrected later): the lab owes the money back. */
  refundDue?: boolean;
}

/** Payment attempt status as LabSync shows it (mapped from Midtrans transaction_status). */
export type PaymentStatus = 'PENDING' | 'SUCCESS' | 'FAILED';

/** One payment attempt for a fine (Midtrans order). Written only by the server. */
export interface Payment {
  /** Midtrans order_id. */
  id: string;
  fineId: string;
  sessionId: string;
  classId: string;
  nim: string;
  amount: number;
  /** What Midtrans actually charged: the fine plus any admin fee for the chosen method. */
  paidAmount?: number;
  status: PaymentStatus;
  /** Raw Midtrans transaction_status (settlement, pending, expire…). */
  gatewayStatus?: string;
  /** Payment type chosen on the Midtrans page (qris, gopay, bank_transfer…). */
  method?: string;
  redirectUrl?: string;
  createdAt: number;
  updatedAt: number;
  /** When Midtrans settled it. */
  settledAt?: number;
}

/** One class of a course, e.g. Pemrograman Mobile · Kelas E. */
export interface ClassGroup {
  id: string;
  courseId: string;
  label: string;
  labId: string;
  assistantNims: string[];
  studentNims: string[];
  /** 0 = Minggu … 6 = Sabtu */
  weekday: number;
  startTime: string;
  endTime: string;
  /** Class resources: WhatsApp group, Drive folder, LMS… Edited by staff, visible to members. */
  links?: Material[];
  /** Default attendance mode for new and open sessions of this class (BEBAS when unset). */
  checkInMode?: CheckInMode;
  /** Praktikan see their final grade (weighted total) once every assignment is published. */
  showFinalGrade?: boolean;
  /** Summary kept by the server, so overviews don't have to load every attendance record. */
  stats?: ClassStats;
  /** Colour, icon and pattern picked by the class's asprak. Unset = the LabSync default. */
  theme?: ClassTheme;
}

/** Keys of the curated palette, icons and patterns in src/lib/class-theme.ts. */
export type ThemeColor = 'violet' | 'coral' | 'mustard' | 'aqua' | 'sage' | 'rose' | 'forest' | 'ink';
export type ThemeIcon = 'flask' | 'code' | 'cpu' | 'database' | 'network' | 'smartphone' | 'globe' | 'brain' | 'bot' | 'terminal' | 'palette' | 'shield';
export type ThemePattern = 'cincin' | 'titik' | 'garis' | 'polos';

export interface ClassTheme {
  color: ThemeColor;
  icon: ThemeIcon;
  pattern: ThemePattern;
  /** Set when the class has a cover photo (classCovers/{classId}); changes with every new photo. */
  coverAt?: number;
}

/** Cover photo of a class, one document per class (a compact JPEG data URI). */
export interface ClassCover {
  /** Same as classId. */
  id: string;
  classId: string;
  dataUrl: string;
}

export interface ClassStats {
  /** Meetings finished / planned (cancelled ones not counted). */
  finished: number;
  total: number;
  /** Average attendance rate of the class's praktikan over finished meetings (0–100). */
  rate: number;
  /** Praktikan under 75%. */
  atRisk: number;
  /** At least one score entered. */
  graded: boolean;
  updatedAt: number;
}

/**
 * How praktikan may check in. Every mode checks location (radius, accuracy, no mock GPS).
 * BEBAS: location or QR, the praktikan picks · LOKASI: location only, no QR
 * QR: must scan the asisten's rotating QR (plus location).
 */
export type CheckInMode = 'BEBAS' | 'LOKASI' | 'QR';

export type SessionStatus = 'TERJADWAL' | 'DIBUKA' | 'SELESAI' | 'DIBATALKAN';

export interface Material {
  label: string;
  url: string;
}

/** One meeting (pertemuan) of a class. */
export interface Session {
  id: string;
  classId: string;
  meetingNo: number;
  topic: string;
  description: string;
  labId: string;
  startsAt: number;
  endsAt: number;
  status: SessionStatus;
  lateAfterMin: number;
  materials: Material[];
  openedAt?: number;
  closedAt?: number;
  /** Shown to students when the schedule changed. */
  changeNote?: string;
  /** Overrides the class's attendance mode for this meeting. */
  checkInMode?: CheckInMode;
}

export type AttendanceStatus = 'HADIR' | 'TERLAMBAT' | 'IZIN' | 'ALPHA';
export type CheckInMethod = 'GEO' | 'QR' | 'MANUAL';

export interface Attendance {
  id: string;
  sessionId: string;
  nim: string;
  status: AttendanceStatus;
  method: CheckInMethod;
  checkedInAt: number;
  distanceM?: number;
  accuracyM?: number;
  note?: string;
  overriddenBy?: string;
}

export type { LeaveCategory };
export type LeaveDecision = 'pending' | 'approved' | 'rejected';

export interface LeaveRequest {
  id: string;
  sessionId: string;
  nim: string;
  /** Set by the AI classifier after submit (Sprint 2 contract: the student can't pick it). Undefined = not classified yet. */
  category?: LeaveCategory;
  reason: string;
  attachmentName?: string;
  submittedAt: number;
  decision: LeaveDecision;
  reviewedBy?: string;
  reviewedAt?: number;
  reviewNote?: string;
  /** Tone of the reason from the on-device sentiment model (server-side), shown to staff next to the category. */
  sentiment?: Sentiment;
}

/* ------------------------------------------------------------- ulasan */

/**
 * A praktikan's review of a meeting they attended: 1–5 stars and an optional comment. Readable only by
 * its author and the aslab; the class's asprak see the anonymous ReviewSummary instead.
 */
export interface SessionReview {
  /** `${sessionId}__${nim}` (one review per meeting, editable while the window is open). */
  id: string;
  sessionId: string;
  classId: string;
  nim: string;
  rating: number;
  comment?: string;
  sentiment?: Sentiment;
  createdAt: number;
  updatedAt?: number;
}

/** Anonymous summary of a meeting's reviews for its asprak (id = sessionId). Written by the server. */
export interface ReviewSummary {
  id: string;
  sessionId: string;
  classId: string;
  count: number;
  /** Average stars, one decimal. */
  avg: number;
  /** Count per star, index 0 = 1 star. */
  dist: number[];
  sentiment: Record<Sentiment, number>;
  /** Comments without names, in a fixed order that doesn't follow who wrote first. */
  comments: { rating: number; text: string; sentiment?: Sentiment }[];
  updatedAt: number;
}

export type NotificationType =
  | 'SESSION_OPENED'
  | 'SCHEDULE_CHANGED'
  | 'LEAVE_APPROVED'
  | 'LEAVE_REJECTED'
  | 'LEAVE_SUBMITTED'
  | 'REMINDER'
  | 'GRADE_PUBLISHED'
  | 'NOTE'
  | 'FINE_CREATED'
  | 'PAYMENT_SUCCESS'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_FAILED'
  | 'REVIEW_REQUEST'
  | 'SYSTEM';

export interface AppNotification {
  id: string;
  nim: string;
  type: NotificationType;
  title: string;
  body: string;
  createdAt: number;
  readAt?: number;
  href?: string;
}

export type CheckInFailure =
  | 'SESSION_NOT_OPEN'
  | 'OUTSIDE_TIME_WINDOW'
  | 'NOT_ENROLLED'
  | 'ALREADY_CHECKED_IN'
  | 'LOCATION_UNAVAILABLE'
  | 'LOW_ACCURACY'
  | 'MOCK_LOCATION'
  | 'OUT_OF_RADIUS'
  | 'INVALID_QR'
  | 'QR_REQUIRED'
  | 'QR_DISABLED';

export interface CheckInAttempt {
  id: string;
  sessionId: string;
  nim: string;
  at: number;
  ok: boolean;
  method: CheckInMethod;
  failure?: CheckInFailure;
  distanceM?: number;
  accuracyM?: number;
}

export interface Position {
  lat: number;
  lng: number;
  accuracyM: number;
  mocked?: boolean;
  at: number;
}

/** A graded item in a class (tugas, laporan, responsi…). Optional feature for assistants. */
export interface Assignment {
  id: string;
  classId: string;
  title: string;
  /** Percent of the final grade. Weights of a class should add up to 100. */
  weight: number;
  maxScore: number;
  createdAt: number;
  /** false = draft: only staff see its scores. Unset counts as published (data from before drafts). */
  published?: boolean;
  publishedAt?: number;
}

/**
 * An asisten's note about one praktikan, for one meeting or for the whole class.
 * PRAKTIKAN: the student sees it (and is notified) · STAF: only the class's asisten and koordinator.
 */
export interface StudentNote {
  id: string;
  classId: string;
  /** Unset: about the whole class (overall evaluation). */
  sessionId?: string;
  /** Optional link to a grade item the note explains. */
  assignmentId?: string;
  nim: string;
  authorNim: string;
  body: string;
  visibility: 'PRAKTIKAN' | 'STAF';
  createdAt: number;
  updatedAt?: number;
}

/** Scores keyed by `${assignmentId}__${nim}`. */
export type Grades = Record<string, number>;

/* ---------------------------------------------------------------- audit log */

export type LogKind = 'NILAI' | 'PRESENSI' | 'IZIN' | 'PERTEMUAN' | 'ANGGOTA' | 'PERAN' | 'LAB' | 'KELAS' | 'KUIS' | 'DENDA';

/**
 * One append-only audit entry. Entries are never edited or removed; each one carries the hash of the
 * previous entry, so a changed or deleted entry breaks the chain (see verifyLog in selectors).
 * Firestore later: `auditLog` collection with create-only rules, written by the server.
 */
export interface AuditEntry {
  id: string;
  at: number;
  actor: string;
  actorRole: Role;
  kind: LogKind;
  classId?: string;
  /** Short subject, e.g. "Raka Aditya Pratama · Laporan praktikum". */
  target: string;
  summary: string;
  changes?: { label: string; from?: string; to: string }[];
  reason?: string;
  prevHash: string;
  hash: string;
}

/* --------------------------------------------------------------------- quiz */

export type QuestionType = 'PILGAN' | 'ISIAN';

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  /** PILGAN only. */
  options: string[];
  /** PILGAN: index of the correct option. */
  correct?: number;
  /** ISIAN: optional key for automatic grading; alternatives separated by "|". Empty = graded by the assistant. */
  answerKey?: string;
}

export type QuizStatus = 'DRAFT' | 'DIBUKA' | 'DITUTUP';

export interface Quiz {
  id: string;
  sessionId: string;
  classId: string;
  title: string;
  durationMin: number;
  /** Warnings allowed; leaving once more after the last warning submits the quiz automatically. */
  maxWarnings: number;
  shuffle: boolean;
  requireAttendance: boolean;
  /** Grade book column the final quiz score is written to, if linked. */
  assignmentId?: string;
  questions: QuizQuestion[];
  status: QuizStatus;
  createdBy: string;
  createdAt: number;
  openedAt?: number;
  closedAt?: number;
}

export type ViolationKind = 'KELUAR_APLIKASI' | 'JENDELA_LAIN' | 'SCREENSHOT' | 'PINDAH_TAB' | 'KELUAR_FULLSCREEN';

export interface QuizAttempt {
  /** `${quizId}__${nim}` */
  id: string;
  quizId: string;
  nim: string;
  startedAt: number;
  deadline: number;
  /** Question order shown to this student. */
  order: string[];
  answers: Record<string, number | string>;
  violations: { at: number; kind: ViolationKind }[];
  /** Extra chances given by the assistant after a kick-out. */
  allowance: number;
  status: 'MENGERJAKAN' | 'DIKUMPULKAN' | 'DIKELUARKAN';
  submittedAt?: number;
  /** Assistant scores for ISIAN questions without a key, keyed by question id. */
  manual: Record<string, number>;
}

export type NavSlot = 'jadwal' | 'presensi' | 'kelas' | 'izin' | 'admin' | 'peta' | 'log' | 'dasbor';
