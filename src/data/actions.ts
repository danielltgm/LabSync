import { FEATURES } from '@/config/features';
import { classifyByKeywords, type LeaveCategory } from '@/firebase/ai-classifier';
import { CHECK_IN_MODES, checkInModeOf, CLOCK_SKEW_MS, evaluateCheckIn, openBlock, type CheckInVerdict } from '@/lib/attendance-rules';
import { cleanTheme, isCoverDataUrl, THEME_COLORS, THEME_ICONS, THEME_PATTERNS } from '@/lib/class-theme';
import { formatDate, formatTimeRange, HOUR, MINUTE } from '@/lib/format';
import { angkatanFromNim } from '@/lib/nim';
import { cleanSentiment, type Sentiment } from '@/lib/sentiment';

import { appendLog, type AuditDraft } from './audit';
import type { DemoState } from './demo-seed';
import { fineAmountOf, graceOf, lateMinutes, rupiah } from './fines';
import { cleanHomeLayout } from './home-layout';
import { attemptFor, quizScore } from './quiz';
import { REVIEW_COMMENT_MAX, reviewBlock, reviewId, summarizeReviews, type ReviewBlock } from './reviews';
import { attendanceFor, gradeKey, labDiff, leaveFor, viewSession } from './selectors';
import type {
  AppNotification,
  Assignment,
  AttendanceStatus,
  CheckInMethod,
  ClassGroup,
  ClassTheme,
  Course,
  HomeLayout,
  Lab,
  LeaveDecision,
  NavSlot,
  NotificationType,
  Position,
  Quiz,
  QuizAttempt,
  Role,
  Session,
  StudentNote,
  User,
  ViolationKind,
} from './types';

/*
 * The app's business logic, shared by the server and (for types) the client.
 * Every action is `(...args) => (draft) => result`: it mutates a draft of the app state and returns
 * a result. The server loads the documents an action needs into a draft, runs the action, then
 * writes back whatever changed (see src/server/act.ts). The UI never runs these directly; it calls
 * POST /api/act and sees the result through its Firestore subscriptions.
 */

/** A session left open this long after its end time is closed automatically. */
export const AUTO_CLOSE_MS = 15 * MINUTE;

/** A rule an action refuses. The message is an error code the server returns as a 400 (see ERROR_TEXT in store.tsx). */
export class ActionError extends Error {}

/** Meetings and classes can't start in the past (a little leeway for the phone's clock). */
const assertNotPast = (startsAt: number, code: 'session_in_past' | 'class_in_past') => {
  if (startsAt < Date.now() - CLOCK_SKEW_MS) throw new ActionError(code);
};

const modeLabel = (m: string) => CHECK_IN_MODES.find((x) => x.value === m)?.label ?? m;

/** One row of a koordinator import. `classIds`: classes to enrol (praktikan) or assign (asisten) to. */
export interface ImportRow {
  nim: string;
  name: string;
  email?: string;
  role: 'PRAKTIKAN' | 'ASISTEN';
  angkatan?: number;
  classIds?: string[];
}
export interface ImportResult {
  created: string[];
  updated: string[];
  skipped: string[];
  enrolled: number;
  assigned: number;
  /** Praktikan taken out of another class of the same course (import with `move`). */
  moved: number;
}

export interface QuizInput {
  id?: string;
  sessionId: string;
  title: string;
  durationMin: number;
  maxWarnings: number;
  shuffle: boolean;
  requireAttendance: boolean;
  questions: Quiz['questions'];
  /** Weight in the grade book, or null to keep the quiz out of it. */
  gradeWeight: number | null;
}

export interface NewClassInput {
  /** Existing course, or a new one when `newCourse` is set. */
  courseId?: string;
  newCourse?: { name: string; code: string };
  label: string;
  labId: string;
  /** Start of the day of the first meeting. Its weekday becomes the class's weekday. */
  firstDay: number;
  startTime: string;
  durationMin: number;
  meetings: number;
  assistantNims: string[];
  studentNims: string[];
}

/** One class of a bulk insert ("buat beberapa laboratorium sekaligus" for one course). */
export interface NewClassRow {
  label: string;
  labId: string;
  /** Start of the day of the first meeting. */
  firstDay: number;
  startTime: string;
  durationMin: number;
  meetings: number;
}

/** Signatures of every action as the UI sees them (results arrive asynchronously from the server). */
export interface ActionSignatures {
  checkIn: (input: { sessionId: string; method: CheckInMethod; position?: Position | null; qrToken?: string }) => CheckInVerdict;
  openSession: (sessionId: string) => number;
  closeSession: (sessionId: string) => void;
  /** Closes a session still open 15 min after its end time. Any class member may trigger it; false when not due. */
  expireSession: (sessionId: string) => boolean;
  updateSession: (sessionId: string, patch: Partial<Pick<Session, 'topic' | 'description' | 'startsAt' | 'endsAt' | 'labId' | 'lateAfterMin' | 'materials' | 'status' | 'checkInMode'>>, changeNote?: string) => number;
  createSessions: (input: { classId: string; topic: string; description: string; startsAt: number; durationMin: number; labId: string; repeatWeeks: number; materials?: Session['materials'] }) => string[];
  /** `sentiment`: the tone of `reason`, read on the phone (Android/iOS). Web leaves it out and the server reads it. */
  submitLeave: (input: { sessionId: string; reason: string; attachmentName?: string; sentiment?: Sentiment }) => string;
  reviewLeave: (leaveId: string, decision: Exclude<LeaveDecision, 'pending'>, note?: string) => void;
  overrideAttendance: (sessionId: string, nim: string, status: AttendanceStatus | null, note?: string) => void;
  setNavSlots: (slots: NavSlot[] | null) => void;
  /** Own Beranda layout (null = back to the default). */
  setHomeLayout: (layout: HomeLayout | null) => void;
  /** Praktikan who attended: rate a finished meeting (again, while the window is open). */
  submitReview: (input: { sessionId: string; rating: number; comment?: string; sentiment?: Sentiment }) => { ok: true; id: string } | { ok: false; reason: ReviewBlock | 'TIDAK_VALID' };
  /**
   * Asprak (or aslab): colour, icon and pattern of a class; null theme = back to the default.
   * cover: a new photo (data URI), null to remove it, undefined to keep it.
   */
  setClassTheme: (classId: string, theme: Omit<ClassTheme, 'coverAt'> | null, cover?: string | null) => void;
  setClassLinks: (classId: string, links: Session['materials']) => void;
  /** Class-wide options: default attendance mode, final grade visibility. */
  setClassSettings: (classId: string, patch: Partial<Pick<ClassGroup, 'checkInMode' | 'showFinalGrade'>>) => void;
  saveQuiz: (input: QuizInput) => string;
  deleteQuiz: (quizId: string) => void;
  setQuizStatus: (quizId: string, status: 'DIBUKA' | 'DITUTUP') => void;
  startQuiz: (quizId: string) => { ok: true } | { ok: false; reason: 'TUTUP' | 'BELUM_PRESENSI' | 'SELESAI' };
  answerQuiz: (quizId: string, questionId: string, value: number | string) => void;
  reportViolation: (quizId: string, kind: ViolationKind) => { left: number; kicked: boolean };
  submitQuiz: (quizId: string, cause: 'manual' | 'waktu') => void;
  allowReentry: (attemptId: string, reason?: string) => void;
  gradeAnswer: (attemptId: string, questionId: string, score: number) => void;
  saveLab: (lab: Lab) => void;
  deleteLab: (labId: string) => void;
  setRole: (nim: string, role: Role) => void;
  addUser: (user: User) => void;
  /**
   * Koordinator bulk add: creates or updates accounts and enrols them (praktikan) or assigns them
   * (asisten) to classes. One audit entry per call. Existing accounts are skipped unless `update`.
   */
  importUsers: (rows: ImportRow[], options: { update: boolean; move?: boolean }) => ImportResult;
  /** Koordinator: name / angkatan / phone corrections. */
  updateUser: (nim: string, patch: Partial<Pick<User, 'name' | 'angkatan' | 'phone'>>) => void;
  setClassAssistant: (classId: string, nim: string, assigned: boolean) => void;
  /** Replaces a class's asisten list in one audited change. */
  setClassAssistants: (classId: string, nims: string[]) => void;
  /** Replaces the classes one asisten is assigned to, in one audited change. */
  setAssistantClasses: (nim: string, classIds: string[]) => void;
  createClass: (input: NewClassInput) => string;
  /** Aslab bulk insert: several classes of one course at once. Returns their ids. */
  createClasses: (courseId: string, rows: NewClassRow[]) => string[];
  /** Aslab: practicum policy of a course (grace period, fine per lateness). */
  setCoursePolicy: (courseId: string, patch: Partial<Pick<Course, 'lateAfterMin' | 'fineAmount'>>) => void;
  /** Aslab: moves a praktikan to another class of the same course (records stay with the old class). */
  moveStudent: (nim: string, fromClassId: string, toClassId: string) => boolean;
  /** Aslab: moves an asprak from one class to another. */
  moveAssistant: (nim: string, fromClassId: string, toClassId: string) => boolean;
  addAssignment: (input: Pick<Assignment, 'classId' | 'title' | 'weight'>) => string;
  /** `published: true` shows the scores to praktikan and notifies them; false hides them again. */
  updateAssignment: (id: string, patch: Partial<Pick<Assignment, 'title' | 'weight' | 'published'>>) => void;
  /** Adds (no id) or edits a note about a praktikan. Returns its id. */
  saveNote: (input: Pick<StudentNote, 'classId' | 'nim' | 'body' | 'visibility'> & { id?: string; sessionId?: string; assignmentId?: string }) => string;
  deleteNote: (id: string) => void;
  deleteAssignment: (id: string) => void;
  /** Writes several scores as one audited change. `reason` is required by the UI when an existing score changes. */
  setGrades: (changes: { assignmentId: string; nim: string; score: number | null }[], reason?: string) => void;
  enroll: (classId: string, nims: string[]) => number;
  unenroll: (classId: string, nim: string) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
}

export interface ActionContext {
  /** NIM of the signed-in user performing the action. */
  nim: string;
  /** Unique id generator (server: time + random). */
  id: (prefix: string) => string;
  /** Random secret for QR signing. */
  secret: () => string;
  /** Tone of a free text, for clients that didn't send one (web). Server only; unset in demo mode. */
  sentiment?: (text: string) => Sentiment | undefined;
}

export function createActions(ctx: ActionContext) {
  const nimRef = { current: ctx.nim as string | null };
  const uid = ctx.id;
  let cur: DemoState | null = null;
  /** Binds the draft for the helpers below, then runs the action body. */
  const run =
    <T,>(fn: (draft: DemoState) => T) =>
    (draft: DemoState): T => {
      cur = draft;
      return fn(draft);
    };
  const actor = () => cur?.users.find((u) => u.nim === nimRef.current);
  const notify = (draft: DemoState, recipients: string[], type: NotificationType, title: string, body: string, href?: string) => {
    const created: AppNotification[] = recipients.map((recipient) => ({
      id: uid('n'),
      nim: recipient,
      type,
      title,
      body,
      href,
      createdAt: Date.now(),
    }));
    draft.notifications = [...created, ...draft.notifications];
    return created.length;
  };
  const nameOf = (draft: DemoState, nim: string) => draft.users.find((u) => u.nim === nim)?.name ?? nim;
  /** Appends to the audit log as the signed-in user. */
  const record = (draft: DemoState, entry: Omit<AuditDraft, 'actor' | 'actorRole'>) => {
    const who = draft.users.find((u) => u.nim === nimRef.current);
    if (!who) return;
    draft.log = appendLog(draft.log, { ...entry, actor: who.nim, actorRole: who.role });
  };
  const sessionTarget = (draft: DemoState, session: Session) => {
    const v = viewSession(draft, session);
    return `${v.course.name} ${v.cls.label} · Pertemuan ${session.meetingNo}`;
  };
  const DECISION = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' } as const;
  /** Ends an open session: everyone without a record becomes alpha (or izin with an approved leave). */
  const finishSession = (draft: DemoState, session: Session, auto: boolean) => {
    const sessionId = session.id;
    session.status = 'SELESAI';
    session.closedAt = Date.now();
    const cls = draft.classes.find((c) => c.id === session.classId)!;
    const missing = cls.studentNims.filter((n) => !attendanceFor(draft, sessionId, n));
    record(draft, {
      kind: 'PERTEMUAN',
      classId: session.classId,
      target: sessionTarget(draft, session),
      summary: auto ? 'Sesi ditutup otomatis' : 'Menutup sesi presensi',
      changes: [{ label: 'Status', from: 'Dibuka', to: 'Selesai' }, ...(missing.length ? [{ label: 'Tanpa presensi', to: `${missing.length} praktikan jadi alpha/izin` }] : [])],
      reason: auto ? `Lewat ${AUTO_CLOSE_MS / MINUTE} menit dari jam selesai dan belum ditutup asisten` : undefined,
    });
    // Everyone who came may review the meeting for a few days (anonymous for the asprak).
    const present = draft.attendance.filter((a) => a.sessionId === sessionId && (a.status === 'HADIR' || a.status === 'TERLAMBAT')).map((a) => a.nim);
    if (FEATURES.reviews && present.length) {
      const course = draft.courses.find((c) => c.id === cls.courseId);
      notify(draft, present, 'REVIEW_REQUEST', `Gimana ${course?.name ?? 'praktikum'} P${session.meetingNo}?`,
        'Pilih wajah yang paling pas dan tulis komentar singkat. Asprak hanya melihat ringkasan tanpa nama.', `/sesi/${sessionId}?ulasan=1`);
    }
    for (const student of missing) {
      const approved = leaveFor(draft, sessionId, student)?.decision === 'approved';
      draft.attendance.push({
        id: `${sessionId}__${student}`,
        sessionId,
        nim: student,
        status: approved ? 'IZIN' : 'ALPHA',
        method: 'MANUAL',
        checkedInAt: Date.now(),
        note: approved ? 'Izin disetujui' : auto ? 'Tidak presensi sampai waktu habis' : 'Tidak presensi sampai sesi ditutup',
      });
    }
  };
  /** Copies a finished, fully graded quiz attempt into the linked grade book column. */
  const syncQuizGrade = (draft: DemoState, quiz: Quiz, attempt: QuizAttempt) => {
    if (!quiz.assignmentId || attempt.status === 'MENGERJAKAN') return;
    const sc = quizScore(quiz, attempt);
    if (sc.pending === 0) draft.grades[gradeKey(quiz.assignmentId, attempt.nim)] = sc.pct;
  };
  const courseOfClass = (draft: DemoState, classId: string) => draft.courses.find((c) => c.id === draft.classes.find((k) => k.id === classId)?.courseId);
  /**
   * Bills a lateness, once: the fine's id is the attendance record's id. Approved izin is exempt.
   * A bill voided earlier (status corrected, izin) comes back instead of a second one.
   */
  const issueFine = (draft: DemoState, session: Session, student: string, at: number) => {
    const course = courseOfClass(draft, session.classId);
    const amount = fineAmountOf(course);
    if (amount <= 0) return;
    if (leaveFor(draft, session.id, student)?.decision === 'approved') return;
    const id = `${session.id}__${student}`;
    const existing = draft.fines.find((f) => f.id === id);
    const lateMin = lateMinutes(session, at);
    if (existing) {
      if (existing.status !== 'VOID' || existing.refundDue) return;
      existing.status = 'UNPAID';
      existing.lateMin = lateMin;
      delete existing.voidedAt;
      delete existing.voidReason;
    } else {
      draft.fines = [
        ...draft.fines,
        { id, sessionId: session.id, classId: session.classId, nim: student, attendanceId: id, amount, lateMin, createdAt: Date.now(), status: 'UNPAID' },
      ];
    }
    notify(draft, [student], 'FINE_CREATED', `Denda keterlambatan · ${course?.name ?? 'Praktikum'}`,
      `${rupiah(existing?.amount ?? amount)} untuk pertemuan ${session.meetingNo}, terlambat ${lateMin} menit. Bayar lewat menu Tagihan.`, `/tagihan/${id}`);
  };
  /** Cancels a lateness bill (izin approved, status corrected). Already paid: kept as paid-then-voided, refund due. */
  const voidFine = (draft: DemoState, sessionId: string, student: string, reason: string) => {
    const fine = draft.fines.find((f) => f.id === `${sessionId}__${student}`);
    if (!fine || fine.status === 'VOID') return;
    if (fine.status === 'PAID') fine.refundDue = true;
    fine.status = 'VOID';
    fine.voidedAt = Date.now();
    fine.voidReason = reason;
  };
  /** Classes are created the same way one at a time or in bulk. */
  const makeClass = (draft: DemoState, input: NewClassInput, courseId: string) => {
    const [h, m] = input.startTime.split(':').map(Number);
    const first = input.firstDay + (h * 60 + m) * MINUTE;
    assertNotPast(first, 'class_in_past');
    const end = new Date(first + input.durationMin * MINUTE);
    const id = uid(`${courseId}-kelas`);
    const course = draft.courses.find((c) => c.id === courseId);
    draft.classes.push({
      id,
      courseId,
      label: input.label,
      labId: input.labId,
      assistantNims: [...input.assistantNims],
      studentNims: [...input.studentNims],
      weekday: new Date(first).getDay(),
      startTime: input.startTime,
      endTime: `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`,
    });
    for (let i = 0; i < input.meetings; i++) {
      const start = first + i * 7 * 24 * HOUR;
      draft.sessions.push({
        id: `${id}-p${i + 1}`,
        classId: id,
        meetingNo: i + 1,
        topic: `Pertemuan ${i + 1}`,
        description: 'Topik dan keterangan diisi asisten.',
        labId: input.labId,
        startsAt: start,
        endsAt: start + input.durationMin * MINUTE,
        status: 'TERJADWAL',
        lateAfterMin: course?.lateAfterMin ?? 15,
        materials: [],
      });
    }
    return { id, first };
  };

  const actions: { [K in keyof ActionSignatures]: (...args: Parameters<ActionSignatures[K]>) => (draft: DemoState) => ReturnType<ActionSignatures[K]> } = {
      checkIn: ({ sessionId, method, position, qrToken }) =>
        run((draft) => {
          const user = actor();
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (!user || !session) return { ok: false, failure: 'SESSION_NOT_OPEN' } as CheckInVerdict;
          const cls = draft.classes.find((c) => c.id === session.classId)!;
          const lab = draft.labs.find((l) => l.id === session.labId)!;
          const verdict = evaluateCheckIn({
            session,
            lab,
            nim: user.nim,
            enrolled: cls.studentNims.includes(user.nim),
            alreadyCheckedIn: !!attendanceFor(draft, sessionId, user.nim),
            serverNow: Date.now(),
            method,
            position,
            qrToken,
            qrSecret: draft.qrSecrets[sessionId],
            mode: checkInModeOf(session, cls),
            graceMin: graceOf(session, courseOfClass(draft, session.classId)),
          });
          draft.attempts = [
            {
              id: uid('att'),
              sessionId,
              nim: user.nim,
              at: Date.now(),
              ok: verdict.ok,
              method,
              failure: verdict.ok ? undefined : verdict.failure,
              distanceM: verdict.distanceM,
              accuracyM: verdict.accuracyM,
            },
            ...draft.attempts,
          ];
          if (verdict.ok) {
            draft.attendance = [
              ...draft.attendance,
              {
                id: `${sessionId}__${user.nim}`,
                sessionId,
                nim: user.nim,
                status: verdict.status,
                method,
                checkedInAt: Date.now(),
                distanceM: verdict.distanceM ? Math.round(verdict.distanceM) : undefined,
                accuracyM: verdict.accuracyM ? Math.round(verdict.accuracyM) : undefined,
              },
            ];
            if (verdict.status === 'TERLAMBAT') issueFine(draft, session, user.nim, Date.now());
          }
          return verdict;
        }),

      openSession: (sessionId) =>
        run((draft) => {
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (!session || session.status !== 'TERJADWAL') return 0;
          // Only inside the meeting's time (server clock), never before it starts or after it ended.
          const blocked = openBlock(session, Date.now(), CLOCK_SKEW_MS);
          if (blocked) throw new ActionError(blocked === 'EARLY' ? 'session_not_started' : 'session_over');
          session.status = 'DIBUKA';
          session.openedAt = Date.now();
          // Fresh QR signing secret for this session (staff-only, see sessionSecrets).
          draft.qrSecrets = { ...draft.qrSecrets, [session.id]: ctx.secret() };
          record(draft, { kind: 'PERTEMUAN', classId: session.classId, target: sessionTarget(draft, session), summary: 'Membuka sesi presensi', changes: [{ label: 'Status', from: 'Terjadwal', to: 'Dibuka' }] });
          const view = viewSession(draft, session);
          return notify(draft, view.cls.studentNims, 'SESSION_OPENED', `Sesi dibuka · ${view.course.name}`,
            `${view.subtitle} di ${view.lab.name}. Presensi sekarang.`, `/presensi/${session.id}`);
        }),

      closeSession: (sessionId) =>
        run((draft) => {
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (!session || session.status !== 'DIBUKA') return;
          finishSession(draft, session, false);
        }),

      expireSession: (sessionId) =>
        run((draft) => {
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (!session || session.status !== 'DIBUKA' || Date.now() < session.endsAt + AUTO_CLOSE_MS) return false;
          finishSession(draft, session, true);
          return true;
        }),

      updateSession: (sessionId, input, changeNote) =>
        run((draft) => {
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (!session) return 0;
          // The grace period is practicum policy: only the aslab changes it.
          const { lateAfterMin, ...rest } = input;
          const patch: typeof input = actor()?.role === 'SUPERADMIN' && lateAfterMin !== undefined ? { ...rest, lateAfterMin } : rest;
          // Moving a meeting: only to a time that hasn't passed.
          if (patch.startsAt !== undefined && patch.startsAt !== session.startsAt) assertNotPast(patch.startsAt, 'session_in_past');
          const scheduleChanged =
            (patch.startsAt !== undefined && patch.startsAt !== session.startsAt) ||
            (patch.endsAt !== undefined && patch.endsAt !== session.endsAt) ||
            (patch.labId !== undefined && patch.labId !== session.labId) ||
            patch.status === 'DIBATALKAN';
          const labName = (id: string) => draft.labs.find((l) => l.id === id)?.name ?? id;
          const diff: { label: string; from?: string; to: string }[] = [];
          if (patch.topic !== undefined && patch.topic !== session.topic) diff.push({ label: 'Topik', from: session.topic, to: patch.topic });
          if (patch.description !== undefined && patch.description !== session.description) diff.push({ label: 'Keterangan', to: 'diubah' });
          if ((patch.startsAt ?? session.startsAt) !== session.startsAt || (patch.endsAt ?? session.endsAt) !== session.endsAt)
            diff.push({ label: 'Waktu', from: `${formatDate(session.startsAt, { weekday: true })} ${formatTimeRange(session.startsAt, session.endsAt)}`,
              to: `${formatDate(patch.startsAt ?? session.startsAt, { weekday: true })} ${formatTimeRange(patch.startsAt ?? session.startsAt, patch.endsAt ?? session.endsAt)}` });
          if (patch.labId !== undefined && patch.labId !== session.labId) diff.push({ label: 'Lab', from: labName(session.labId), to: labName(patch.labId) });
          if (patch.lateAfterMin !== undefined && patch.lateAfterMin !== session.lateAfterMin) diff.push({ label: 'Terlambat setelah', from: `${session.lateAfterMin} mnt`, to: `${patch.lateAfterMin} mnt` });
          if (patch.materials !== undefined && JSON.stringify(patch.materials) !== JSON.stringify(session.materials)) diff.push({ label: 'Materi', from: `${session.materials.length} tautan`, to: `${patch.materials.length} tautan` });
          if (patch.status !== undefined && patch.status !== session.status) diff.push({ label: 'Status', from: session.status, to: patch.status });
          if (patch.checkInMode !== undefined && patch.checkInMode !== checkInModeOf(session, draft.classes.find((c) => c.id === session.classId)))
            diff.push({ label: 'Mode presensi', from: modeLabel(checkInModeOf(session, draft.classes.find((c) => c.id === session.classId))), to: modeLabel(patch.checkInMode) });
          if (diff.length) {
            record(draft, { kind: 'PERTEMUAN', classId: session.classId, target: sessionTarget(draft, session),
              summary: patch.status === 'DIBATALKAN' ? 'Membatalkan pertemuan' : 'Mengubah pertemuan', changes: diff, reason: changeNote || undefined });
          }
          Object.assign(session, patch);
          if (!scheduleChanged) return 0;
          session.changeNote = changeNote || 'Jadwal diperbarui oleh asisten.';
          const view = viewSession(draft, session);
          const when = `${formatDate(session.startsAt, { weekday: true })}, ${formatTimeRange(session.startsAt, session.endsAt)}`;
          const body = session.status === 'DIBATALKAN'
            ? `Pertemuan ${session.meetingNo} dibatalkan. ${session.changeNote}`
            : `Pertemuan ${session.meetingNo} jadi ${when} di ${view.lab.name}. ${session.changeNote}`;
          return notify(draft, view.cls.studentNims, 'SCHEDULE_CHANGED', `Jadwal berubah · ${view.course.name}`, body, `/sesi/${session.id}`);
        }),

      createSessions: ({ classId, topic, description, startsAt, durationMin, labId, repeatWeeks, materials }) =>
        run((draft) => {
          // New meetings are the aslab's call; asprak move the ones they have (updateSession).
          if (actor()?.role !== 'SUPERADMIN') throw new ActionError('aslab_only_session');
          assertNotPast(startsAt, 'session_in_past');
          const existing = draft.sessions.filter((s) => s.classId === classId);
          const startNo = existing.reduce((max, s) => Math.max(max, s.meetingNo), 0) + 1;
          const grace = courseOfClass(draft, classId)?.lateAfterMin ?? 15;
          const count = Math.max(1, repeatWeeks);
          const ids: string[] = [];
          for (let i = 0; i < count; i++) {
            const start = startsAt + i * 7 * 24 * HOUR;
            const id = uid(`${classId}-p${startNo + i}`);
            ids.push(id);
            draft.sessions.push({
              id,
              classId,
              meetingNo: startNo + i,
              topic: count > 1 ? `${topic} ${i + 1}` : topic,
              description,
              labId,
              startsAt: start,
              endsAt: start + durationMin * MINUTE,
              status: 'TERJADWAL',
              lateAfterMin: grace,
              materials: materials ?? [],
            });
          }
          const cls = draft.classes.find((c) => c.id === classId);
          const course = draft.courses.find((c) => c.id === cls?.courseId);
          record(draft, { kind: 'PERTEMUAN', classId, target: `${course?.name ?? ''} ${cls?.label ?? ''}`.trim(),
            summary: count > 1 ? `Menambah ${count} pertemuan` : `Menambah pertemuan ${startNo}`, changes: [{ label: 'Topik', to: topic }, { label: 'Mulai', to: formatDate(startsAt, { weekday: true }) }] });
          return ids;
        }),

      submitLeave: ({ sessionId, reason, attachmentName, sentiment }) =>
        run((draft) => {
          const user = actor()!;
          const sentimentOfReason = cleanSentiment(sentiment) ?? ctx.sentiment?.(reason);
          const id = `${sessionId}__${user.nim}`;
          draft.leaves = [
            {
              id,
              sessionId,
              nim: user.nim,
              reason,
              attachmentName,
              // Demo stand-in for POST /api/leave-requests/{id}/classify (same keyword fallback the server uses).
              category: classifyByKeywords(reason).category as LeaveCategory,
              // Tone of the reason: a second signal for the asprak next to the category (local model: phone, else server).
              ...(sentimentOfReason ? { sentiment: sentimentOfReason } : {}),
              submittedAt: Date.now(),
              decision: 'pending',
            },
            ...draft.leaves.filter((l) => l.id !== id),
          ];
          const view = viewSession(draft, draft.sessions.find((s) => s.id === sessionId)!);
          notify(draft, view.cls.assistantNims, 'LEAVE_SUBMITTED', `Izin baru · ${view.course.name}`,
            `${user.name} mengajukan izin untuk pertemuan ${view.meetingNo}.`, `/izin/${id}`);
          return id;
        }),

      reviewLeave: (leaveId, decision, note) =>
        run((draft) => {
          const leave = draft.leaves.find((l) => l.id === leaveId);
          const reviewer = actor();
          if (!leave || !reviewer) return;
          const leaveSession = draft.sessions.find((s) => s.id === leave.sessionId)!;
          record(draft, { kind: 'IZIN', classId: leaveSession.classId, target: `${nameOf(draft, leave.nim)} · Pertemuan ${leaveSession.meetingNo}`,
            summary: leave.decision === 'pending' ? (decision === 'approved' ? 'Menyetujui izin' : 'Menolak izin') : 'Mengubah keputusan izin',
            changes: [{ label: 'Keputusan', from: DECISION[leave.decision], to: DECISION[decision] }], reason: note || undefined });
          leave.decision = decision;
          leave.reviewedBy = reviewer.nim;
          leave.reviewedAt = Date.now();
          leave.reviewNote = note;
          const session = draft.sessions.find((s) => s.id === leave.sessionId)!;
          const view = viewSession(draft, session);
          if (session.status === 'SELESAI') {
            const record = draft.attendance.find((a) => a.id === leaveId);
            if (decision === 'approved' && record?.status === 'ALPHA') record.status = 'IZIN';
            // Decision changed to rejected after the fact: no check-in, so the closed session counts as alpha again.
            if (decision === 'rejected' && record?.status === 'IZIN' && record.method === 'MANUAL') record.status = 'ALPHA';
          }
          // Approved izin is excused: no lateness fine. Attendance stays as recorded (never "hadir").
          if (decision === 'approved') voidFine(draft, leave.sessionId, leave.nim, 'Izin disetujui');
          else {
            const att = draft.attendance.find((a) => a.id === leaveId);
            if (att?.status === 'TERLAMBAT') issueFine(draft, session, leave.nim, att.checkedInAt);
          }
          notify(draft, [leave.nim], decision === 'approved' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
            `Izin ${decision === 'approved' ? 'disetujui' : 'ditolak'} · ${view.course.name}`,
            `Pertemuan ${view.meetingNo}${note ? `: "${note}"` : ''} oleh ${reviewer.name}.`, `/izin/${leaveId}`);
        }),

      overrideAttendance: (sessionId, student, status, note) =>
        run((draft) => {
          const id = `${sessionId}__${student}`;
          const before = draft.attendance.find((a) => a.id === id)?.status;
          const session = draft.sessions.find((s) => s.id === sessionId);
          if (session && before !== (status ?? undefined)) {
            record(draft, { kind: 'PRESENSI', classId: session.classId, target: `${nameOf(draft, student)} · Pertemuan ${session.meetingNo}`,
              summary: status ? 'Mengubah status presensi' : 'Menghapus presensi', changes: [{ label: 'Status', from: before ?? 'Belum presensi', to: status ?? 'Belum presensi' }], reason: note || undefined });
          }
          const prevAt = draft.attendance.find((a) => a.id === id)?.checkedInAt;
          draft.attendance = draft.attendance.filter((a) => a.id !== id);
          if (session && before === 'TERLAMBAT' && status !== 'TERLAMBAT') voidFine(draft, sessionId, student, `Status presensi dikoreksi jadi ${status ?? 'belum presensi'}`);
          if (session && status === 'TERLAMBAT' && before !== 'TERLAMBAT') issueFine(draft, session, student, before ? (prevAt ?? Date.now()) : Date.now());
          if (status) {
            draft.attendance.push({
              id,
              sessionId,
              nim: student,
              status,
              method: 'MANUAL',
              checkedInAt: Date.now(),
              note,
              overriddenBy: nimRef.current ?? undefined,
            });
          }
        }),

      saveLab: (lab) =>
        run((draft) => {
          const next = { ...lab, updatedAt: Date.now(), updatedBy: nimRef.current ?? undefined };
          const prev = draft.labs.find((l) => l.id === lab.id);
          const exists = !!prev;
          const diff = prev ? labDiff(prev, lab) : [];
          if (!prev || diff.length) {
            record(draft, { kind: 'LAB', target: lab.name, summary: prev ? 'Mengubah lab' : 'Menambah lab', changes: prev ? diff : [{ label: 'Titik', to: `${lab.lat.toFixed(5)}, ${lab.lng.toFixed(5)}` }] });
          }
          draft.labs = exists ? draft.labs.map((l) => (l.id === lab.id ? next : l)) : [...draft.labs, next];
        }),

      deleteLab: (labId) =>
        run((draft) => {
          const lab = draft.labs.find((l) => l.id === labId);
          if (lab) record(draft, { kind: 'LAB', target: lab.name, summary: 'Menghapus lab' });
          draft.labs = draft.labs.filter((l) => l.id !== labId);
        }),

      setRole: (target, role) =>
        run((draft) => {
          const user = draft.users.find((u) => u.nim === target);
          if (!user) return;
          if (user.role !== role) record(draft, { kind: 'PERAN', target: user.name, summary: 'Mengubah peran', changes: [{ label: 'Peran', from: user.role, to: role }] });
          user.role = role;
          notify(draft, [target], 'SYSTEM', 'Peran akun diperbarui', `Akunmu sekarang berperan sebagai ${role.toLowerCase()}.`);
        }),

      addUser: (user) =>
        run((draft) => {
          const angkatan = user.angkatan ?? (user.role === 'SUPERADMIN' ? undefined : angkatanFromNim(user.nim));
          record(draft, { kind: 'PERAN', target: user.name, summary: 'Menambah pengguna', changes: [{ label: 'Peran', to: user.role }, { label: 'NIM/NIP', to: user.nim }] });
          draft.users = [...draft.users.filter((u) => u.nim !== user.nim), { ...user, ...(angkatan ? { angkatan } : {}) }];
        }),

      importUsers: (rows, { update, move }) =>
        run((draft) => {
          const result: ImportResult = { created: [], updated: [], skipped: [], enrolled: 0, assigned: 0, moved: 0 };
          const touched = new Set<string>();
          for (const row of rows.slice(0, 100)) {
            const nim = String(row.nim ?? '').trim();
            if (!/^\d{8,20}$/.test(nim) || !row.name?.trim()) continue;
            const role = row.role === 'ASISTEN' ? 'ASISTEN' : 'PRAKTIKAN';
            const existing = draft.users.find((u) => u.nim === nim);
            const angkatan = row.angkatan ?? angkatanFromNim(nim);
            if (existing) {
              if (!update) result.skipped.push(nim);
              else {
                // Never demote staff through an import; only fill in names, email, angkatan, or promote.
                if (row.name.trim()) existing.name = row.name.trim();
                if (row.email && !existing.email) existing.email = row.email.trim().toLowerCase();
                if (angkatan && !existing.angkatan) existing.angkatan = angkatan;
                if (role === 'ASISTEN' && existing.role === 'PRAKTIKAN') existing.role = 'ASISTEN';
                result.updated.push(nim);
              }
            } else {
              draft.users.push({
                nim,
                name: row.name.trim(),
                email: (row.email ?? '').trim().toLowerCase(),
                role,
                ...(angkatan ? { angkatan } : {}),
              });
              result.created.push(nim);
            }
            for (const classId of row.classIds ?? []) {
              const cls = draft.classes.find((c) => c.id === classId);
              if (!cls) continue;
              const user = draft.users.find((u) => u.nim === nim)!;
              // The row says what this person is in these classes: an asisten can be praktikan
              // elsewhere, but never both in the same class.
              if (role === 'PRAKTIKAN' && !cls.studentNims.includes(nim) && !cls.assistantNims.includes(nim)) {
                // "Pindahkan": one class per course, so leave the other classes of this course.
                if (move) {
                  for (const other of draft.classes) {
                    if (other.id === cls.id || other.courseId !== cls.courseId || !other.studentNims.includes(nim)) continue;
                    other.studentNims = other.studentNims.filter((n) => n !== nim);
                    result.moved += 1;
                    touched.add(other.id);
                  }
                }
                cls.studentNims = [...cls.studentNims, nim];
                result.enrolled += 1;
                touched.add(classId);
              } else if (role === 'ASISTEN' && user.role !== 'PRAKTIKAN' && !cls.assistantNims.includes(nim) && !cls.studentNims.includes(nim)) {
                cls.assistantNims = [...cls.assistantNims, nim];
                result.assigned += 1;
                touched.add(classId);
              }
            }
          }
          if (result.created.length || result.updated.length || result.enrolled || result.assigned) {
            record(draft, {
              kind: 'PERAN',
              target: `${rows.length} baris`,
              summary: 'Impor pengguna',
              changes: [
                { label: 'Akun baru', to: String(result.created.length) },
                ...(result.updated.length ? [{ label: 'Diperbarui', to: String(result.updated.length) }] : []),
                ...(result.skipped.length ? [{ label: 'Dilewati (sudah ada)', to: String(result.skipped.length) }] : []),
                ...(result.enrolled ? [{ label: 'Masuk kelas', to: `${result.enrolled} praktikan · ${touched.size} kelas` }] : []),
                ...(result.assigned ? [{ label: 'Penugasan asisten', to: String(result.assigned) }] : []),
                ...(result.moved ? [{ label: 'Pindah dari kelas lain', to: `${result.moved} praktikan` }] : []),
              ],
            });
          }
          return result;
        }),

      updateUser: (target, patch) =>
        run((draft) => {
          const user = draft.users.find((u) => u.nim === target);
          if (!user) return;
          const changes: { label: string; from?: string; to: string }[] = [];
          if (patch.name !== undefined && patch.name.trim() && patch.name.trim() !== user.name) changes.push({ label: 'Nama', from: user.name, to: patch.name.trim() });
          if (patch.angkatan !== undefined && patch.angkatan !== user.angkatan) changes.push({ label: 'Angkatan', from: user.angkatan ? String(user.angkatan) : '–', to: String(patch.angkatan) });
          if (patch.phone !== undefined && patch.phone !== user.phone) changes.push({ label: 'Telepon', to: patch.phone || '–' });
          if (!changes.length) return;
          record(draft, { kind: 'PERAN', target: user.name, summary: 'Mengubah data pengguna', changes });
          if (patch.name?.trim()) user.name = patch.name.trim();
          if (patch.angkatan !== undefined) user.angkatan = patch.angkatan;
          if (patch.phone !== undefined) user.phone = patch.phone;
        }),

      setClassAssistants: (classId, nims) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls) return;
          // Staff accounts only, and never someone who takes this class as praktikan.
          const next = Array.from(new Set(nims.filter((n) => !cls.studentNims.includes(n) && draft.users.some((u) => u.nim === n && u.role !== 'PRAKTIKAN'))));
          const added = next.filter((n) => !cls.assistantNims.includes(n));
          const removed = cls.assistantNims.filter((n) => !next.includes(n));
          if (!added.length && !removed.length) return;
          const course = draft.courses.find((c) => c.id === cls.courseId);
          record(draft, { kind: 'ANGGOTA', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: 'Mengatur asisten kelas',
            changes: [...added.map((n) => ({ label: 'Ditugaskan', to: nameOf(draft, n) })), ...removed.map((n) => ({ label: 'Dilepas', to: nameOf(draft, n) }))] });
          cls.assistantNims = next;
          notify(draft, added, 'SYSTEM', 'Kamu ditugaskan ke kelas baru', `${course?.name ?? 'Kelas'} ${cls.label}. Kamu sekarang bisa membuka sesi dan mengelola presensinya.`, `/kelas/${cls.id}`);
        }),

      setAssistantClasses: (target, classIds) =>
        run((draft) => {
          const user = draft.users.find((u) => u.nim === target);
          if (!user || user.role === 'PRAKTIKAN') return;
          const want = new Set(classIds);
          const label = (c: (typeof draft.classes)[number]) => `${draft.courses.find((x) => x.id === c.courseId)?.name ?? ''} ${c.label}`;
          const added: string[] = [];
          const removed: string[] = [];
          for (const cls of draft.classes) {
            const has = cls.assistantNims.includes(target);
            if (want.has(cls.id) && !has && !cls.studentNims.includes(target)) {
              cls.assistantNims = [...cls.assistantNims, target];
              added.push(label(cls));
            } else if (!want.has(cls.id) && has) {
              cls.assistantNims = cls.assistantNims.filter((n) => n !== target);
              removed.push(label(cls));
            }
          }
          if (!added.length && !removed.length) return;
          record(draft, { kind: 'ANGGOTA', target: user.name, summary: 'Mengatur kelas asisten',
            changes: [...added.map((c) => ({ label: 'Ditugaskan', to: c })), ...removed.map((c) => ({ label: 'Dilepas', to: c }))] });
          if (added.length) notify(draft, [target], 'SYSTEM', 'Penugasan kelas diperbarui', `Kamu sekarang asisten di ${added.join(', ')}.`, '/kelas');
        }),

      setClassAssistant: (classId, target, assigned) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls || (assigned && cls.studentNims.includes(target))) return;
          if (assigned !== cls.assistantNims.includes(target)) {
            const course = draft.courses.find((c) => c.id === cls.courseId);
            record(draft, { kind: 'ANGGOTA', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: assigned ? 'Menugaskan asisten' : 'Melepas asisten',
              changes: [{ label: 'Asisten', to: `${nameOf(draft, target)} ${assigned ? 'ditambahkan' : 'dilepas'}` }] });
          }
          cls.assistantNims = assigned
            ? Array.from(new Set([...cls.assistantNims, target]))
            : cls.assistantNims.filter((n) => n !== target);
        }),

      createClass: (input) =>
        run((draft) => {
          let courseId = input.courseId ?? '';
          if (input.newCourse) {
            courseId = uid('course');
            draft.courses.push({
              id: courseId,
              code: input.newCourse.code || '-',
              name: input.newCourse.name,
              semester: draft.courses[0]?.semester ?? '',
            });
          }
          const { id, first } = makeClass(draft, input, courseId);
          const course = draft.courses.find((c) => c.id === courseId);
          record(draft, { kind: 'KELAS', classId: id, target: `${course?.name ?? ''} · ${input.label}`, summary: `Membuat kelas dengan ${input.meetings} pertemuan`,
            changes: [{ label: 'Asisten', to: input.assistantNims.map((n) => nameOf(draft, n)).join(', ') || '–' }, { label: 'Praktikan', to: `${input.studentNims.length} orang` }] });
          notify(draft, input.assistantNims, 'SYSTEM', `Kamu asisten ${course?.name ?? 'kelas baru'}`,
            `${input.label} · ${input.meetings} pertemuan, mulai ${formatDate(first, { weekday: true })}.`, `/kelas/${id}`);
          return id;
        }),

      createClasses: (courseId, rows) =>
        run((draft) => {
          const course = draft.courses.find((c) => c.id === courseId);
          if (!course) return [];
          const ids: string[] = [];
          for (const row of rows.slice(0, 30)) {
            if (!row.label?.trim() || !draft.labs.some((l) => l.id === row.labId) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.startTime)) continue;
            // A first meeting that has already passed is skipped (the import preview flags it).
            const [h, m] = row.startTime.split(':').map(Number);
            if (row.firstDay + (h * 60 + m) * MINUTE < Date.now() - CLOCK_SKEW_MS) continue;
            const meetings = Math.max(1, Math.min(16, Math.round(row.meetings || 1)));
            const durationMin = Math.max(30, Math.min(300, Math.round(row.durationMin || 120)));
            const { id } = makeClass(draft, { ...row, label: row.label.trim(), meetings, durationMin, assistantNims: [], studentNims: [] }, courseId);
            ids.push(id);
            record(draft, { kind: 'KELAS', classId: id, target: `${course.name} · ${row.label.trim()}`, summary: `Membuat kelas dengan ${meetings} pertemuan`,
              changes: [{ label: 'Lab', to: draft.labs.find((l) => l.id === row.labId)?.name ?? row.labId }, { label: 'Jadwal', to: `${formatDate(row.firstDay, { weekday: true })} ${row.startTime}` }],
              reason: 'Impor massal' });
          }
          return ids;
        }),

      setCoursePolicy: (courseId, patch) =>
        run((draft) => {
          const course = draft.courses.find((c) => c.id === courseId);
          if (!course) return;
          const changes: { label: string; from?: string; to: string }[] = [];
          if (patch.lateAfterMin !== undefined && patch.lateAfterMin !== course.lateAfterMin) {
            const v = Math.max(0, Math.min(120, Math.round(patch.lateAfterMin)));
            changes.push({ label: 'Toleransi terlambat', from: course.lateAfterMin === undefined ? 'per pertemuan' : `${course.lateAfterMin} mnt`, to: `${v} mnt` });
            course.lateAfterMin = v;
          }
          if (patch.fineAmount !== undefined && patch.fineAmount !== fineAmountOf(course)) {
            const v = Math.max(0, Math.min(1_000_000, Math.round(patch.fineAmount)));
            changes.push({ label: 'Denda per keterlambatan', from: rupiah(fineAmountOf(course)), to: v ? rupiah(v) : 'tidak ada denda' });
            course.fineAmount = v;
          }
          if (changes.length) record(draft, { kind: 'DENDA', target: course.name, summary: 'Mengubah kebijakan praktikum', changes, reason: 'Berlaku untuk presensi berikutnya' });
        }),

      moveStudent: (target, fromClassId, toClassId) =>
        run((draft) => {
          const from = draft.classes.find((c) => c.id === fromClassId);
          const to = draft.classes.find((c) => c.id === toClassId);
          if (!from || !to || from.id === to.id || from.courseId !== to.courseId) return false;
          if (!from.studentNims.includes(target) || to.assistantNims.includes(target)) return false;
          from.studentNims = from.studentNims.filter((n) => n !== target);
          if (!to.studentNims.includes(target)) to.studentNims = [...to.studentNims, target];
          const course = draft.courses.find((c) => c.id === from.courseId);
          record(draft, { kind: 'ANGGOTA', classId: to.id, target: `${nameOf(draft, target)} · ${course?.name ?? ''}`, summary: 'Memindahkan praktikan',
            changes: [{ label: 'Kelas', from: from.label, to: to.label }], reason: 'Riwayat presensi di kelas lama tetap tersimpan' });
          notify(draft, [target], 'SYSTEM', `Pindah kelas · ${course?.name ?? ''}`, `Kamu sekarang di ${to.label}. Jadwalmu ikut kelas baru.`, `/kelas/${to.id}`);
          return true;
        }),

      moveAssistant: (target, fromClassId, toClassId) =>
        run((draft) => {
          const from = draft.classes.find((c) => c.id === fromClassId);
          const to = draft.classes.find((c) => c.id === toClassId);
          if (!from || !to || from.id === to.id || !from.assistantNims.includes(target) || to.studentNims.includes(target)) return false;
          from.assistantNims = from.assistantNims.filter((n) => n !== target);
          if (!to.assistantNims.includes(target)) to.assistantNims = [...to.assistantNims, target];
          const label = (c: ClassGroup) => `${draft.courses.find((x) => x.id === c.courseId)?.name ?? ''} ${c.label}`.trim();
          record(draft, { kind: 'ANGGOTA', classId: to.id, target: nameOf(draft, target), summary: 'Memindahkan asprak', changes: [{ label: 'Kelas', from: label(from), to: label(to) }] });
          notify(draft, [target], 'SYSTEM', 'Penugasan kelas dipindah', `Kamu sekarang asprak ${label(to)}, tidak lagi di ${label(from)}.`, `/kelas/${to.id}`);
          return true;
        }),

      addAssignment: ({ classId, title, weight }) =>
        run((draft) => {
          const id = uid(`${classId}-t`);
          // New grade items start as drafts: praktikan see them once the asisten publishes.
          draft.assignments.push({ id, classId, title, weight, maxScore: 100, createdAt: Date.now(), published: false });
          record(draft, { kind: 'NILAI', classId, target: title, summary: 'Menambah komponen nilai', changes: [{ label: 'Bobot', to: `${weight}%` }] });
          return id;
        }),

      updateAssignment: (id, patch) =>
        run((draft) => {
          const a = draft.assignments.find((x) => x.id === id);
          if (!a) return;
          const diff: { label: string; from?: string; to: string }[] = [];
          if (patch.title !== undefined && patch.title !== a.title) diff.push({ label: 'Judul', from: a.title, to: patch.title });
          if (patch.weight !== undefined && patch.weight !== a.weight) diff.push({ label: 'Bobot', from: `${a.weight}%`, to: `${patch.weight}%` });
          const publishing = patch.published === true && a.published === false;
          const hiding = patch.published === false && a.published !== false;
          if (publishing || hiding) diff.push({ label: 'Nilai untuk praktikan', from: hiding ? 'Terbit' : 'Draf', to: publishing ? 'Terbit' : 'Draf' });
          if (diff.length) {
            record(draft, { kind: 'NILAI', classId: a.classId, target: a.title,
              summary: publishing ? 'Menerbitkan nilai' : hiding ? 'Menarik nilai' : 'Mengubah komponen nilai', changes: diff });
          }
          Object.assign(a, patch);
          if (publishing) {
            a.publishedAt = Date.now();
            const cls = draft.classes.find((c) => c.id === a.classId);
            const course = cls && draft.courses.find((c) => c.id === cls.courseId);
            const scored = (cls?.studentNims ?? []).filter((n) => draft.grades[gradeKey(a.id, n)] !== undefined);
            notify(draft, scored, 'GRADE_PUBLISHED', `Nilai ${a.title} sudah keluar`, `${course?.name ?? 'Kelas'} ${cls?.label ?? ''}. Ketuk untuk melihat nilaimu.`, `/kelas/${a.classId}`);
          }
        }),

      deleteAssignment: (id) =>
        run((draft) => {
          const a = draft.assignments.find((x) => x.id === id);
          if (a) {
            const filled = Object.keys(draft.grades).filter((k) => k.startsWith(`${id}__`)).length;
            record(draft, { kind: 'NILAI', classId: a.classId, target: a.title, summary: 'Menghapus komponen nilai', changes: [{ label: 'Nilai terhapus', to: `${filled} nilai` }] });
          }
          draft.assignments = draft.assignments.filter((a) => a.id !== id);
          for (const key of Object.keys(draft.grades)) if (key.startsWith(`${id}__`)) delete draft.grades[key];
        }),

      saveNote: (input) =>
        run((draft) => {
          const me = nimRef.current;
          const body = input.body.trim().slice(0, 2000);
          if (!me || !body) return '';
          const cls = draft.classes.find((c) => c.id === input.classId);
          if (!cls || !cls.studentNims.includes(input.nim)) return '';
          const course = draft.courses.find((c) => c.id === cls.courseId);
          const existing = input.id ? draft.notes.find((n) => n.id === input.id && n.classId === input.classId) : undefined;
          const session = input.sessionId ? draft.sessions.find((s) => s.id === input.sessionId && s.classId === cls.id) : undefined;
          const where = session ? `P${session.meetingNo}` : 'kelas';
          const visibility = input.visibility === 'STAF' ? 'STAF' : 'PRAKTIKAN';
          if (existing) {
            const wasPrivate = existing.visibility === 'STAF';
            Object.assign(existing, { body, visibility, updatedAt: Date.now() });
            record(draft, { kind: 'NILAI', classId: cls.id, target: nameOf(draft, input.nim), summary: 'Mengubah catatan', changes: [{ label: `Catatan ${where}`, to: visibility === 'STAF' ? 'internal' : 'untuk praktikan' }] });
            if (wasPrivate && visibility === 'PRAKTIKAN') notify(draft, [input.nim], 'NOTE', `Catatan dari asisten · ${course?.name ?? ''}`, body.slice(0, 120), `/kelas/${cls.id}`);
            return existing.id;
          }
          const note: StudentNote = {
            id: uid('note'),
            classId: cls.id,
            ...(session ? { sessionId: session.id } : {}),
            ...(input.assignmentId ? { assignmentId: input.assignmentId } : {}),
            nim: input.nim,
            authorNim: me,
            body,
            visibility,
            createdAt: Date.now(),
          };
          draft.notes = [note, ...draft.notes];
          record(draft, { kind: 'NILAI', classId: cls.id, target: nameOf(draft, input.nim), summary: 'Menulis catatan', changes: [{ label: `Catatan ${where}`, to: visibility === 'STAF' ? 'internal' : 'untuk praktikan' }] });
          if (visibility === 'PRAKTIKAN') notify(draft, [input.nim], 'NOTE', `Catatan dari asisten · ${course?.name ?? ''}`, body.slice(0, 120), `/kelas/${cls.id}`);
          return note.id;
        }),

      deleteNote: (id) =>
        run((draft) => {
          const note = draft.notes.find((n) => n.id === id);
          if (!note) return;
          record(draft, { kind: 'NILAI', classId: note.classId, target: nameOf(draft, note.nim), summary: 'Menghapus catatan', changes: [{ label: 'Catatan', to: 'dihapus' }] });
          draft.notes = draft.notes.filter((n) => n.id !== id);
        }),

      setGrades: (changes, reason) =>
        run((draft) => {
          const diff: { label: string; from?: string; to: string }[] = [];
          let classId: string | undefined;
          const titles = new Set<string>();
          for (const { assignmentId, nim: student, score } of changes) {
            const key = gradeKey(assignmentId, student);
            const a = draft.assignments.find((x) => x.id === assignmentId);
            classId = a?.classId ?? classId;
            if (a) titles.add(a.title);
            const before = draft.grades[key];
            const after = score === null ? undefined : Math.max(0, Math.min(100, Math.round(score)));
            if (before === after) continue;
            diff.push({ label: `${nameOf(draft, student)} · ${a?.title ?? ''}`, from: before === undefined ? 'kosong' : String(before), to: after === undefined ? 'dikosongkan' : String(after) });
            if (after === undefined) delete draft.grades[key];
            else draft.grades[key] = after;
          }
          if (!diff.length) return;
          record(draft, { kind: 'NILAI', classId, target: diff.length === 1 ? diff[0].label : [...titles].join(', '),
            summary: diff.every((d) => d.from === 'kosong') ? `Mengisi ${diff.length} nilai` : `Mengubah ${diff.length} nilai`, changes: diff, reason: reason || undefined });
        }),

      enroll: (classId, nims) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls) return 0;
          const before = cls.studentNims.length;
          for (const raw of nims) {
            const n = raw.trim();
            if (!n) continue;
            if (!draft.users.some((u) => u.nim === n)) {
              draft.users.push({ nim: n, name: `Mahasiswa ${n.slice(-4)}`, email: `${n}@students.labsync.id`, role: 'PRAKTIKAN' });
            }
            // An asisten of this class can't also take it.
            if (!cls.studentNims.includes(n) && !cls.assistantNims.includes(n)) cls.studentNims.push(n);
          }
          const added = cls.studentNims.slice(before);
          if (added.length) {
            const course = draft.courses.find((c) => c.id === cls.courseId);
            record(draft, { kind: 'ANGGOTA', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: `Menambah ${added.length} praktikan`,
              changes: added.map((n) => ({ label: 'Praktikan', to: nameOf(draft, n) })) });
          }
          return cls.studentNims.length - before;
        }),

      unenroll: (classId, target) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls || !cls.studentNims.includes(target)) return;
          const course = draft.courses.find((c) => c.id === cls.courseId);
          record(draft, { kind: 'ANGGOTA', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: 'Mengeluarkan praktikan', changes: [{ label: 'Praktikan', to: `${nameOf(draft, target)} dikeluarkan` }] });
          cls.studentNims = cls.studentNims.filter((n) => n !== target);
        }),

      setClassLinks: (classId, links) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls) return;
          const before = cls.links ?? [];
          if (JSON.stringify(before) === JSON.stringify(links)) return;
          const course = draft.courses.find((c) => c.id === cls.courseId);
          const added = links.filter((l) => !before.some((b) => b.url === l.url));
          const removed = before.filter((b) => !links.some((l) => l.url === b.url));
          record(draft, { kind: 'KELAS', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: 'Mengubah tautan kelas',
            changes: [
              ...added.map((l) => ({ label: 'Ditambah', to: l.label })),
              ...removed.map((l) => ({ label: 'Dihapus', to: l.label })),
              ...(added.length || removed.length ? [] : [{ label: 'Tautan', to: 'urutan/nama diubah' }]),
            ] });
          cls.links = links;
        }),

      setClassSettings: (classId, patch) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls) return;
          const course = draft.courses.find((c) => c.id === cls.courseId);
          const changes: { label: string; from?: string; to: string }[] = [];
          if (patch.checkInMode !== undefined && patch.checkInMode !== (cls.checkInMode ?? 'BEBAS'))
            changes.push({ label: 'Mode presensi bawaan', from: modeLabel(cls.checkInMode ?? 'BEBAS'), to: modeLabel(patch.checkInMode) });
          if (patch.showFinalGrade !== undefined && patch.showFinalGrade !== !!cls.showFinalGrade)
            changes.push({ label: 'Nilai akhir untuk praktikan', from: cls.showFinalGrade ? 'Tampil' : 'Disembunyikan', to: patch.showFinalGrade ? 'Tampil' : 'Disembunyikan' });
          if (!changes.length) return;
          record(draft, { kind: 'KELAS', classId, target: `${course?.name ?? ''} ${cls.label}`, summary: 'Mengubah pengaturan kelas', changes });
          Object.assign(cls, patch);
        }),

      setNavSlots: (slots) =>
        run((draft) => {
          const me = nimRef.current;
          if (!me) return;
          const next = { ...draft.navPrefs };
          if (slots) next[me] = slots;
          else delete next[me];
          draft.navPrefs = next;
        }),

      setHomeLayout: (layout) =>
        run((draft) => {
          const me = nimRef.current;
          if (!me) return;
          const next = { ...draft.homePrefs };
          const clean = layout ? cleanHomeLayout(layout) : null;
          if (clean) next[me] = clean;
          else delete next[me];
          draft.homePrefs = next;
        }),

      submitReview: ({ sessionId, rating, comment, sentiment: sent }) =>
        run((draft) => {
          const me = nimRef.current!;
          const session = draft.sessions.find((s) => s.id === sessionId);
          const stars = Math.round(Number(rating));
          if (!session || !(stars >= 1 && stars <= 5)) return { ok: false as const, reason: 'TIDAK_VALID' as const };
          const blocked = reviewBlock(session, attendanceFor(draft, sessionId, me), Date.now());
          if (blocked) return { ok: false as const, reason: blocked };
          const text = String(comment ?? '').trim().slice(0, REVIEW_COMMENT_MAX);
          const id = reviewId(sessionId, me);
          const prev = draft.reviews.find((r) => r.id === id);
          const sentiment = text ? (cleanSentiment(sent) ?? ctx.sentiment?.(text)) : undefined;
          const review = {
            id,
            sessionId,
            classId: session.classId,
            nim: me,
            rating: stars,
            ...(text ? { comment: text } : {}),
            ...(sentiment ? { sentiment } : {}),
            createdAt: prev?.createdAt ?? Date.now(),
            ...(prev ? { updatedAt: Date.now() } : {}),
          };
          draft.reviews = [review, ...draft.reviews.filter((r) => r.id !== id)];
          // Recomputed from every review of the meeting (the server loads them all for this action).
          const summary = summarizeReviews(session, draft.reviews);
          draft.reviewSummaries = [summary, ...draft.reviewSummaries.filter((x) => x.id !== summary.id)];
          return { ok: true as const, id };
        }),

      setClassTheme: (classId, theme, cover) =>
        run((draft) => {
          const cls = draft.classes.find((c) => c.id === classId);
          if (!cls) return;
          const clean = theme ? cleanTheme(theme) : null;
          if (theme && !clean) throw new ActionError('invalid_theme');
          if (cover !== undefined && cover !== null && !isCoverDataUrl(cover)) throw new ActionError('photo_too_large');
          const course = draft.courses.find((c) => c.id === cls.courseId);
          const before = cls.theme;
          const changes: { label: string; from?: string; to: string }[] = [];
          const colorLabel = (k?: keyof typeof THEME_COLORS) => (k ? THEME_COLORS[k].label : 'Bawaan');
          const iconLabel = (k?: keyof typeof THEME_ICONS) => (k ? THEME_ICONS[k].label : 'Bawaan');
          const patternLabel = (p?: string) => THEME_PATTERNS.find((x) => x.value === p)?.label ?? 'Bawaan';
          if ((before?.color ?? null) !== (clean?.color ?? null)) changes.push({ label: 'Warna', from: colorLabel(before?.color), to: colorLabel(clean?.color) });
          if ((before?.icon ?? null) !== (clean?.icon ?? null)) changes.push({ label: 'Ikon', from: iconLabel(before?.icon), to: iconLabel(clean?.icon) });
          if ((before?.pattern ?? null) !== (clean?.pattern ?? null)) changes.push({ label: 'Pola', from: patternLabel(before?.pattern), to: patternLabel(clean?.pattern) });

          let coverAt = before?.coverAt;
          if (cover === null && coverAt) {
            draft.classCovers = draft.classCovers.filter((c) => c.id !== classId);
            coverAt = undefined;
            changes.push({ label: 'Foto sampul', to: 'Dihapus' });
          } else if (typeof cover === 'string') {
            draft.classCovers = [{ id: classId, classId, dataUrl: cover }, ...draft.classCovers.filter((c) => c.id !== classId)];
            coverAt = Date.now();
            changes.push({ label: 'Foto sampul', to: before?.coverAt ? 'Diganti' : 'Ditambah' });
          }
          if (!changes.length) return;
          record(draft, { kind: 'KELAS', classId, target: `${course?.name ?? ''} ${cls.label}`.trim(), summary: 'Mengubah tema kelas', changes });
          // A photo without a picked theme keeps the default colours around it.
          const base = clean ?? (coverAt ? { color: 'violet' as const, icon: 'flask' as const, pattern: 'cincin' as const } : null);
          if (base) cls.theme = { ...base, ...(coverAt ? { coverAt } : {}) };
          else delete cls.theme;
        }),

      saveQuiz: (input) =>
        run((draft) => {
          const session = draft.sessions.find((s) => s.id === input.sessionId)!;
          const existing = input.id ? draft.quizzes.find((q) => q.id === input.id) : undefined;
          const quiz: Quiz = existing ?? {
            id: uid(`kuis-${session.id}`),
            sessionId: session.id,
            classId: session.classId,
            title: '',
            durationMin: 15,
            maxWarnings: 3,
            shuffle: true,
            requireAttendance: true,
            questions: [],
            status: 'DRAFT',
            createdBy: nimRef.current ?? '',
            createdAt: Date.now(),
          };
          Object.assign(quiz, {
            title: input.title,
            durationMin: input.durationMin,
            maxWarnings: input.maxWarnings,
            shuffle: input.shuffle,
            requireAttendance: input.requireAttendance,
            questions: input.questions,
          });
          // Grade book link: a column "Kuis P{n}" that receives the final quiz score.
          const linked = quiz.assignmentId ? draft.assignments.find((a) => a.id === quiz.assignmentId) : undefined;
          if (input.gradeWeight !== null) {
            if (linked) linked.weight = input.gradeWeight;
            else {
              const aid = uid(`${session.classId}-kuis`);
              draft.assignments.push({ id: aid, classId: session.classId, title: `Kuis P${session.meetingNo}`, weight: input.gradeWeight, maxScore: 100, createdAt: Date.now(), published: false });
              quiz.assignmentId = aid;
            }
          } else if (linked) {
            draft.assignments = draft.assignments.filter((a) => a.id !== linked.id);
            quiz.assignmentId = undefined;
          }
          if (!existing) draft.quizzes = [...draft.quizzes, quiz];
          record(draft, { kind: 'KUIS', classId: session.classId, target: quiz.title, summary: existing ? 'Mengubah kuis' : `Membuat kuis ${quiz.questions.length} soal`,
            changes: [{ label: 'Soal', to: `${quiz.questions.length} soal · ${quiz.durationMin} menit` },
              { label: 'Masuk penilaian', to: input.gradeWeight === null ? 'Tidak' : `Kuis P${session.meetingNo} · ${input.gradeWeight}%` }] });
          return quiz.id;
        }),

      deleteQuiz: (quizId) =>
        run((draft) => {
          const quiz = draft.quizzes.find((q) => q.id === quizId);
          if (!quiz || quiz.status !== 'DRAFT') return;
          record(draft, { kind: 'KUIS', classId: quiz.classId, target: quiz.title, summary: 'Menghapus draft kuis' });
          if (quiz.assignmentId) draft.assignments = draft.assignments.filter((a) => a.id !== quiz.assignmentId);
          draft.quizzes = draft.quizzes.filter((q) => q.id !== quizId);
        }),

      setQuizStatus: (quizId, status) =>
        run((draft) => {
          const quiz = draft.quizzes.find((q) => q.id === quizId);
          if (!quiz || quiz.status === status) return;
          const label = { DRAFT: 'Draft', DIBUKA: 'Dibuka', DITUTUP: 'Ditutup' } as const;
          record(draft, { kind: 'KUIS', classId: quiz.classId, target: quiz.title, summary: status === 'DIBUKA' ? 'Membuka kuis' : 'Menutup kuis',
            changes: [{ label: 'Status', from: label[quiz.status], to: label[status] }] });
          quiz.status = status;
          if (status === 'DIBUKA') {
            quiz.openedAt = Date.now();
            const cls = draft.classes.find((c) => c.id === quiz.classId)!;
            const course = draft.courses.find((c) => c.id === cls.courseId);
            notify(draft, cls.studentNims, 'SYSTEM', `Kuis dibuka · ${course?.name ?? ''}`, `${quiz.title}: ${quiz.questions.length} soal, ${quiz.durationMin} menit.`, `/kuis/${quiz.id}`);
          } else {
            quiz.closedAt = Date.now();
            // Anyone still working is submitted with what they have.
            for (const a of draft.quizAttempts) {
              if (a.quizId !== quiz.id || a.status !== 'MENGERJAKAN') continue;
              a.status = 'DIKUMPULKAN';
              a.submittedAt = Date.now();
              syncQuizGrade(draft, quiz, a);
            }
          }
        }),

      startQuiz: (quizId) =>
        run((draft) => {
          const me = nimRef.current!;
          const quiz = draft.quizzes.find((q) => q.id === quizId);
          if (!quiz || quiz.status !== 'DIBUKA') return { ok: false as const, reason: 'TUTUP' as const };
          const existing = attemptFor(draft, quizId, me);
          if (existing) return existing.status === 'MENGERJAKAN' ? { ok: true as const } : { ok: false as const, reason: 'SELESAI' as const };
          const att = attendanceFor(draft, quiz.sessionId, me);
          if (quiz.requireAttendance && !(att && (att.status === 'HADIR' || att.status === 'TERLAMBAT'))) return { ok: false as const, reason: 'BELUM_PRESENSI' as const };
          const order = quiz.questions.map((q) => q.id);
          if (quiz.shuffle) {
            for (let i = order.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [order[i], order[j]] = [order[j], order[i]];
            }
          }
          const now = Date.now();
          draft.quizAttempts = [...draft.quizAttempts, {
            id: `${quizId}__${me}`, quizId, nim: me, startedAt: now, deadline: now + quiz.durationMin * MINUTE,
            order, answers: {}, violations: [], allowance: 0, status: 'MENGERJAKAN', manual: {},
          }];
          return { ok: true as const };
        }),

      answerQuiz: (quizId, questionId, value) =>
        run((draft) => {
          const a = attemptFor(draft, quizId, nimRef.current ?? '');
          if (a?.status === 'MENGERJAKAN') a.answers = { ...a.answers, [questionId]: value };
        }),

      reportViolation: (quizId, kind) =>
        run((draft) => {
          const quiz = draft.quizzes.find((q) => q.id === quizId);
          const a = attemptFor(draft, quizId, nimRef.current ?? '');
          if (!quiz || !a || a.status !== 'MENGERJAKAN') return { left: 0, kicked: false };
          a.violations = [...a.violations, { at: Date.now(), kind }];
          const left = quiz.maxWarnings + a.allowance - a.violations.length;
          if (left < 0) {
            a.status = 'DIKELUARKAN';
            a.submittedAt = Date.now();
            syncQuizGrade(draft, quiz, a);
            const cls = draft.classes.find((c) => c.id === quiz.classId)!;
            notify(draft, cls.assistantNims, 'SYSTEM', `Dikeluarkan dari kuis · ${quiz.title}`,
              `${nameOf(draft, a.nim)} melanggar ${a.violations.length}x, jawaban dikumpulkan otomatis.`, `/kuis/${quiz.id}`);
            return { left: 0, kicked: true };
          }
          return { left, kicked: false };
        }),

      submitQuiz: (quizId) =>
        run((draft) => {
          const quiz = draft.quizzes.find((q) => q.id === quizId);
          const a = attemptFor(draft, quizId, nimRef.current ?? '');
          if (!quiz || !a || a.status !== 'MENGERJAKAN') return;
          a.status = 'DIKUMPULKAN';
          a.submittedAt = Date.now();
          syncQuizGrade(draft, quiz, a);
        }),

      allowReentry: (attemptId, reason) =>
        run((draft) => {
          const a = draft.quizAttempts.find((x) => x.id === attemptId);
          const quiz = draft.quizzes.find((q) => q.id === a?.quizId);
          if (!a || !quiz || a.status !== 'DIKELUARKAN' || quiz.status !== 'DIBUKA') return;
          record(draft, { kind: 'KUIS', classId: quiz.classId, target: `${nameOf(draft, a.nim)} · ${quiz.title}`, summary: 'Mengizinkan masuk lagi',
            changes: [{ label: 'Status', from: 'Dikeluarkan', to: 'Mengerjakan' }, { label: 'Kesempatan', to: '+1 peringatan' }], reason });
          a.status = 'MENGERJAKAN';
          a.allowance += 1;
          a.submittedAt = undefined;
          a.deadline = Math.max(a.deadline, Date.now() + 5 * MINUTE);
          if (quiz.assignmentId) delete draft.grades[gradeKey(quiz.assignmentId, a.nim)];
          notify(draft, [a.nim], 'SYSTEM', `Boleh lanjut kuis · ${quiz.title}`, 'Asisten mengizinkanmu masuk lagi. Jangan keluar dari aplikasi.', `/kuis/${quiz.id}`);
        }),

      gradeAnswer: (attemptId, questionId, score) =>
        run((draft) => {
          const a = draft.quizAttempts.find((x) => x.id === attemptId);
          const quiz = draft.quizzes.find((q) => q.id === a?.quizId);
          const q = quiz?.questions.find((x) => x.id === questionId);
          if (!a || !quiz || !q) return;
          const next = Math.max(0, Math.min(q.points, Math.round(score)));
          const before = a.manual[questionId];
          if (before === next) return;
          record(draft, { kind: 'KUIS', classId: quiz.classId, target: `${nameOf(draft, a.nim)} · ${quiz.title}`, summary: 'Menilai jawaban isian',
            changes: [{ label: `Soal ${quiz.questions.indexOf(q) + 1}`, from: before === undefined ? 'belum dinilai' : `${before}/${q.points}`, to: `${next}/${q.points}` }] });
          a.manual = { ...a.manual, [questionId]: next };
          syncQuizGrade(draft, quiz, a);
        }),

      markRead: (id) =>
        run((draft) => {
          const n = draft.notifications.find((x) => x.id === id);
          if (n && !n.readAt) n.readAt = Date.now();
        }),

      markAllRead: () =>
        run((draft) => {
          draft.notifications.forEach((n) => {
            if (n.nim === nimRef.current && !n.readAt) n.readAt = Date.now();
          });
        }),
  };
  return actions;
}

export type ActionName = keyof ActionSignatures;
