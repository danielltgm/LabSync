import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  updatePassword,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { deleteField, doc, onSnapshot, updateDoc, writeBatch, type Firestore } from 'firebase/firestore';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { DISABLED_COLLECTIONS } from '@/config/features';
import { DEFAULT_SLOT, dropSlot, firebaseConfigured, firebaseSlot, newSlotName } from '@/firebase/client';
import { syncServerClock } from '@/hooks/use-now';
import { EARLY_OPEN_MIN } from '@/lib/attendance-rules';
import { devicePushToken } from '@/lib/push';
import { deviceSentiment } from '@/lib/sentiment/device';

import { forgetAccount, loadAccounts, rememberAccount, savedAccounts, setActiveSlot, useSavedAccounts, type SavedAccount } from './accounts';
import { createActions, type ActionName, type ActionSignatures } from './actions';
import { createDemoState, DEMO_ACCOUNTS, type DemoState } from './demo-seed';
import { cleanHomeLayout } from './home-layout';
import { LiveHub, specId, type Spec } from './live';
import { classesForUser, rolesOf } from './selectors';
import type {
  AppNotification,
  Assignment,
  Attendance,
  AuditEntry,
  CheckInAttempt,
  ClassCover,
  ClassGroup,
  Course,
  Fine,
  HomeLayout,
  Lab,
  LeaveRequest,
  NavSlot,
  Payment,
  Quiz,
  QuizAttempt,
  ReviewSummary,
  Session,
  SessionReview,
  StudentNote,
  User,
} from './types';

export type { NewClassInput, QuizInput } from './actions';
export type { SavedAccount } from './accounts';

/*
 * App data, live from Firestore. Reads are realtime subscriptions scoped to what the signed-in user
 * may see (matching firestore.rules); every change goes to the server (POST /api/act), which runs
 * the shared logic in src/data/actions.ts and writes the result. The UI reads `state` with the
 * same shape the demo used, so screens and selectors didn't change.
 */

export interface Toast {
  id: number;
  title: string;
  body?: string;
  tone?: 'default' | 'success' | 'danger' | 'push';
  href?: string;
}

/** Every action returns a promise of what the server returned. */
type AsyncActions = { [K in ActionName]: (...args: Parameters<ActionSignatures[K]>) => Promise<ReturnType<ActionSignatures[K]>> };

export interface RegisterInput {
  nim: string;
  name: string;
  email: string;
  password: string;
}

interface StoreValue extends AsyncActions {
  /** Auth and the first data snapshots have arrived. */
  ready: boolean;
  /** Firebase isn't configured in this build (missing EXPO_PUBLIC_FIREBASE_*). */
  offline: boolean;
  /** Demo mode (EXPO_PUBLIC_DEMO_MODE=1): sample data in memory, no Firebase, any password. */
  demo: boolean;
  state: DemoState;
  me: User | null;
  /** Signed in but no profile document (account exists only in Auth). */
  missingProfile: boolean;
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  /** NIM/NIP or email + password. Throws an Error whose message is a short code. */
  login: (identifier: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** Signs out the current account. Another account still signed in on this device opens next. */
  logout: () => Promise<void>;
  /** Signs out every account on this device. */
  logoutAll: () => Promise<void>;
  /** Accounts signed in on this device, the current one included. */
  accounts: SavedAccount[];
  /** Opens another signed-in account; no password needed. */
  switchAccount: (nim: string) => Promise<void>;
  /** Shows the login screen to sign in one more account, keeping the current one signed in. */
  addAccount: () => void;
  /** Leaves the add-account login and goes back to the account it started from. */
  cancelAddAccount: () => void;
  /** The login screen is open to add an account (someone is still signed in underneath). */
  adding: boolean;
  /** Name of the account being opened while switching (shown on the boot screen). */
  switchingTo: string | null;
  /** Registers (enabled) or removes this device's push token for every account signed in here. */
  syncPushDevice: (device: { token: string; platform: string }, enabled: boolean) => Promise<void>;
  /** Which kinds of notifications ping this account's phones. */
  savePushPrefs: (prefs: { sessionOpened: boolean; schedule: boolean; leave: boolean; payment: boolean }) => Promise<void>;
  /** Changes the signed-in account's password (needs the current one). Throws a short code. */
  changePassword: (current: string, next: string) => Promise<void>;
  /** Extra live reads for one screen (see src/data/use-live.ts). Demo: everything is already in memory. */
  live: LiveApi;
  /**
   * Starts paying a fine: the server creates the Midtrans transaction and returns the payment page.
   * The bill's status changes only when Midtrans confirms it to the server (webhook), never here.
   */
  payFine: (fineId: string, returnUrl?: string) => Promise<{ orderId: string; redirectUrl: string } | null>;
  /** Asks the server to re-check a payment with Midtrans (after returning from the payment page). */
  checkPayment: (orderId: string) => Promise<void>;
}

export interface LiveApi {
  /** Starts a listener feeding `key`; returns the release function. */
  watch: (key: LiveKey, spec: Spec) => () => void;
  isLoaded: (key: LiveKey, spec: Spec) => boolean;
  /** Firestore of the signed-in account (null in demo mode). */
  db: Firestore | null;
}

const StoreContext = createContext<StoreValue | null>(null);

/** API routes live next to the web app; native builds call the deployed web app. */
const API_BASE = Platform.OS === 'web' ? '' : (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');

const EMPTY: DemoState = {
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

/** Raw collections as they arrive from Firestore. */
interface Raw {
  me?: (User & { navSlots?: NavSlot[]; home?: HomeLayout }) | null;
  users: User[];
  labs: (Lab & { photos?: string[] })[];
  labPhotos: { id: string; labId: string; dataUrl: string }[];
  courses: Course[];
  classes: ClassGroup[];
  sessions: Session[];
  attendance: Attendance[];
  leaves: LeaveRequest[];
  attempts: CheckInAttempt[];
  notifications: AppNotification[];
  assignments: Assignment[];
  grades: { id: string; score: number }[];
  log: AuditEntry[];
  quizzes: Quiz[];
  quizKeys: { id: string; keys: Record<string, { correct?: number; answerKey?: string }> }[];
  quizAttempts: QuizAttempt[];
  secrets: { id: string; secret: string }[];
  gradeDrafts: { id: string; score: number }[];
  notes: StudentNote[];
  fines: Fine[];
  payments: Payment[];
  reviews: SessionReview[];
  reviewSummaries: ReviewSummary[];
  classCovers: ClassCover[];
}


const RAW_EMPTY: Omit<Raw, 'me'> = {
  users: [],
  labs: [],
  labPhotos: [],
  courses: [],
  classes: [],
  sessions: [],
  attendance: [],
  leaves: [],
  attempts: [],
  notifications: [],
  assignments: [],
  grades: [],
  log: [],
  quizzes: [],
  quizKeys: [],
  quizAttempts: [],
  secrets: [],
  gradeDrafts: [],
  notes: [],
  fines: [],
  payments: [],
  reviews: [],
  reviewSummaries: [],
  classCovers: [],
};

type Key = keyof Omit<Raw, 'me'>;
type Doc = Record<string, unknown>;

/**
 * Live data as it arrives: per collection, the documents of each listener (source). Tagged with the
 * NIM it was loaded for; anything else is ignored (no leaks across account switches).
 */
interface Feed {
  owner: string | null;
  me?: Raw['me'];
  data: Partial<Record<Key, Record<string, Doc[]>>>;
  /** Sources that have answered at least once. */
  loaded: string[];
}
const FEED_EMPTY: Feed = { owner: null, data: {}, loaded: [] };

export type LiveKey = Key;
export const srcOf = (key: Key, spec: Spec) => `${key}|${specId(spec)}`;

function applySource(f: Feed, srcId: string, docs: Doc[] | null): Partial<Feed> {
  const key = srcId.split('|')[0] as Key;
  const byKey = { ...(f.data[key] ?? {}) };
  if (docs) byKey[srcId] = docs;
  else delete byKey[srcId];
  const loaded = docs ? (f.loaded.includes(srcId) ? f.loaded : [...f.loaded, srcId]) : f.loaded.filter((x) => x !== srcId);
  return { data: { ...f.data, [key]: byKey }, loaded };
}

/** Every listener's documents for a key, one per id. */
function mergeFeed(f: Feed | null): Raw {
  const out = { ...RAW_EMPTY, me: f?.me } as Raw;
  if (!f) return out;
  for (const key of Object.keys(f.data) as Key[]) {
    const byId = new Map<string, Doc>();
    for (const docs of Object.values(f.data[key] ?? {})) for (const d of docs) byId.set(String(d.id), d);
    (out as unknown as Record<Key, Doc[]>)[key] = [...byId.values()];
  }
  return out;
}

const notificationsSpec = (nim: string): Spec => ({ coll: 'notifications', where: [['nim', '==', nim]], orderBy: ['createdAt', 'desc'], limit: 60 });

/**
 * Base listeners of an account. Everyone: rooms, courses, staff profiles, open meetings (map),
 * own records and notifications, own classes and their meetings. Asisten (and a koordinator who
 * also teaches): the records of the classes they teach and the people in them. The koordinator's
 * wider views load per screen (useClassScope, pages, counts).
 */
function baseSpecs(nim: string, role: User['role'], staffIds: string[], studentIds: string[], taughtPeople: string[]): [Key, Spec][] {
  const own = (coll: string): Spec => ({ coll, where: [['nim', '==', nim]] });
  const staffed = (coll: string): Spec => ({ coll, where: [['staffNims', 'array-contains', nim]] });
  const specs: [Key, Spec][] = [
    ['labs', { coll: 'labs' }],
    ['labPhotos', { coll: 'labPhotos' }],
    ['courses', { coll: 'courses' }],
    ['users', { coll: 'users', where: [['role', 'in', ['ASISTEN', 'SUPERADMIN']]] }],
    ['sessions', { coll: 'sessions', where: [['status', '==', 'DIBUKA']] }],
    ['notifications', notificationsSpec(nim)],
    ['attendance', own('attendance')],
    ['leaves', own('leaves')],
    ['attempts', own('checkinAttempts')],
    ['grades', own('grades')],
    ['quizAttempts', own('quizAttempts')],
    ['notes', { coll: 'notes', where: [['nim', '==', nim], ['visibility', '==', 'PRAKTIKAN']] }],
    // Own fines and payment history: kept by the server, so they survive closing the app.
    ['fines', own('fines')],
    ['payments', { coll: 'payments', where: [['nim', '==', nim]], orderBy: ['createdAt', 'desc'], limit: 50 }],
    // Own meeting reviews (to show "ulasanmu" and stop asking once given).
    ['reviews', own('reviews')],
  ];
  if (role === 'SUPERADMIN') {
    specs.push(
      ['classes', { coll: 'classes' }],
      ['leaves', { coll: 'leaves', where: [['decision', '==', 'pending']] }],
      ['log', { coll: 'log', orderBy: ['at', 'desc'], limit: 40 }],
    );
  } else {
    specs.push(
      ['classes', { coll: 'classes', where: [['studentNims', 'array-contains', nim]] }],
      ['classes', { coll: 'classes', where: [['assistantNims', 'array-contains', nim]] }],
    );
  }
  if (role !== 'PRAKTIKAN') {
    specs.push(
      ['attendance', staffed('attendance')],
      ['leaves', staffed('leaves')],
      ['attempts', staffed('checkinAttempts')],
      ['grades', staffed('grades')],
      ['gradeDrafts', staffed('gradeDrafts')],
      ['quizAttempts', staffed('quizAttempts')],
      ['quizzes', staffed('quizzes')],
      ['quizKeys', staffed('quizKeys')],
      ['secrets', staffed('sessionSecrets')],
      ['notes', staffed('notes')],
      ['fines', staffed('fines')],
      // Anonymous review summaries of the meetings they teach.
      ['reviewSummaries', staffed('reviewSummaries')],
    );
    if (role === 'ASISTEN') specs.push(['log', { coll: 'log', where: [['staffNims', 'array-contains', nim]], orderBy: ['at', 'desc'], limit: 40 }]);
    if (taughtPeople.length) specs.push(['users', { coll: 'users', ids: taughtPeople }]);
  }
  const mineIds = [...new Set([...staffIds, ...studentIds])].sort();
  for (let i = 0; i < mineIds.length; i += 30) {
    const ids = mineIds.slice(i, i + 30);
    specs.push(['sessions', { coll: 'sessions', where: [['classId', 'in', ids]] }]);
    specs.push(['assignments', { coll: 'assignments', where: [['classId', 'in', ids]] }]);
    specs.push(['classCovers', { coll: 'classCovers', where: [['classId', 'in', ids]] }]);
  }
  // Quizzes of the classes this account takes part in as praktikan (drafts stay hidden).
  for (const id of studentIds) if (!staffIds.includes(id)) specs.push(['quizzes', { coll: 'quizzes', where: [['classId', '==', id], ['status', 'in', ['DIBUKA', 'DITUTUP']]] }]);
  // Features switched off in src/config/features.ts don't cost any reads.
  return specs.filter(([, spec]) => !DISABLED_COLLECTIONS.has(spec.coll));
}

/** On the phone, the free text of an izin or review is scored here, so the server doesn't have to. */
function withDeviceSentiment(action: ActionName, args: unknown[]): unknown[] {
  if (!deviceSentiment || (action !== 'submitLeave' && action !== 'submitReview')) return args;
  const input = args[0] as { reason?: string; comment?: string };
  const sentiment = deviceSentiment((action === 'submitLeave' ? input.reason : input.comment) ?? '');
  return sentiment ? [{ ...input, sentiment }, ...args.slice(1)] : args;
}

const DEMO_LIVE: LiveApi = { watch: () => () => undefined, isLoaded: () => true, db: null };

const errorCode = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** EXPO_PUBLIC_DEMO_MODE=1 runs the app on sample data in memory (screenshots, showcases, offline demos). */
export const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === '1';

export function DemoStoreProvider({ children }: { children: ReactNode }) {
  return DEMO_MODE ? <LocalStoreProvider>{children}</LocalStoreProvider> : <FirebaseStoreProvider>{children}</FirebaseStoreProvider>;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Demo accounts share the device's account list under their own slot names. */
const DEMO_SLOT = 'demo:';
const isDemoSlot = (slot: string | null | undefined) => !!slot?.startsWith(DEMO_SLOT);
const summary = (slot: string, u: User, roles?: User['role'][]): SavedAccount => ({ slot, nim: u.nim, name: u.name, role: u.role, ...(roles ? { roles } : {}), email: u.email });

/** Who to start as on web: `?as=praktikan|asisten|admin` (or a NIM). Otherwise the last account used. */
function demoNimFromUrl(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const as = new URLSearchParams(window.location.search).get('as');
    return as ? (DEMO_ACCOUNTS[as as keyof typeof DEMO_ACCOUNTS] ?? as) : null;
  } catch {
    return null;
  }
}

/**
 * Demo data lives outside React: the same shared actions (src/data/actions.ts) run on an in-memory
 * copy of the sample data, so every screen and flow works without Firebase. Nothing is saved;
 * a reload starts over.
 */
function createLocalData() {
  let state: DemoState | null = null;
  let counter = 0;
  const listeners = new Set<() => void>();
  const get = () => (state ??= createDemoState());
  return {
    get,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Demo-only changes outside the shared actions (simulated payments). */
    mutate: (fn: (draft: DemoState) => void) => {
      const draft = clone(get());
      fn(draft);
      state = draft;
      listeners.forEach((l) => l());
    },
    run: (nim: string, name: ActionName, args: unknown[]) => {
      const actions = createActions({
        nim,
        id: (prefix) => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`,
        secret: () => Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2),
        // Demo on a phone scores izin and reviews like the real app does; demo on web skips it.
        sentiment: deviceSentiment ?? undefined,
      });
      const fn = (actions as unknown as Record<string, (...a: unknown[]) => (d: DemoState) => unknown>)[name];
      const draft = clone(get());
      const result = fn(...args)(draft);
      state = draft;
      listeners.forEach((l) => l());
      return result;
    },
  };
}
const localData = DEMO_MODE ? createLocalData() : null;
const ACTION_NAMES = Object.keys(createActions({ nim: '', id: () => '', secret: () => '' })) as ActionName[];

function LocalStoreProvider({ children }: { children: ReactNode }) {
  const data = localData!;
  const state = useSyncExternalStore(data.subscribe, data.get, data.get);
  const known = (n: string | null | undefined) => (n && data.get().users.some((u) => u.nim === n) ? n : null);
  // Server render and first client render must match (no window on the server), so the
  // account is picked after mount: `?as=` on web, else the last demo account on this device.
  const [nim, setNim] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  /** While adding an account: who to go back to on cancel. */
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const all = useSavedAccounts();
  const accounts = useMemo(() => all.filter((a) => isDemoSlot(a.slot)), [all]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Reopen the last demo account used on this device.
  useEffect(() => {
    void loadAccounts().then((r) => {
      const fromUrl = known(demoNimFromUrl());
      if (fromUrl) setNim(fromUrl);
      else if (isDemoSlot(r.active)) setNim(known(r.active!.slice(DEMO_SLOT.length)));
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Whoever is signed in joins the device's account list.
  const meUser = nim ? state.users.find((u) => u.nim === nim) : undefined;
  useEffect(() => {
    if (meUser && loaded) rememberAccount(summary(DEMO_SLOT + meUser.nim, meUser, rolesOf(data.get(), meUser)));
  }, [meUser, loaded, data, state]);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 4200);
  }, []);

  const value = useMemo<StoreValue>(() => {
    const me = nim ? (state.users.find((u) => u.nim === nim) ?? null) : null;
    const run = async (name: ActionName, args: unknown[]) => {
      if (!nim) throw new Error('unauthenticated');
      try {
        return data.run(nim, name, args);
      } catch (e) {
        const code = errorCode(e);
        toast({ title: ERROR_TEXT[code] ?? 'Gagal menyimpan.', body: ERROR_TEXT[code] ? undefined : code, tone: 'danger' });
        throw e instanceof Error ? e : new Error(errorCode(e));
      }
    };
    const actions = Object.fromEntries(
      ACTION_NAMES.map((n) => [
        n,
        (...args: unknown[]) => {
          const p = run(n, args);
          p.catch(() => undefined);
          return p;
        },
      ]),
    ) as unknown as AsyncActions;
    const signIn = (next: string | null) => {
      setReturnTo(null);
      setNim(next);
      if (!next) setActiveSlot(null);
    };
    return {
      ...actions,
      ready: loaded,
      offline: false,
      demo: true,
      state,
      me,
      missingProfile: false,
      toasts,
      toast,
      dismissToast: (id) => setToasts((all) => all.filter((t) => t.id !== id)),
      // Any password works. Accepts a sample NIM/NIP, a sample email, or a role name.
      login: async (identifier) => {
        const id = identifier.trim().toLowerCase();
        const byRole = DEMO_ACCOUNTS[id as keyof typeof DEMO_ACCOUNTS];
        const user = state.users.find((u) => u.nim === (byRole ?? id) || u.email?.toLowerCase() === id);
        if (!user) throw new Error('invalid_credentials');
        signIn(user.nim);
      },
      register: async () => {
        throw new Error('demo_mode');
      },
      resetPassword: async () => undefined,
      logout: async () => {
        if (!nim) return signIn(null);
        forgetAccount(DEMO_SLOT + nim);
        signIn(accounts.find((a) => a.nim !== nim)?.nim ?? null);
      },
      logoutAll: async () => {
        accounts.forEach((a) => forgetAccount(a.slot));
        signIn(null);
      },
      accounts,
      switchAccount: async (next) => {
        if (accounts.some((a) => a.nim === next)) signIn(next);
      },
      addAccount: () => {
        if (!nim) return;
        setReturnTo(nim);
        setNim(null);
      },
      cancelAddAccount: () => {
        if (returnTo) signIn(returnTo);
      },
      adding: !!returnTo,
      switchingTo: null,
      syncPushDevice: async () => undefined,
      savePushPrefs: async () => undefined,
      changePassword: async (current, next) => {
        if (!current) throw new Error('wrong_password');
        if (next.length < 8) throw new Error('weak_password');
      },
      live: DEMO_LIVE,
      // Demo: no gateway. The payment settles at once so the flow can be shown offline.
      payFine: async (fineId) => {
        const orderId = `DEMO-${Date.now().toString(36)}`;
        data.mutate((d) => {
          const fine = d.fines.find((f) => f.id === fineId);
          if (!fine || (fine.status !== 'UNPAID' && fine.status !== 'PENDING')) return;
          const now = Date.now();
          fine.status = 'PAID';
          fine.paidAt = now;
          fine.orderId = orderId;
          d.payments = [{ id: orderId, fineId, sessionId: fine.sessionId, classId: fine.classId, nim: fine.nim, amount: fine.amount, status: 'SUCCESS', gatewayStatus: 'settlement', method: 'qris', createdAt: now, updatedAt: now, settledAt: now }, ...d.payments];
          d.notifications = [{ id: `n-${orderId}`, nim: fine.nim, type: 'PAYMENT_SUCCESS', title: 'Pembayaran berhasil', body: 'Mode demo: pembayaran disimulasikan.', href: `/tagihan/${fineId}`, createdAt: now }, ...d.notifications];
        });
        toast({ title: 'Mode demo', body: 'Pembayaran disimulasikan, tagihan jadi lunas.', tone: 'success' });
        return null;
      },
      checkPayment: async () => undefined,
    };
  }, [data, nim, state, toasts, toast, loaded, accounts, returnTo]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

function FirebaseStoreProvider({ children }: { children: ReactNode }) {
  /** Firebase app (slot) of the account on screen. null until the device's account list is read. */
  const [slot, setSlot] = useState<string | null>(null);
  const fb = useMemo(() => (slot ? firebaseSlot(slot) : null), [slot]);
  /** Auth state, tagged with the slot it came from so a switch never shows the previous account. */
  const [authState, setAuthState] = useState<{ slot: string; nim: string | null } | null>(null);
  const authReady = !firebaseConfigured || (!!slot && authState?.slot === slot);
  const nim = slot && authState?.slot === slot ? authState.nim : null;
  /** Adding an account: `pending` is the empty slot being signed in, `from` the one to go back to. */
  const [returnTo, setReturnTo] = useState<{ from: string; pending: string } | null>(null);
  const adding = !!slot && returnTo?.pending === slot && !nim;
  /** Last switch target; shown on the boot screen until that account's data is in. */
  const [switchTarget, setSwitchTarget] = useState<{ slot: string; name: string } | null>(null);
  const all = useSavedAccounts();
  const accounts = useMemo(() => all.filter((a) => !isDemoSlot(a.slot)), [all]);
  const [feed, setFeed] = useState<Feed>(FEED_EMPTY);
  /** Updates the live data for `forNim`, starting fresh when it belonged to someone else. */
  const patchFeed = useCallback((forNim: string, fn: (f: Feed) => Partial<Feed>) => {
    setFeed((f) => {
      const base: Feed = f.owner === forNim ? f : { ...FEED_EMPTY, owner: forNim };
      return { ...base, ...fn(base) };
    });
  }, []);
  const mine = feed.owner === nim && nim ? feed : null;
  const raw = useMemo<Raw>(() => mergeFeed(mine), [mine]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seenNotifications = useRef<Set<string> | null>(null);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 4200);
  }, []);

  // Open the account used last on this device (accounts from before multi-account sit in the default slot).
  useEffect(() => {
    if (!firebaseConfigured) return;
    void loadAccounts().then((r) => setSlot((cur) => cur ?? (r.active && !isDemoSlot(r.active) ? r.active : DEFAULT_SLOT)));
  }, []);

  // Server clock: on start, every 5 minutes, and when the app comes back to the foreground.
  useEffect(() => {
    if (!firebaseConfigured) return;
    void syncServerClock(API_BASE);
    const id = setInterval(() => void syncServerClock(API_BASE), 5 * 60_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void syncServerClock(API_BASE));
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);

  // Auth state of the active slot.
  useEffect(() => {
    if (!fb) return;
    return onAuthStateChanged(fb.auth, (user) => {
      const saved = savedAccounts();
      const known = saved.some((a) => a.slot === fb.name);
      // Signed in to an account that already has a session here (added twice): use that one instead.
      const existing = user && !known ? saved.find((a) => a.nim === user.uid && a.slot !== fb.name && !isDemoSlot(a.slot)) : undefined;
      if (existing) {
        setReturnTo(null);
        setSlot(existing.slot);
        setActiveSlot(existing.slot);
        void signOut(fb.auth).finally(() => dropSlot(fb.name));
        return;
      }
      // A saved account whose session ended (password changed, revoked) leaves the list; its login shows.
      if (!user && known) forgetAccount(fb.name);
      setAuthState({ slot: fb.name, nim: user?.uid ?? null });
    });
  }, [fb]);

  // Own profile first: the role decides which queries the rules allow.
  useEffect(() => {
    if (!fb || !nim) return;
    seenNotifications.current = null;
    return onSnapshot(
      doc(fb.db, 'users', nim),
      (snap) => patchFeed(nim, () => ({ me: snap.exists() ? ({ ...(snap.data() as User), nim: snap.id } as Raw['me']) : null })),
      () => patchFeed(nim, () => ({ me: null })),
    );
  }, [fb, nim, patchFeed]);

  const role = raw.me?.role;

  // Live listeners for this account, shared by the base subscriptions and by screens (useWatch).
  const hub = useMemo(
    () =>
      fb && nim
        ? new LiveHub(
            fb.db,
            (srcId, docs) => patchFeed(nim, (f) => applySource(f, srcId, docs)),
            (srcId, code) => console.warn(`live ${srcId.split('|')[0]} failed`, code),
          )
        : null,
    [fb, nim, patchFeed],
  );
  useEffect(() => () => hub?.dispose(), [hub]);

  // What every screen needs, scoped to this account: its classes, their meetings and people, its
  // own records, and (asisten) the records of the classes it teaches. Never the whole database.
  const myClasses = raw.classes;
  const staffIds = myClasses.filter((c) => nim && c.assistantNims.includes(nim)).map((c) => c.id).sort();
  const studentIds = myClasses.filter((c) => nim && c.studentNims.includes(nim)).map((c) => c.id).sort();
  const taughtPeople = [...new Set(myClasses.filter((c) => nim && c.assistantNims.includes(nim)).flatMap((c) => c.studentNims))].sort();
  const baseKey = JSON.stringify([role, staffIds, studentIds, taughtPeople]);
  const base = useMemo(
    () => (nim && role ? baseSpecs(nim, role, staffIds, studentIds, taughtPeople) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nim, baseKey],
  );
  useEffect(() => {
    if (!hub) return;
    const releases = base.map(([key, spec]) => hub.acquire(srcOf(key, spec), spec));
    return () => releases.forEach((r) => r());
  }, [hub, base]);

  // Toast new notifications for me (not the ones already there when the app opened).
  const notifSrc = nim ? srcOf('notifications', notificationsSpec(nim)) : '';
  const notifLoaded = !!mine?.loaded.includes(notifSrc);
  useEffect(() => {
    if (!notifLoaded) return;
    const seen = seenNotifications.current;
    if (seen) {
      for (const n of raw.notifications) {
        if (!seen.has(n.id) && !n.readAt) toast({ title: n.title, body: n.body, tone: 'push', href: n.href });
      }
    }
    seenNotifications.current = new Set(raw.notifications.map((n) => n.id));
  }, [raw.notifications, notifLoaded, toast]);

  // Assemble the app state the screens expect.
  const state = useMemo<DemoState>(() => {
    if (!raw.me) return EMPTY;
    const photos = new Map(raw.labPhotos.map((p) => [p.id, p.dataUrl]));
    const keys = new Map(raw.quizKeys.map((k) => [k.id, k.keys ?? {}]));
    const users = new Map(raw.users.map((u) => [u.nim ?? (u as unknown as { id: string }).id, u]));
    users.set(raw.me.nim, raw.me);
    return {
      ...EMPTY,
      users: [...users.values()].map((u) => ({ ...u, nim: u.nim ?? (u as unknown as { id: string }).id })),
      labs: raw.labs.map((l) => ({ ...l, photos: (l.photos ?? []).map((id) => photos.get(id)).filter((x): x is string => !!x) })),
      courses: raw.courses,
      classes: raw.classes,
      sessions: raw.sessions,
      attendance: raw.attendance,
      leaves: raw.leaves,
      attempts: raw.attempts,
      notifications: [...raw.notifications].sort((a, b) => b.createdAt - a.createdAt),
      assignments: raw.assignments,
      grades: Object.fromEntries([...raw.grades, ...raw.gradeDrafts].map((g) => [g.id, g.score])),
      notes: [...raw.notes].sort((a, b) => b.createdAt - a.createdAt),
      log: [...raw.log].sort((a, b) => (a.id < b.id ? -1 : 1)),
      quizzes: raw.quizzes.map((q) => {
        const k = keys.get(q.id) ?? {};
        return { ...q, questions: q.questions.map((qq) => ({ ...qq, ...(k[qq.id] ?? {}) })) };
      }),
      quizAttempts: raw.quizAttempts,
      fines: [...raw.fines].sort((a, b) => b.createdAt - a.createdAt),
      payments: [...raw.payments].sort((a, b) => b.createdAt - a.createdAt),
      reviews: raw.reviews,
      reviewSummaries: raw.reviewSummaries,
      classCovers: raw.classCovers,
      navPrefs: raw.me.navSlots?.length === 3 ? { [raw.me.nim]: raw.me.navSlots } : {},
      homePrefs: raw.me.home ? { [raw.me.nim]: raw.me.home } : {},
      qrSecrets: Object.fromEntries(raw.secrets.map((s) => [s.id, s.secret])),
    };
  }, [raw]);

  const me = raw.me ? (state.users.find((u) => u.nim === raw.me!.nim) ?? raw.me) : null;
  // Ready once the profile and every base listener (classes first, then their meetings) answered.
  const classSrcs = base.filter(([k]) => k === 'classes');
  const readyNow =
    authReady &&
    (!nim ||
      raw.me === null ||
      (!!raw.me && !!mine && classSrcs.length > 0 && base.every(([k, spec]) => mine.loaded.includes(srcOf(k, spec)))));
  // Once an account is ready it stays ready: a new class later only adds listeners in the background.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  if (readyNow && nim && raw.me && readyFor !== nim) setReadyFor(nim);
  const ready = readyNow || (!!nim && readyFor === nim && !!raw.me);

  // The signed-in account joins the device's account list (and becomes the one opened on launch).
  const profile = raw.me;
  // Its roles (from its classes) are remembered too, so the account list can show them all.
  const rolesKey = profile && ready ? rolesOf(raw, profile).join() : '';
  useEffect(() => {
    if (slot && profile && profile.nim === nim) rememberAccount(summary(slot, profile, rolesKey ? (rolesKey.split(',') as User['role'][]) : undefined));
  }, [slot, nim, profile, rolesKey]);

  const call = useCallback(
    async (action: ActionName, args: unknown[]) => {
      const user = fb?.auth.currentUser;
      if (!user) throw new Error('unauthenticated');
      // Room photos already stored go back as references, not as data.
      if (action === 'saveLab') {
        const byUrl = new Map(raw.labPhotos.map((p) => [p.dataUrl, p.id]));
        const lab = args[0] as Lab;
        args = [{ ...lab, photos: lab.photos.map((p) => (byUrl.has(p) ? `photo:${byUrl.get(p)}` : p)) }, ...args.slice(1)];
      }
      args = withDeviceSentiment(action, args);
      const res = await fetch(`${API_BASE}/api/act`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action, args }),
      });
      const body = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
      if (!res.ok) {
        const code = body.error ?? `http_${res.status}`;
        toast({ title: ERROR_TEXT[code] ?? 'Gagal menyimpan. Coba lagi.', body: ERROR_TEXT[code] ? undefined : code, tone: 'danger' });
        throw new Error(code);
      }
      return body.result;
    },
    [fb, raw.labPhotos, toast],
  );

  /** POST /api/pay as the signed-in account: { action: 'create', fineId } or { action: 'check', orderId }. */
  const payCall = useCallback(
    async (payload: Record<string, unknown>) => {
      const user = fb?.auth.currentUser;
      if (!user) throw new Error('unauthenticated');
      const res = await fetch(`${API_BASE}/api/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { orderId?: string; redirectUrl?: string; error?: string };
      if (!res.ok) {
        const code = body.error ?? `http_${res.status}`;
        toast({ title: ERROR_TEXT[code] ?? 'Pembayaran gagal dibuat. Coba lagi.', body: ERROR_TEXT[code] ? undefined : code, tone: 'danger' });
        throw new Error(code);
      }
      return body;
    },
    [fb, toast],
  );

  /** POST /api/push as the account in `slotName` (also works for accounts not on screen). */
  const pushCall = useCallback(async (slotName: string, body: Record<string, unknown>) => {
    const sl = firebaseSlot(slotName);
    if (!sl) return;
    await sl.auth.authStateReady();
    const user = sl.auth.currentUser;
    if (!user) return;
    await fetch(`${API_BASE}/api/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  }, []);
  /** Before an account signs out here, its phone stops getting its pushes. */
  const leaveDevice = useCallback(
    async (slots: string[]) => {
      const dev = await devicePushToken().catch(() => null);
      if (dev) await Promise.all(slots.map((sl) => pushCall(sl, { action: 'unregister', token: dev.token })));
    },
    [pushCall],
  );

  const value = useMemo<StoreValue>(() => {
    // Failures already show a toast; the no-op catch keeps fire-and-forget calls from raising
    // unhandled rejections, while callers that await still get the error.
    const server = <K extends ActionName>(name: K) =>
      ((...args: unknown[]) => {
        const p = call(name, args);
        p.catch(() => undefined);
        return p;
      }) as unknown as AsyncActions[K];
    const db = fb?.db;
    const direct: Pick<AsyncActions, 'markRead' | 'markAllRead' | 'setNavSlots' | 'setHomeLayout' | 'answerQuiz'> = {
      markRead: async (id) => {
        if (db) await updateDoc(doc(db, 'notifications', id), { readAt: Date.now() });
      },
      markAllRead: async () => {
        if (!db || !nim) return;
        const batch = writeBatch(db);
        for (const n of state.notifications) if (!n.readAt) batch.update(doc(db, 'notifications', n.id), { readAt: Date.now() });
        await batch.commit();
      },
      setNavSlots: async (slots) => {
        if (db && nim) await updateDoc(doc(db, 'users', nim), { navSlots: slots ?? [] });
      },
      setHomeLayout: async (layout) => {
        if (!db || !nim) return;
        const clean = layout ? cleanHomeLayout(layout) : null;
        await updateDoc(doc(db, 'users', nim), { home: clean ?? deleteField() });
      },
      answerQuiz: async (quizId, questionId, value) => {
        if (db && nim) await updateDoc(doc(db, 'quizAttempts', `${quizId}__${nim}`), { [`answers.${questionId}`]: value });
      },
    };
    const names: ActionName[] = [
      'checkIn', 'openSession', 'closeSession', 'expireSession', 'updateSession', 'createSessions', 'submitLeave', 'reviewLeave', 'overrideAttendance',
      'setClassLinks', 'setClassSettings', 'setClassTheme', 'submitReview', 'saveQuiz', 'deleteQuiz', 'setQuizStatus', 'startQuiz', 'reportViolation', 'submitQuiz', 'allowReentry',
      'gradeAnswer', 'saveLab', 'deleteLab', 'setRole', 'addUser', 'importUsers', 'updateUser', 'setClassAssistant', 'setClassAssistants', 'setAssistantClasses', 'createClass', 'addAssignment', 'updateAssignment',
      'deleteAssignment', 'saveNote', 'deleteNote', 'setGrades', 'enroll', 'unenroll', 'createClasses', 'setCoursePolicy', 'moveStudent', 'moveAssistant',
    ];
    const serverActions = Object.fromEntries(names.map((n) => [n, server(n)])) as unknown as Omit<AsyncActions, keyof typeof direct>;

    return {
      ...serverActions,
      ...direct,
      ready,
      offline: !firebaseConfigured,
      demo: false,
      state,
      me,
      missingProfile: !!nim && raw.me === null,
      toasts,
      toast,
      dismissToast: (id) => setToasts((all) => all.filter((t) => t.id !== id)),
      login: async (identifier, password) => {
        if (!fb) throw new Error('offline');
        const id = identifier.trim();
        try {
          if (id.includes('@')) {
            await signInWithEmailAndPassword(fb.auth, id, password);
            return;
          }
          const res = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nim: id, password }),
          });
          const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
          if (!res.ok || !body.token) throw new Error(body.error ?? 'invalid_credentials');
          await signInWithCustomToken(fb.auth, body.token);
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') throw new Error('invalid_credentials');
          if (code === 'auth/too-many-requests') throw new Error('too_many_attempts');
          throw e instanceof Error ? e : new Error(errorCode(e));
        }
      },
      register: async (input) => {
        if (!fb) throw new Error('offline');
        const res = await fetch(`${API_BASE}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? 'register_failed');
        await signInWithEmailAndPassword(fb.auth, input.email.trim().toLowerCase(), input.password);
      },
      resetPassword: async (email) => {
        if (!fb) throw new Error('offline');
        await sendPasswordResetEmail(fb.auth, email.trim());
      },
      logout: async () => {
        if (!fb) return;
        const current = fb.name;
        const next = accounts.find((a) => a.slot !== current);
        await leaveDevice([current]);
        forgetAccount(current);
        setReturnTo(null);
        await signOut(fb.auth);
        if (next) {
          setSwitchTarget({ slot: next.slot, name: next.name });
          setSlot(next.slot);
          setActiveSlot(next.slot);
        } else {
          setSlot(DEFAULT_SLOT);
          setActiveSlot(null);
        }
        void dropSlot(current);
      },
      logoutAll: async () => {
        const slots = new Set([...accounts.map((a) => a.slot), ...(fb ? [fb.name] : [])]);
        await leaveDevice([...slots]);
        accounts.forEach((a) => forgetAccount(a.slot));
        setReturnTo(null);
        await Promise.all([...slots].map((s) => firebaseSlot(s)).map((s) => (s ? signOut(s.auth).catch(() => undefined) : undefined)));
        setSlot(DEFAULT_SLOT);
        setActiveSlot(null);
        slots.forEach((s) => void dropSlot(s));
      },
      accounts,
      switchAccount: async (target) => {
        const next = accounts.find((a) => a.nim === target);
        if (!next || next.slot === slot) return;
        // Leaving the add-account login: its empty slot isn't needed.
        if (adding && slot) void dropSlot(slot);
        setReturnTo(null);
        setSwitchTarget({ slot: next.slot, name: next.name });
        setSlot(next.slot);
        setActiveSlot(next.slot);
      },
      addAccount: () => {
        if (!slot || !nim) return;
        const pending = newSlotName();
        setReturnTo({ from: slot, pending });
        setSlot(pending);
      },
      cancelAddAccount: () => {
        if (!adding || !returnTo) return;
        setReturnTo(null);
        setSlot(returnTo.from);
        void dropSlot(returnTo.pending);
      },
      adding,
      switchingTo: !ready && switchTarget?.slot === slot ? switchTarget.name : null,
      syncPushDevice: async (device, enabled) => {
        const targets = accounts.length ? accounts.map((a) => a.slot) : slot ? [slot] : [];
        await Promise.all(targets.map((sl) => pushCall(sl, enabled ? { action: 'register', ...device } : { action: 'unregister', token: device.token })));
      },
      savePushPrefs: async (prefs) => {
        if (slot && nim) await pushCall(slot, { action: 'prefs', prefs });
      },
      changePassword: async (current, next) => {
        const user = fb?.auth.currentUser;
        if (!user) throw new Error('unauthenticated');
        if (next.length < 8) throw new Error('weak_password');
        if (!user.email) throw new Error('no_email');
        try {
          await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code === 'auth/too-many-requests') throw new Error('too_many_attempts');
          throw new Error('wrong_password');
        }
        try {
          await updatePassword(user, next);
        } catch (e) {
          throw new Error((e as { code?: string }).code === 'auth/weak-password' ? 'weak_password' : 'change_failed');
        }
      },
      live: {
        watch: (key, spec) => (hub ? hub.acquire(srcOf(key, spec), spec) : () => undefined),
        isLoaded: (key, spec) => !!mine?.loaded.includes(srcOf(key, spec)),
        db: fb?.db ?? null,
      },
      payFine: async (fineId, returnUrl) => {
        const body = await payCall({ action: 'create', fineId, returnUrl });
        return body.orderId && body.redirectUrl ? { orderId: body.orderId, redirectUrl: body.redirectUrl } : null;
      },
      checkPayment: async (orderId) => {
        await payCall({ action: 'check', orderId }).catch(() => undefined);
      },
    };
  }, [call, payCall, fb, nim, raw.me, ready, state, me, toasts, toast, accounts, slot, returnTo, adding, switchTarget, pushCall, leaveDevice, hub, mine]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

/** Server error codes → what to tell the user. */
const ERROR_TEXT: Record<string, string> = {
  unauthenticated: 'Sesi login habis. Masuk lagi.',
  forbidden: 'Kamu tidak punya akses untuk ini.',
  not_class_staff: 'Hanya asisten kelas ini yang bisa mengubahnya.',
  not_member: 'Kamu tidak terdaftar di kelas ini.',
  no_profile: 'Profil akunmu belum ada. Hubungi aslab.',
  server_not_configured: 'Server belum dikonfigurasi (kunci Firebase Admin).',
  photo_too_large: 'Foto terlalu besar.',
  invalid_theme: 'Tema kelas tidak valid.',
  aslab_only_session: 'Hanya aslab yang bisa membuat pertemuan baru.',
  session_in_past: 'Waktu mulainya sudah lewat. Pilih jam yang belum lewat.',
  class_in_past: 'Pertemuan pertama sudah lewat. Pilih tanggal dan jam yang belum lewat.',
  session_not_started: `Belum masuk jadwal praktikum. Sesi baru bisa dibuka ${EARLY_OPEN_MIN} menit sebelum mulai.`,
  session_over: 'Waktu pertemuan ini sudah lewat, jadi sesinya tidak bisa dibuka lagi.',
  class_not_found: 'Kelas tidak ditemukan.',
  payment_not_configured: 'Pembayaran belum aktif di server (kunci Midtrans belum diisi).',
  fine_not_payable: 'Tagihan ini sudah lunas atau dibatalkan.',
  fine_not_found: 'Tagihan tidak ditemukan.',
  gateway_error: 'Midtrans sedang bermasalah. Coba lagi sebentar lagi.',
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside DemoStoreProvider');
  return ctx;
}

/** Signed-in user; screens under (app) can rely on it. */
export function useMe() {
  const { me } = useStore();
  if (!me) throw new Error('No signed-in user');
  return me;
}

/** Every role of the signed-in user, the account's own first. */
export function useMyRoles() {
  const { state } = useStore();
  const me = useMe();
  return useMemo(() => rolesOf(state, me), [state, me]);
}

export function useMyClasses() {
  const { state } = useStore();
  const me = useMe();
  return useMemo(() => classesForUser(state, me), [state, me]);
}

export function useUnreadCount() {
  const { state, me } = useStore();
  return state.notifications.filter((n) => n.nim === me?.nim && !n.readAt).length;
}
