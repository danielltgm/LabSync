import { createHash, randomBytes } from 'node:crypto';

import { FEATURES, type Feature } from '@/config/features';
import { ActionError, createActions, type ActionName } from '@/data/actions';
import type { DemoState } from '@/data/demo-seed';
import { computeClassStats, isPublished } from '@/data/selectors';
import type { AuditEntry, ClassGroup, Quiz, Role, User } from '@/data/types';
import { sentimentOf } from '@/lib/sentiment';
import { classifyReason } from '@/server/classify-leave';
import { FieldValue, getAdminApp, getAuth, getFirestore } from '@/server/firebase-admin';
import { sendPush } from '@/server/push';

/*
 * POST /api/act  { action, args }  with  Authorization: Bearer <Firebase ID token>
 *
 * Runs one shared action (src/data/actions.ts) against Firestore:
 *   1. verify the caller and load their profile (uid == NIM),
 *   2. in a transaction, load the documents the action touches into a draft state,
 *   3. authorize, run the action on the draft, and write back every document that changed
 *      (plus new notifications and audit entries, chained to the latest entry),
 *   4. afterwards: propagate class staff changes, create Auth accounts for new staff.
 */

type Db = ReturnType<typeof getFirestore>;
type Tx = Parameters<Parameters<Db['runTransaction']>[0]>[0];
type Doc = Record<string, unknown>;

const headers = { 'Cache-Control': 'private, no-store' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Collections that hold class-scoped records and carry `classId` + `staffNims`. */
const CLASS_SCOPED = ['attendance', 'leaves', 'checkinAttempts', 'grades', 'gradeDrafts', 'notes', 'log', 'quizzes', 'quizKeys', 'quizAttempts', 'sessionSecrets', 'fines', 'reviewSummaries'] as const;

/** Actions any signed-in member may run on themselves. Everything else needs staff of the class. */
const STUDENT_ACTIONS = new Set<ActionName>(['checkIn', 'expireSession', 'submitLeave', 'submitReview', 'startQuiz', 'reportViolation', 'submitQuiz']);
/**
 * Aslab-only actions (role SUPERADMIN): people and their distribution over classes, the classes
 * themselves and their new meetings, rooms (location, radius) and practicum policy. Asprak run and
 * reschedule their classes' meetings, attendance, izin, grades and quizzes, but never add meetings,
 * move people or configure labs.
 */
const ADMIN_ACTIONS = new Set<ActionName>([
  'setRole', 'addUser', 'importUsers', 'updateUser', 'setClassAssistant', 'setClassAssistants', 'setAssistantClasses', 'createClass', 'deleteLab',
  'saveLab', 'enroll', 'unenroll', 'createClasses', 'setCoursePolicy', 'moveStudent', 'moveAssistant', 'createSessions',
]);
/** Actions that belong to a switchable feature (src/config/features.ts). Refused while it is off. */
const FEATURE_ACTIONS: Partial<Record<ActionName, Feature>> = {
  addAssignment: 'grades',
  updateAssignment: 'grades',
  deleteAssignment: 'grades',
  setGrades: 'grades',
  saveQuiz: 'quizzes',
  deleteQuiz: 'quizzes',
  setQuizStatus: 'quizzes',
  startQuiz: 'quizzes',
  reportViolation: 'quizzes',
  submitQuiz: 'quizzes',
  allowReentry: 'quizzes',
  gradeAnswer: 'quizzes',
  submitReview: 'reviews',
};
/** Handled by the client directly under Firestore rules; not accepted here. */
const CLIENT_ACTIONS = new Set<ActionName>(['markRead', 'markAllRead', 'setNavSlots', 'setHomeLayout', 'answerQuiz']);

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function emptyState(): DemoState {
  return {
    version: 0,
    users: [],
    labs: [],
    courses: [],
    classes: [],
    sessions: [],
    attendance: [],
    leaves: [],
    notifications: [],
    attempts: [],
    assignments: [],
    grades: {},
    log: [],
    quizzes: [],
    quizAttempts: [],
    navPrefs: {},
    qrSecrets: {},
    notes: [],
    fines: [],
    payments: [],
    reviews: [],
    reviewSummaries: [],
    classCovers: [],
    homePrefs: {},
  };
}

const strip = <T extends Doc>(d: T) => {
  const { classId: _c, staffNims: _s, ...rest } = d as Doc;
  return rest;
};

/** What an action needs loaded, derived from its arguments. */
interface Plan {
  classId?: string;
  sessionId?: string;
  leaveId?: string;
  quizId?: string;
  nims: string[];
  attendance?: boolean;
  leaves?: boolean;
  grades?: boolean;
  quizAttempts?: boolean;
  notes?: boolean;
  /** Every review of the meeting (its summary is recomputed from them). */
  reviews?: boolean;
  /** The class's cover photo document. */
  cover?: boolean;
  allCourses?: boolean;
  /** Every class (plus courses), without their sessions: assignment and import across classes. */
  allClasses?: boolean;
  allLabs?: boolean;
}

async function resolvePlan(tx: Tx, db: Db, action: ActionName, args: unknown[]): Promise<Plan> {
  const a0 = args[0] as Record<string, unknown> | string | undefined;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const classOfSession = async (id: string) => (await tx.get(db.doc(`sessions/${id}`))).get('classId') as string | undefined;
  const classOfQuiz = async (id: string) => (await tx.get(db.doc(`quizzes/${id}`))).get('classId') as string | undefined;
  const plan: Plan = { nims: [], allLabs: true };

  switch (action) {
    case 'checkIn': {
      const sessionId = str((a0 as { sessionId?: string })?.sessionId);
      return { ...plan, sessionId, classId: sessionId && (await classOfSession(sessionId)), attendance: true };
    }
    case 'openSession':
    case 'updateSession':
      return { ...plan, sessionId: str(a0), classId: str(a0) && (await classOfSession(a0 as string)) };
    case 'closeSession':
    case 'expireSession':
      return { ...plan, sessionId: str(a0), classId: str(a0) && (await classOfSession(a0 as string)), attendance: true, leaves: true };
    case 'overrideAttendance':
      return { ...plan, sessionId: str(a0), classId: str(a0) && (await classOfSession(a0 as string)), attendance: true, nims: [String(args[1])] };
    case 'submitLeave': {
      const sessionId = str((a0 as { sessionId?: string })?.sessionId);
      return { ...plan, sessionId, classId: sessionId && (await classOfSession(sessionId)), leaves: true };
    }
    case 'submitReview': {
      const sessionId = str((a0 as { sessionId?: string })?.sessionId);
      return { ...plan, sessionId, classId: sessionId && (await classOfSession(sessionId)), attendance: true, reviews: true };
    }
    case 'setClassTheme':
      return { ...plan, classId: str(a0), cover: true };
    case 'reviewLeave': {
      const leave = await tx.get(db.doc(`leaves/${String(a0)}`));
      const sessionId = leave.get('sessionId') as string | undefined;
      return { ...plan, leaveId: String(a0), sessionId, classId: leave.get('classId'), attendance: true, leaves: true, nims: [leave.get('nim')] };
    }
    case 'createSessions':
    case 'addAssignment':
      return { ...plan, classId: str((a0 as { classId?: string })?.classId) };
    case 'setClassAssistant':
    case 'enroll':
    case 'unenroll':
    case 'setClassLinks':
    case 'setClassSettings':
      return { ...plan, classId: str(a0), nims: action === 'enroll' ? ((args[1] as string[]) ?? []) : action === 'setClassLinks' || action === 'setClassSettings' ? [] : [String(args[1])] };
    case 'updateAssignment':
    case 'deleteAssignment': {
      const classId = (await tx.get(db.doc(`assignments/${String(a0)}`))).get('classId');
      return { ...plan, classId, grades: true };
    }
    case 'saveNote': {
      const input = a0 as { id?: string; classId?: string; nim?: string };
      const classId = input?.id ? (await tx.get(db.doc(`notes/${input.id}`))).get('classId') ?? str(input.classId) : str(input?.classId);
      return { ...plan, classId, notes: true, nims: [String(input?.nim ?? '')] };
    }
    case 'deleteNote': {
      const note = await tx.get(db.doc(`notes/${String(a0)}`));
      return { ...plan, classId: note.get('classId'), notes: true, nims: [note.get('nim')] };
    }
    case 'setGrades': {
      const changes = (a0 as unknown as { assignmentId: string; nim: string }[]) ?? [];
      const classId = changes[0] ? (await tx.get(db.doc(`assignments/${changes[0].assignmentId}`))).get('classId') : undefined;
      return { ...plan, classId, grades: true, nims: changes.map((c) => c.nim) };
    }
    case 'saveQuiz': {
      const input = a0 as { id?: string; sessionId?: string };
      const classId = input?.id ? await classOfQuiz(input.id) : input?.sessionId ? await classOfSession(input.sessionId) : undefined;
      return { ...plan, classId, sessionId: input?.sessionId, quizId: input?.id };
    }
    case 'deleteQuiz':
    case 'setQuizStatus':
    case 'startQuiz':
    case 'reportViolation':
    case 'submitQuiz': {
      const quiz = await tx.get(db.doc(`quizzes/${String(a0)}`));
      return { ...plan, quizId: String(a0), classId: quiz.get('classId'), sessionId: quiz.get('sessionId'), attendance: action === 'startQuiz', grades: true, quizAttempts: true };
    }
    case 'allowReentry':
    case 'gradeAnswer': {
      const attempt = await tx.get(db.doc(`quizAttempts/${String(a0)}`));
      const quiz = await tx.get(db.doc(`quizzes/${attempt.get('quizId')}`));
      return { ...plan, quizId: quiz.id, classId: quiz.get('classId'), grades: true, quizAttempts: true, nims: [attempt.get('nim')] };
    }
    case 'createClass': {
      const input = a0 as { assistantNims?: string[]; studentNims?: string[] };
      return { ...plan, allCourses: true, nims: [...(input?.assistantNims ?? []), ...(input?.studentNims ?? [])] };
    }
    case 'setRole':
    case 'updateUser':
      return { ...plan, nims: [String(a0)] };
    case 'setClassAssistants':
      return { ...plan, classId: str(a0), nims: ((args[1] as string[]) ?? []).map(String) };
    case 'setAssistantClasses':
      return { ...plan, allClasses: true, nims: [String(a0)] };
    case 'importUsers': {
      const rows = ((a0 as unknown as { nim?: string }[]) ?? []).slice(0, 100);
      return { ...plan, allClasses: true, nims: rows.map((r) => String(r?.nim ?? '')) };
    }
    case 'addUser':
      return { ...plan, nims: [String((a0 as { nim?: string })?.nim)] };
    case 'saveLab':
    case 'deleteLab':
      return plan;
    case 'createClasses':
    case 'setCoursePolicy':
      return { ...plan, allCourses: true };
    case 'moveStudent':
    case 'moveAssistant':
      return { ...plan, allClasses: true, nims: [String(a0)] };
    default:
      throw new HttpError(400, 'unknown_action');
  }
}

/** Loads the plan into a draft. Returns the draft, a deep "before" copy, and which collections were loaded. */
async function load(tx: Tx, db: Db, plan: Plan, meNim: string) {
  const s = emptyState();
  const loaded = new Set<keyof DemoState>(['users', 'labs', 'log', 'notifications']);
  const docs = (snap: { docs: { id: string; data: () => Doc }[] }) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  let cls: ClassGroup | undefined;
  if (plan.classId) {
    const c = await tx.get(db.doc(`classes/${plan.classId}`));
    if (!c.exists) throw new HttpError(404, 'class_not_found');
    cls = { ...(c.data() as ClassGroup), id: c.id };
    s.classes = [cls];
    loaded.add('classes');
    const course = await tx.get(db.doc(`courses/${cls.courseId}`));
    if (course.exists) s.courses = [{ ...(course.data() as DemoState['courses'][number]), id: course.id }];
    loaded.add('courses');
    s.sessions = docs(await tx.get(db.collection('sessions').where('classId', '==', cls.id))) as unknown as DemoState['sessions'];
    loaded.add('sessions');
    s.assignments = docs(await tx.get(db.collection('assignments').where('classId', '==', cls.id))) as unknown as DemoState['assignments'];
    loaded.add('assignments');
    // Quizzes with their answer keys merged back in.
    const [quizzes, keys] = await Promise.all([
      tx.get(db.collection('quizzes').where('classId', '==', cls.id)),
      tx.get(db.collection('quizKeys').where('classId', '==', cls.id)),
    ]);
    const keyMap = new Map(keys.docs.map((k) => [k.id, (k.get('keys') ?? {}) as Record<string, { correct?: number; answerKey?: string }>]));
    s.quizzes = quizzes.docs.map((q) => {
      const data = strip(q.data()) as unknown as Quiz;
      const k = keyMap.get(q.id) ?? {};
      return { ...data, id: q.id, questions: data.questions.map((qq) => ({ ...qq, ...(k[qq.id] ?? {}) })) };
    });
    loaded.add('quizzes');
    const secrets = await tx.get(db.collection('sessionSecrets').where('classId', '==', cls.id));
    s.qrSecrets = Object.fromEntries(secrets.docs.map((d) => [d.id, String(d.get('secret'))]));
    loaded.add('qrSecrets');
  }
  if (plan.allClasses && !plan.classId) {
    s.classes = docs(await tx.get(db.collection('classes'))) as unknown as DemoState['classes'];
    loaded.add('classes');
    s.courses = docs(await tx.get(db.collection('courses'))) as unknown as DemoState['courses'];
    loaded.add('courses');
  }
  if (plan.allCourses) {
    s.courses = docs(await tx.get(db.collection('courses'))) as unknown as DemoState['courses'];
    loaded.add('courses');
  }
  if (plan.allLabs) {
    s.labs = docs(await tx.get(db.collection('labs'))) as unknown as DemoState['labs'];
  }
  if (plan.attendance && plan.sessionId) {
    s.attendance = docs(await tx.get(db.collection('attendance').where('sessionId', '==', plan.sessionId))).map(strip) as unknown as DemoState['attendance'];
    loaded.add('attendance');
    // Lateness bills of this meeting: issued, voided or reopened together with attendance.
    s.fines = docs(await tx.get(db.collection('fines').where('sessionId', '==', plan.sessionId))).map((f) => ({ ...strip(f), classId: (f as Doc).classId })) as unknown as DemoState['fines'];
    loaded.add('fines');
  }
  if (plan.leaves) {
    const q = plan.leaveId ? await tx.get(db.collection('leaves').where('__name__', '==', db.doc(`leaves/${plan.leaveId}`))) : await tx.get(db.collection('leaves').where('sessionId', '==', plan.sessionId ?? ''));
    s.leaves = docs(q).map(strip) as unknown as DemoState['leaves'];
    loaded.add('leaves');
  }
  if (plan.grades && cls) {
    // Published scores live in `grades` (praktikan may read their own); drafts in `gradeDrafts` (staff only).
    const [g, d] = await Promise.all([
      tx.get(db.collection('grades').where('classId', '==', cls.id)),
      tx.get(db.collection('gradeDrafts').where('classId', '==', cls.id)),
    ]);
    s.grades = Object.fromEntries([...g.docs, ...d.docs].map((x) => [x.id, Number(x.get('score'))]));
    loaded.add('grades');
  }
  if (plan.notes && cls) {
    s.notes = docs(await tx.get(db.collection('notes').where('classId', '==', cls.id))).map(strip).map((n) => ({ ...n, classId: cls!.id })) as unknown as DemoState['notes'];
    loaded.add('notes');
  }
  if (plan.reviews && plan.sessionId) {
    s.reviews = docs(await tx.get(db.collection('reviews').where('sessionId', '==', plan.sessionId))) as unknown as DemoState['reviews'];
    loaded.add('reviews');
  }
  if (plan.cover && cls) {
    const cover = await tx.get(db.doc(`classCovers/${cls.id}`));
    s.classCovers = cover.exists ? [{ id: cover.id, classId: cls.id, dataUrl: String(cover.get('dataUrl') ?? '') }] : [];
    loaded.add('classCovers');
  }
  if (plan.quizAttempts && plan.quizId) {
    s.quizAttempts = docs(await tx.get(db.collection('quizAttempts').where('quizId', '==', plan.quizId))).map(strip) as unknown as DemoState['quizAttempts'];
    loaded.add('quizAttempts');
  }

  // People: the caller, the class, and anyone the action names.
  const nims = new Set([meNim, ...plan.nims.filter(Boolean), ...(cls ? [...cls.assistantNims, ...cls.studentNims] : [])]);
  const refs = [...nims].filter((n) => /^[\w.-]{3,40}$/.test(n)).map((n) => db.doc(`users/${n}`));
  const users = refs.length ? await tx.getAll(...refs) : [];
  s.users = users.filter((u) => u.exists).map((u) => ({ ...(u.data() as User), nim: u.id }));

  // Newest audit entry only (meta/auditHead points to it): new entries chain onto its hash.
  const head = await tx.get(db.doc('meta/auditHead'));
  const lastId = head.get('lastId') as string | undefined;
  const last = lastId ? await tx.get(db.doc(`log/${lastId}`)) : null;
  s.log = last?.exists ? [{ ...(strip(last.data()!) as unknown as AuditEntry), id: last.id }] : [];

  return { state: s, before: JSON.parse(JSON.stringify(s)) as DemoState, loaded, cls };
}

function authorize(action: ActionName, me: User, cls: ClassGroup | undefined) {
  const feature = FEATURE_ACTIONS[action];
  if (feature && !FEATURES[feature]) throw new HttpError(404, 'feature_off');
  if (CLIENT_ACTIONS.has(action)) throw new HttpError(400, 'client_action');
  if (STUDENT_ACTIONS.has(action)) {
    // Praktikan actions act on the caller, in a class they take as praktikan, whatever their role
    // (an asisten checking in to a course they take). Closing an overdue session: any member.
    if (!cls) return;
    const member = cls.studentNims.includes(me.nim) || (action === 'expireSession' && (me.role === 'SUPERADMIN' || cls.assistantNims.includes(me.nim)));
    if (!member) throw new HttpError(403, 'not_member');
    return;
  }
  if (me.role === 'SUPERADMIN') return;
  if (ADMIN_ACTIONS.has(action)) throw new HttpError(403, 'forbidden');
  if (me.role !== 'ASISTEN') throw new HttpError(403, 'forbidden');
  if (!cls || !cls.assistantNims.includes(me.nim)) throw new HttpError(403, 'not_class_staff');
}

/** Writes every changed document. Returns staff-change propagation work for after the commit. */
function writeChanges(tx: Tx, db: Db, before: DemoState, after: DemoState, loaded: Set<keyof DemoState>) {
  const classes = new Map(after.classes.map((c) => [c.id, c]));
  const staffOf = (classId?: string) => (classId ? (classes.get(classId)?.assistantNims ?? []) : []);
  const sessionClass = new Map(after.sessions.map((s) => [s.id, s.classId]));
  const assignmentClass = new Map(after.assignments.map((a) => [a.id, a.classId]));
  const quizClass = new Map(after.quizzes.map((q) => [q.id, q.classId]));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  const syncList = <T extends { id: string }>(key: keyof DemoState, coll: string, extra: (item: T) => Doc = () => ({}), canDelete = true) => {
    if (!loaded.has(key)) {
      // Not loaded: only additions are possible (e.g. notifications, check-in attempts).
      for (const item of after[key] as unknown as T[]) tx.set(db.doc(`${coll}/${item.id}`), { ...item, ...extra(item) });
      return;
    }
    const prev = new Map((before[key] as unknown as T[]).map((x) => [x.id, x]));
    const next = new Map((after[key] as unknown as T[]).map((x) => [x.id, x]));
    for (const [id, item] of next) if (!same(prev.get(id), item)) tx.set(db.doc(`${coll}/${id}`), { ...item, ...extra(item) });
    if (canDelete) for (const id of prev.keys()) if (!next.has(id)) tx.delete(db.doc(`${coll}/${id}`));
  };

  // nameLower: prefix search in the koordinator's user list.
  syncList<User & { id: string }>('users', 'users', (u) => ({ nameLower: String(u.name ?? '').toLowerCase() }), false);
  syncList('labs', 'labs');
  syncList('courses', 'courses', () => ({}), false);
  syncList('classes', 'classes', () => ({}), false);

  // classCount on everyone whose class membership changed ("belum masuk kelas" is classCount == 0).
  if (loaded.has('classes')) {
    const members = (c?: ClassGroup) => new Set(c ? [...c.studentNims, ...c.assistantNims] : []);
    const prevClasses = new Map(before.classes.map((c) => [c.id, c]));
    const delta = new Map<string, number>();
    const bump = (n: string, d: number) => delta.set(n, (delta.get(n) ?? 0) + d);
    for (const c of after.classes) {
      const was = members(prevClasses.get(c.id));
      const now = members(c);
      now.forEach((n) => !was.has(n) && bump(n, 1));
      was.forEach((n) => !now.has(n) && bump(n, -1));
    }
    for (const c of before.classes) if (!classes.has(c.id)) members(c).forEach((n) => bump(n, -1));
    for (const [n, d] of delta) if (d) tx.set(db.doc(`users/${n}`), { classCount: FieldValue.increment(d) }, { merge: true });
  }
  syncList('sessions', 'sessions');
  syncList('assignments', 'assignments');
  syncList<{ id: string; sessionId: string }>('attendance', 'attendance', (a) => ({ classId: sessionClass.get(a.sessionId), staffNims: staffOf(sessionClass.get(a.sessionId)) }));
  syncList<{ id: string; sessionId: string }>('leaves', 'leaves', (l) => ({ classId: sessionClass.get(l.sessionId), staffNims: staffOf(sessionClass.get(l.sessionId)) }));
  syncList<{ id: string; sessionId: string }>('attempts', 'checkinAttempts', (a) => ({ classId: sessionClass.get(a.sessionId), staffNims: staffOf(sessionClass.get(a.sessionId)) }));
  syncList<{ id: string; quizId: string }>('quizAttempts', 'quizAttempts', (a) => ({ classId: quizClass.get(a.quizId), staffNims: staffOf(quizClass.get(a.quizId)) }));
  syncList<{ id: string; classId: string }>('notes', 'notes', (n) => ({ staffNims: staffOf(n.classId) }));
  // Fines are never deleted (a cancelled bill stays as VOID); payments are written by the payment routes only.
  syncList<{ id: string; classId: string }>('fines', 'fines', (f) => ({ staffNims: staffOf(f.classId) }), false);
  // Reviews: author + aslab only (no staffNims). Summaries: the class's asprak, without names.
  syncList('reviews', 'reviews');
  syncList<{ id: string; classId: string }>('reviewSummaries', 'reviewSummaries', (r) => ({ staffNims: staffOf(r.classId) }), false);
  syncList('classCovers', 'classCovers');

  // Notifications: never loaded on the server, so everything in the draft is new.
  for (const n of after.notifications) tx.set(db.doc(`notifications/${n.id}`), n);

  // Audit log: append-only.
  const known = new Set(before.log.map((e) => e.id));
  const added = after.log.filter((e) => !known.has(e.id));
  for (const e of added) tx.create(db.doc(`log/${e.id}`), { ...e, staffNims: staffOf(e.classId) });
  if (added.length) tx.set(db.doc('meta/auditHead'), { lastId: added[added.length - 1].id, hash: added[added.length - 1].hash });

  // Quizzes: questions go public without answers; answers go to quizKeys (staff only).
  if (loaded.has('quizzes')) {
    const prev = new Map(before.quizzes.map((q) => [q.id, q]));
    const next = new Map(after.quizzes.map((q) => [q.id, q]));
    for (const [id, quiz] of next) {
      if (same(prev.get(id), quiz)) continue;
      const keys: Record<string, { correct?: number; answerKey?: string }> = {};
      const questions = quiz.questions.map(({ correct, answerKey, ...rest }) => {
        keys[rest.id] = { ...(correct !== undefined ? { correct } : {}), ...(answerKey ? { answerKey } : {}) };
        return rest;
      });
      const staffNims = staffOf(quiz.classId);
      tx.set(db.doc(`quizzes/${id}`), { ...quiz, questions, staffNims });
      tx.set(db.doc(`quizKeys/${id}`), { classId: quiz.classId, staffNims, keys });
    }
    for (const id of prev.keys()) {
      if (next.has(id)) continue;
      tx.delete(db.doc(`quizzes/${id}`));
      tx.delete(db.doc(`quizKeys/${id}`));
    }
  }

  // Grades: a record keyed `${assignmentId}__${nim}`, in `grades` when its assignment is published
  // (the praktikan can read it) or `gradeDrafts` while it is a draft (staff only).
  if (loaded.has('grades')) {
    const published = new Map(after.assignments.map((a) => [a.id, isPublished(a)]));
    const wasPublished = new Map(before.assignments.map((a) => [a.id, isPublished(a)]));
    for (const [key, score] of Object.entries(after.grades)) {
      const [assignmentId, nim] = key.split('__');
      const pub = published.get(assignmentId) ?? true;
      if (before.grades[key] === score && wasPublished.get(assignmentId) === pub) continue;
      const classId = assignmentClass.get(assignmentId);
      tx.set(db.doc(`${pub ? 'grades' : 'gradeDrafts'}/${key}`), { assignmentId, nim, classId, score, staffNims: staffOf(classId) });
      tx.delete(db.doc(`${pub ? 'gradeDrafts' : 'grades'}/${key}`));
    }
    for (const key of Object.keys(before.grades)) {
      if (key in after.grades) continue;
      tx.delete(db.doc(`grades/${key}`));
      tx.delete(db.doc(`gradeDrafts/${key}`));
    }
  }

  // QR secrets of open sessions.
  for (const [sessionId, secret] of Object.entries(after.qrSecrets)) {
    if (before.qrSecrets[sessionId] === secret) continue;
    const classId = sessionClass.get(sessionId);
    tx.set(db.doc(`sessionSecrets/${sessionId}`), { secret, classId, staffNims: staffOf(classId) });
  }

  // Classes whose asisten changed: their records' access lists must follow.
  return before.classes
    .map((c) => ({ c, next: classes.get(c.id) }))
    .filter(({ c, next }) => next && !same(c.assistantNims, next.assistantNims))
    .map(({ next }) => ({ classId: next!.id, staffNims: next!.assistantNims }));
}

/** Actions after which a class's summary (attendance rate, progress, graded) may have changed. */
const STATS_ACTIONS = new Set<ActionName>([
  'closeSession', 'expireSession', 'overrideAttendance', 'reviewLeave', 'enroll', 'unenroll', 'createSessions', 'updateSession',
  'setGrades', 'addAssignment', 'updateAssignment', 'deleteAssignment', 'gradeAnswer', 'submitQuiz', 'importUsers', 'moveStudent',
]);

/** Recomputes classes/{id}.stats from the class's meetings and attendance (a few hundred reads, rare actions only). */
async function refreshClassStats(db: Db, classId: string) {
  const [cls, sessions, attendance, grade, draft] = await Promise.all([
    db.doc(`classes/${classId}`).get(),
    db.collection('sessions').where('classId', '==', classId).get(),
    db.collection('attendance').where('classId', '==', classId).get(),
    db.collection('grades').where('classId', '==', classId).limit(1).get(),
    db.collection('gradeDrafts').where('classId', '==', classId).limit(1).get(),
  ]);
  if (!cls.exists) return;
  const stats = computeClassStats(
    { studentNims: (cls.get('studentNims') as string[]) ?? [] },
    sessions.docs.map((d) => ({ id: d.id, status: d.get('status') })),
    attendance.docs.map((d) => ({ sessionId: d.get('sessionId'), nim: d.get('nim'), status: d.get('status') })),
    !grade.empty || !draft.empty,
  );
  await cls.ref.update({ stats });
}

async function propagateStaff(db: Db, classId: string, staffNims: string[]) {
  const writer = db.bulkWriter();
  for (const coll of CLASS_SCOPED) {
    const snap = await db.collection(coll).where('classId', '==', classId).get();
    for (const d of snap.docs) writer.update(d.ref, { staffNims });
  }
  await writer.close();
}

/** Lab photos arrive as data URIs (new) or `photo:<id>` (kept); stored one per doc in labPhotos. */
async function storeLabPhotos(db: Db, args: unknown[]) {
  const lab = args[0] as { id: string; photos?: string[] };
  if (!lab?.photos) return;
  const ids: string[] = [];
  for (const p of lab.photos.slice(0, 8)) {
    if (p.startsWith('photo:')) {
      ids.push(p.slice(6));
      continue;
    }
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(p) || p.length > 900_000) throw new HttpError(413, 'photo_too_large');
    const id = createHash('sha256').update(p).digest('hex').slice(0, 24);
    await db.doc(`labPhotos/${id}`).set({ labId: lab.id, dataUrl: p });
    ids.push(id);
  }
  lab.photos = ids;
}

export async function handleAct(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return json({ error: 'unauthenticated' }, 401);
  const app = getAdminApp();
  if (!app) return json({ error: 'server_not_configured' }, 503);

  let nim: string;
  try {
    ({ uid: nim } = await getAuth(app).verifyIdToken(token));
  } catch {
    return json({ error: 'unauthenticated' }, 401);
  }
  let body: { action?: ActionName; args?: unknown[] };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const action = body.action;
  const args = Array.isArray(body.args) ? body.args : [];
  if (!action) return json({ error: 'bad_request' }, 400);

  const db = getFirestore(app);
  const actions = createActions({
    nim,
    id: (prefix) => `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
    secret: () => randomBytes(16).toString('hex'),
    sentiment: sentimentOf,
  });
  const fn = (actions as unknown as Record<string, (...a: unknown[]) => (d: DemoState) => unknown>)[action];
  if (!fn) return json({ error: 'unknown_action' }, 400);

  try {
    if (action === 'saveLab') await storeLabPhotos(db, args);
    const outcome = await db.runTransaction(async (tx) => {
      const plan = await resolvePlan(tx, db, action, args);
      const { state, before, loaded, cls } = await load(tx, db, plan, nim);
      const me = state.users.find((u) => u.nim === nim);
      if (!me) throw new HttpError(403, 'no_profile');
      authorize(action, me, cls);
      const result = fn(...args)(state);
      const staffChanges = writeChanges(tx, db, before, state, loaded);
      // Notifications are never loaded on the server, so everything in the draft was created by this action.
      return {
        result,
        staffChanges,
        created: state.users.filter((u) => !before.users.some((b) => b.nim === u.nim)),
        notified: state.notifications,
        // Classes whose summary to refresh: the action's class, or every class an import touched.
        statsFor: STATS_ACTIONS.has(action)
          ? plan.classId
            ? [plan.classId]
            : state.classes.filter((c) => !same(before.classes.find((b) => b.id === c.id)?.studentNims, c.studentNims)).map((c) => c.id)
          : [],
      };
    });
    for (const classId of outcome.statsFor) await refreshClassStats(db, classId).catch((e) => console.warn('stats failed', classId, e));

    for (const change of outcome.staffChanges) await propagateStaff(db, change.classId, change.staffNims);
    // Koordinator-created staff accounts get an Auth login (they set their own password via reset email).
    const newLogins = action === 'addUser' ? [args[0] as User & { role: Role }] : action === 'importUsers' ? outcome.created : [];
    for (const u of newLogins) {
      if (!u.email) continue;
      await getAuth(app)
        .createUser({ uid: u.nim, email: u.email, displayName: u.name, password: randomBytes(18).toString('base64url') })
        .catch((e: { code?: string }) => {
          if (e.code !== 'auth/uid-already-exists' && e.code !== 'auth/email-already-exists') throw e;
        });
    }
    // Leave requests start with the keyword category; refine it with Gemini when configured.
    if (action === 'submitLeave' && typeof outcome.result === 'string') {
      const reason = String((args[0] as { reason?: string })?.reason ?? '');
      const category = await classifyReason(reason).catch(() => null);
      if (category) await db.doc(`leaves/${outcome.result}`).update({ category }).catch(() => undefined);
    }
    // Phones of the people just notified (best effort; never fails the action).
    await sendPush(outcome.notified).catch((e) => console.warn('push failed', e));
    return json({ result: outcome.result ?? null });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof ActionError) return json({ error: e.message }, 400);
    console.error('act failed', action, e);
    return json({ error: 'internal' }, 500);
  }
}
