import {
  collection,
  documentId,
  getCountFromServer,
  limit as limitTo,
  onSnapshot,
  orderBy as orderByField,
  query,
  startAfter,
  where,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

import type { DemoState } from './demo-seed';

/*
 * What a screen wants to read, as plain data. The same spec runs against Firestore (live listeners,
 * cursor pages, server-side counts) and against the in-memory demo state, so screens don't care
 * which store they are on. Keeping reads this narrow is what lets LabSync hold a whole faculty:
 * a screen loads the class it shows, a page of users, today's sessions, never "everything".
 */

export type Op = '==' | 'in' | 'array-contains' | '>=' | '>' | '<' | '<=';

/** `__id` means the document id (the NIM for users). */
export interface Spec {
  coll: string;
  where?: [string, Op, unknown][];
  /** Documents by id; split into queries of 30. */
  ids?: string[];
  orderBy?: [string, 'asc' | 'desc'];
  limit?: number;
  /** Prefix match on a field (needs `orderBy` on the same field). */
  prefix?: [string, string];
}

export const specId = (s: Spec) => JSON.stringify([s.coll, s.where ?? [], s.ids ?? [], s.orderBy ?? [], s.limit ?? 0, s.prefix ?? []]);

const field = (f: string) => (f === '__id' ? documentId() : f);
export const chunk = <T,>(xs: T[], n = 30) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Firestore queries for a spec (several when `ids` has more than 30 entries). */
export function buildQueries(db: Firestore, s: Spec, extra: QueryConstraint[] = []): Query<DocumentData>[] {
  const base: QueryConstraint[] = (s.where ?? []).map(([f, op, v]) => where(field(f), op, v));
  if (s.prefix) {
    const [f, p] = s.prefix;
    base.push(where(field(f), '>=', p), where(field(f), '<', `${p}`));
  }
  if (s.orderBy) base.push(orderByField(field(s.orderBy[0]), s.orderBy[1]));
  const tail = [...extra, ...(s.limit ? [limitTo(s.limit)] : [])];
  if (s.ids) {
    const ids = [...new Set(s.ids.filter(Boolean))].sort();
    return chunk(ids).map((c) => query(collection(db, s.coll), where(documentId(), 'in', c), ...base, ...tail));
  }
  return [query(collection(db, s.coll), ...base, ...tail)];
}

/* -------------------------------------------------------------- in-memory */

/** Demo state as the collections Firestore would have (class-scoped records carry classId). */
export function demoCollection(state: DemoState, coll: string): Record<string, unknown>[] {
  const classOf = new Map(state.sessions.map((s) => [s.id, s.classId]));
  const staffOf = new Map(state.classes.map((c) => [c.id, c.assistantNims]));
  const scoped = <T extends { sessionId: string }>(xs: T[]): Record<string, unknown>[] =>
    xs.map((x) => ({ ...x, classId: classOf.get(x.sessionId), staffNims: staffOf.get(classOf.get(x.sessionId) ?? '') ?? [] }));
  switch (coll) {
    case 'users':
      return state.users.map((u) => ({ ...u, id: u.nim, nameLower: u.name.toLowerCase(), classCount: state.classes.filter((c) => c.studentNims.includes(u.nim) || c.assistantNims.includes(u.nim)).length }));
    case 'sessions':
      return state.sessions as unknown as Record<string, unknown>[];
    case 'classes':
      return state.classes as unknown as Record<string, unknown>[];
    case 'attendance':
      return scoped(state.attendance);
    case 'leaves':
      return scoped(state.leaves);
    case 'notifications':
      return state.notifications as unknown as Record<string, unknown>[];
    case 'log':
      return state.log.map((e) => ({ ...e, staffNims: staffOf.get(e.classId ?? '') ?? [] }));
    case 'fines':
      return state.fines.map((f) => ({ ...f, staffNims: staffOf.get(f.classId) ?? [] })) as unknown as Record<string, unknown>[];
    case 'payments':
      return state.payments as unknown as Record<string, unknown>[];
    default:
      return [];
  }
}

const get = (doc: Record<string, unknown>, f: string) => (f === '__id' ? (doc.id ?? doc.nim) : doc[f]);

export function matches(doc: Record<string, unknown>, s: Spec) {
  if (s.ids && !s.ids.includes(String(get(doc, '__id')))) return false;
  for (const [f, op, v] of s.where ?? []) {
    const x = get(doc, f) as never;
    const ok =
      op === '==' ? x === v :
      op === 'in' ? (v as unknown[]).includes(x) :
      op === 'array-contains' ? Array.isArray(x) && (x as unknown[]).includes(v) :
      op === '>=' ? x >= (v as never) :
      op === '>' ? x > (v as never) :
      op === '<' ? x < (v as never) :
      x <= (v as never);
    if (!ok) return false;
  }
  if (s.prefix && !String(get(doc, s.prefix[0]) ?? '').startsWith(s.prefix[1])) return false;
  return true;
}

export function runInMemory(rows: Record<string, unknown>[], s: Spec) {
  const out = rows.filter((r) => matches(r, s));
  if (s.orderBy) {
    const [f, dir] = s.orderBy;
    const sign = dir === 'desc' ? -1 : 1;
    out.sort((a, b) => {
      const x = get(a, f) as never;
      const y = get(b, f) as never;
      return x < y ? -sign : x > y ? sign : 0;
    });
  }
  return out;
}

/* ------------------------------------------------------------------- hub */

type Listener = (srcId: string, docs: Record<string, unknown>[] | null) => void;

/**
 * Ref-counted live listeners. Two screens asking for the same spec share one listener; it stops
 * when the last one lets go. `onData(srcId, null)` means the source was released.
 */
export class LiveHub {
  private subs = new Map<string, { count: number; stop: () => void }>();
  constructor(
    private db: Firestore,
    private onData: Listener,
    private onError: (srcId: string, code: string) => void,
  ) {}

  acquire(srcId: string, spec: Spec) {
    const cur = this.subs.get(srcId);
    if (cur) {
      cur.count += 1;
    } else {
      const parts = new Map<number, Record<string, unknown>[]>();
      const queries = buildQueries(this.db, spec);
      if (!queries.length) this.onData(srcId, []);
      const stops = queries.map((q, i) =>
        onSnapshot(
          q,
          (snap) => {
            parts.set(i, snap.docs.map((d) => ({ ...d.data(), id: d.id })));
            if (parts.size === queries.length) this.onData(srcId, [...parts.values()].flat());
          },
          (err) => {
            parts.set(i, []);
            this.onError(srcId, err.code);
            if (parts.size === queries.length) this.onData(srcId, [...parts.values()].flat());
          },
        ),
      );
      this.subs.set(srcId, { count: 1, stop: () => stops.forEach((s) => s()) });
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const sub = this.subs.get(srcId);
      if (!sub) return;
      sub.count -= 1;
      if (sub.count > 0) return;
      // Let go a moment later: a screen that re-renders with the same spec keeps the listener.
      setTimeout(() => {
        const again = this.subs.get(srcId);
        if (!again || again.count > 0) return;
        again.stop();
        this.subs.delete(srcId);
        this.onData(srcId, null);
      }, 1500);
    };
  }

  dispose() {
    this.subs.forEach((s) => s.stop());
    this.subs.clear();
  }
}

/* ----------------------------------------------------------------- pages */

export interface PageState<T> {
  items: T[];
  loading: boolean;
  hasMore: boolean;
}

/**
 * Cursor pages, each a live listener: page n starts after the last document of page n-1.
 * Returns a controller; `more()` adds a page.
 */
export function livePages(
  db: Firestore,
  spec: Spec,
  pageSize: number,
  onChange: (s: PageState<Record<string, unknown>>) => void,
  onError: (code: string) => void,
) {
  const pages: { docs: QueryDocumentSnapshot<DocumentData>[]; full: boolean; done: boolean; stop: () => void }[] = [];
  let disposed = false;
  const emit = () => {
    if (disposed) return;
    const items = pages.flatMap((p) => p.docs.map((d) => ({ ...d.data(), id: d.id })));
    const last = pages[pages.length - 1];
    onChange({ items, loading: !!last && !last.done, hasMore: !last || (last.done && last.full) });
  };
  const add = () => {
    const prev = pages[pages.length - 1];
    if (prev && (!prev.done || !prev.full)) return;
    const cursor = prev?.docs[prev.docs.length - 1];
    const [q] = buildQueries(db, { ...spec, limit: undefined }, [...(cursor ? [startAfter(cursor)] : []), limitTo(pageSize)]);
    const page: { docs: QueryDocumentSnapshot<DocumentData>[]; full: boolean; done: boolean; stop: () => void } = { docs: [], full: false, done: false, stop: () => undefined };
    pages.push(page);
    emit();
    page.stop = onSnapshot(
      q,
      (snap) => {
        page.docs = snap.docs;
        page.full = snap.docs.length >= pageSize;
        page.done = true;
        emit();
      },
      (err) => {
        page.done = true;
        onError(err.code);
        emit();
      },
    );
  };
  add();
  return {
    more: add,
    dispose: () => {
      disposed = true;
      pages.forEach((p) => p.stop());
    },
  };
}

export async function countOf(db: Firestore, spec: Spec) {
  const qs = buildQueries(db, { ...spec, orderBy: undefined, limit: undefined });
  const counts = await Promise.all(qs.map((q) => getCountFromServer(q).then((r) => r.data().count)));
  return counts.reduce((a, b) => a + b, 0);
}
