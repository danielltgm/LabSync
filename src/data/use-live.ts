import { useEffect, useMemo, useState } from 'react';

import { DISABLED_COLLECTIONS } from '@/config/features';
import { useNow } from '@/hooks/use-now';
import { DAY, startOfDay } from '@/lib/format';

import { countOf, demoCollection, livePages, runInMemory, specId, type PageState, type Spec } from './live';
import { useMe, useStore, type LiveKey } from './store';

/*
 * Screen-level reads. Each hook asks for exactly what one screen shows and lets go when the screen
 * closes. In demo mode the data is already in memory, so they only filter it.
 */

/** Keeps a listener feeding `key` while mounted. Returns whether it has answered. */
export function useWatch(key: LiveKey, spec: Spec | null) {
  const { live } = useStore();
  const id = spec ? specId(spec) : '';
  useEffect(() => {
    if (!spec) return;
    return live.watch(key, spec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, key, id]);
  return spec ? live.isLoaded(key, spec) : true;
}

/** Several listeners at once (same rules as useWatch). */
export function useWatchAll(list: [LiveKey, Spec][]) {
  const { live } = useStore();
  const id = JSON.stringify(list.map(([k, s]) => [k, specId(s)]));
  useEffect(() => {
    const releases = list.map(([k, s]) => live.watch(k, s));
    return () => releases.forEach((r) => r());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, id]);
  return list.every(([k, s]) => live.isLoaded(k, s));
}

const CLASS_SCOPED: [LiveKey, string][] = [
  ['sessions', 'sessions'],
  ['assignments', 'assignments'],
  ['attendance', 'attendance'],
  ['leaves', 'leaves'],
  ['attempts', 'checkinAttempts'],
  ['grades', 'grades'],
  ['gradeDrafts', 'gradeDrafts'],
  ['quizzes', 'quizzes'],
  ['quizKeys', 'quizKeys'],
  ['quizAttempts', 'quizAttempts'],
  ['secrets', 'sessionSecrets'],
  ['notes', 'notes'],
  ['reviewSummaries', 'reviewSummaries'],
  ['classCovers', 'classCovers'],
].filter(([, coll]) => !DISABLED_COLLECTIONS.has(coll)) as [LiveKey, string][];

/**
 * Everything about one class for the koordinator (who doesn't hold every class's records): its
 * meetings, records, grades, quizzes, notes and people. Asisten and praktikan already have their
 * own classes, so this does nothing for them. Returns whether the class data is in.
 */
export function useClassScope(classId: string | undefined) {
  const { state } = useStore();
  const me = useMe();
  const cls = state.classes.find((c) => c.id === classId);
  const needed = !!cls && me.role === 'SUPERADMIN' && !cls.assistantNims.includes(me.nim);
  const peopleKey = cls ? [...cls.studentNims, ...cls.assistantNims].sort().join(',') : '';
  const list = useMemo<[LiveKey, Spec][]>(
    () =>
      needed && classId
        ? [
            ...CLASS_SCOPED.map(([key, coll]): [LiveKey, Spec] => [key, { coll, where: [['classId', '==', classId]] }]),
            ...(peopleKey ? [['users', { coll: 'users', ids: peopleKey.split(',') }] as [LiveKey, Spec]] : []),
          ]
        : [],
    [needed, classId, peopleKey],
  );
  return useWatchAll(list);
}

/** Documents by id (e.g. the sessions and people a list of leaves refers to). */
export function useDocs(key: LiveKey, coll: string, ids: string[]) {
  const { state } = useStore();
  const have = new Set(
    key === 'users' ? state.users.map((u) => u.nim) : key === 'sessions' ? state.sessions.map((s) => s.id) : key === 'classes' ? state.classes.map((c) => c.id) : [],
  );
  const missing = [...new Set(ids.filter((id) => id && !have.has(id)))].sort();
  const [asked, setAsked] = useState<string[]>([]);
  // Keep asking for ids once missing, so they don't flicker out when they arrive.
  const all = [...new Set([...asked, ...missing])].sort();
  if (all.length !== asked.length) setAsked(all);
  return useWatch(key, all.length ? { coll, ids: all } : null);
}

/** Meetings in a time range: the koordinator's calendar, a room's schedule. */
export function useSessionsBetween(from: number, to: number, labId?: string, enabled = true) {
  const where: NonNullable<Spec['where']> = [['startsAt', '>=', from], ['startsAt', '<', to]];
  if (labId) where.unshift(['labId', '==', labId]);
  const spec: Spec | null = enabled ? { coll: 'sessions', where, orderBy: ['startsAt', 'asc'] } : null;
  return useWatch('sessions', spec);
}

/**
 * A long list, loaded page by page as the user scrolls (cursor-based: each page starts after the
 * last document of the previous one). Pages stay live. Demo: the same spec over memory.
 */
export function usePaged<T>(spec: Spec | null, pageSize = 40): PageState<T> & { more: () => void } {
  const { live, state, demo } = useStore();
  const id = spec ? specId(spec) : '';
  const [page, setPage] = useState<{ id: string; state: PageState<T>; more: () => void }>({ id: '', state: { items: [], loading: true, hasMore: false }, more: () => undefined });
  const [demoPages, setDemoPages] = useState({ id: '', n: 1 });

  useEffect(() => {
    if (demo || !spec || !live.db) return;
    // livePages reports its first (loading) state before it returns, so `more` must not read
    // the controller until it exists.
    let ctl: ReturnType<typeof livePages> | null = null;
    const more = () => ctl?.more();
    ctl = livePages(
      live.db,
      spec,
      pageSize,
      (s) => setPage({ id, state: s as PageState<T>, more }),
      (code) => console.warn('page failed', spec.coll, code),
    );
    return ctl.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, live.db, id, pageSize]);

  const demoRows = useMemo(() => (demo && spec ? runInMemory(demoCollection(state, spec.coll), spec) : []), [demo, state, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (demo) {
    const n = demoPages.id === id ? demoPages.n : 1;
    return {
      items: demoRows.slice(0, n * pageSize) as T[],
      loading: false,
      hasMore: demoRows.length > n * pageSize,
      more: () => setDemoPages({ id, n: n + 1 }),
    };
  }
  if (!spec) return { items: [], loading: false, hasMore: false, more: () => undefined };
  return page.id === id ? { ...page.state, more: page.more } : { items: [], loading: true, hasMore: false, more: () => undefined };
}

/** How many documents match, counted by the server (no documents are read). */
export function useCount(spec: Spec | null, refreshKey: unknown = 0) {
  const { live, state, demo } = useStore();
  const id = spec ? specId(spec) : '';
  const [result, setResult] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (demo || !spec || !live.db) return;
    let alive = true;
    countOf(live.db, spec)
      .then((n) => alive && setResult({ id, n }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, live.db, id, refreshKey]);
  if (demo) return spec ? runInMemory(demoCollection(state, spec.coll), spec).length : null;
  return result?.id === id ? result.n : null;
}

/**
 * One meeting and its class's records, for screens opened by link (session, recap, QR): loads the
 * meeting when it isn't in this account's base data (koordinator), then its class. Returns
 * whether it is still loading.
 */
export function useSessionScope(sessionId: string | undefined) {
  const { state } = useStore();
  const session = state.sessions.find((s) => s.id === sessionId);
  const gotSession = useDocs('sessions', 'sessions', sessionId && !session ? [sessionId] : []);
  const classReady = useClassScope(session?.classId);
  return !session ? !gotSession : !classReady;
}

/** Server-side prefix search on accounts (name, or NIM when digits are typed); results join state.users. */
export function useUserSearch(text: string, limit = 12) {
  const q = text.trim().toLowerCase();
  const digits = /^\d{3,}$/.test(q);
  const spec: Spec | null =
    q.length < 2 || /[\s,;]/.test(q)
      ? null
      : digits
        ? { coll: 'users', prefix: ['__id', q], orderBy: ['__id', 'asc'], limit }
        : { coll: 'users', prefix: ['nameLower', q], orderBy: ['nameLower', 'asc'], limit };
  return useWatch('users', spec);
}

/** A room's meetings from today for a week, of every class (plus those classes, for their names). */
export function useLabSchedule(labId: string | undefined) {
  const { state } = useStore();
  const day = startOfDay(useNow(60_000));
  const ready = useSessionsBetween(day, day + 7 * DAY, labId, !!labId);
  useDocs('classes', 'classes', state.sessions.filter((s) => s.labId === labId).map((s) => s.classId));
  return ready;
}
