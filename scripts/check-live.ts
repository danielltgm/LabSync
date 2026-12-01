/*
 * Runs the app's scoped queries against the real Firestore as given accounts (signed in with a
 * server-minted custom token, no password), to check that rules and indexes accept them.
 *   npx tsx scripts/check-live.ts <nim> [<nim>...]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cert, initializeApp as initAdmin } from 'firebase-admin/app';
import { getAuth as adminAuth } from 'firebase-admin/auth';
import { getFirestore as adminDb } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken } from 'firebase/auth';
import { getDocs, getFirestore } from 'firebase/firestore';

import { buildQueries, countOf, type Spec } from '../src/data/live';

const ROOT = join(__dirname, '..');
const env = Object.fromEntries(
  readFileSync(join(ROOT, '.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
);
const admin = initAdmin({ credential: cert(JSON.parse(readFileSync(join(ROOT, '.secrets', 'firebase-admin.json'), 'utf8'))) });

async function check(nim: string) {
  const me = (await adminDb(admin).doc(`users/${nim}`).get()).data()!;
  const app = initializeApp(
    { apiKey: env.EXPO_PUBLIC_FIREBASE_API_KEY, authDomain: env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN, projectId: env.EXPO_PUBLIC_FIREBASE_PROJECT_ID, appId: env.EXPO_PUBLIC_FIREBASE_APP_ID },
    `check-${nim}`,
  );
  await signInWithCustomToken(getAuth(app), await adminAuth(admin).createCustomToken(nim));
  const db = getFirestore(app);
  const role = me.role as string;
  const run = async (label: string, spec: Spec) => {
    try {
      const snaps = await Promise.all(buildQueries(db, spec).map((q) => getDocs(q)));
      const docs = snaps.flatMap((s) => s.docs);
      return { label, n: docs.length, docs };
    } catch (e) {
      return { label, n: -1, err: (e as { code?: string; message?: string }).code ?? (e as Error).message, docs: [] };
    }
  };
  const results = [];
  const classesQ = role === 'SUPERADMIN' ? [await run('classes', { coll: 'classes' })] : [await run('classes (ikut)', { coll: 'classes', where: [['studentNims', 'array-contains', nim]] }), await run('classes (ajar)', { coll: 'classes', where: [['assistantNims', 'array-contains', nim]] })];
  results.push(...classesQ);
  const classes = classesQ.flatMap((r) => r.docs.map((d) => ({ id: d.id, ...(d.data() as { studentNims: string[]; assistantNims: string[] }) })));
  const mine = classes.filter((c) => c.studentNims.includes(nim) || c.assistantNims.includes(nim)).map((c) => c.id);
  const taught = classes.filter((c) => c.assistantNims.includes(nim));
  results.push(
    await run('users staff', { coll: 'users', where: [['role', 'in', ['ASISTEN', 'SUPERADMIN']]] }),
    await run('sessions dibuka', { coll: 'sessions', where: [['status', '==', 'DIBUKA']] }),
    await run('notifications', { coll: 'notifications', where: [['nim', '==', nim]], orderBy: ['createdAt', 'desc'], limit: 60 }),
    await run('attendance sendiri', { coll: 'attendance', where: [['nim', '==', nim]] }),
    await run('leaves sendiri', { coll: 'leaves', where: [['nim', '==', nim]] }),
    await run('grades sendiri', { coll: 'grades', where: [['nim', '==', nim]] }),
    await run('notes untukku', { coll: 'notes', where: [['nim', '==', nim], ['visibility', '==', 'PRAKTIKAN']] }),
  );
  if (mine.length) results.push(await run('sessions kelasku', { coll: 'sessions', where: [['classId', 'in', mine.slice(0, 30)]] }), await run('assignments', { coll: 'assignments', where: [['classId', 'in', mine.slice(0, 30)]] }));
  if (role !== 'PRAKTIKAN') {
    for (const coll of ['attendance', 'leaves', 'grades', 'gradeDrafts', 'notes', 'quizzes', 'sessionSecrets']) results.push(await run(`${coll} (staf)`, { coll, where: [['staffNims', 'array-contains', nim]] }));
    if (taught.length) results.push(await run('users kelas ajar', { coll: 'users', ids: [...new Set(taught.flatMap((c) => c.studentNims))] }));
    results.push(await run('log (staf, terbaru)', { coll: 'log', where: [['staffNims', 'array-contains', nim]], orderBy: ['at', 'desc'], limit: 50 }));
    results.push(await run('cari nama "fa"', { coll: 'users', prefix: ['nameLower', 'fa'], orderBy: ['nameLower', 'asc'], limit: 12 }));
  }
  if (role === 'SUPERADMIN') {
    results.push(
      await run('pengguna hal. 1', { coll: 'users', orderBy: ['nameLower', 'asc'], limit: 50 }),
      await run('praktikan 2024 hal. 1', { coll: 'users', where: [['role', '==', 'PRAKTIKAN'], ['angkatan', '==', 2024]], orderBy: ['nameLower', 'asc'], limit: 50 }),
      await run('cari NIM 240601241', { coll: 'users', where: [['role', '==', 'PRAKTIKAN']], prefix: ['__id', '240601241'], orderBy: ['__id', 'asc'], limit: 50 }),
      await run('belum masuk kelas', { coll: 'users', where: [['classCount', '==', 0]], orderBy: ['nameLower', 'asc'], limit: 50 }),
      await run('izin menunggu', { coll: 'leaves', where: [['decision', '==', 'pending']] }),
      await run('izin disetujui hal. 1', { coll: 'leaves', where: [['decision', '==', 'approved']], orderBy: ['submittedAt', 'desc'], limit: 30 }),
      await run('log semua', { coll: 'log', orderBy: ['at', 'desc'], limit: 50 }),
      await run('kelas basdat-a1: presensi', { coll: 'attendance', where: [['classId', '==', 'basdat-a1']] }),
      await run('jadwal 2 minggu', { coll: 'sessions', where: [['startsAt', '>=', Date.now() - 3 * 86400000], ['startsAt', '<', Date.now() + 11 * 86400000]], orderBy: ['startsAt', 'asc'] }),
    );
    try {
      results.push({ label: 'hitung pengguna (server)', n: await countOf(db, { coll: 'users' }), docs: [] });
    } catch (e) {
      results.push({ label: 'hitung pengguna (server)', n: -1, err: (e as { code?: string }).code, docs: [] });
    }
  }
  results.push(await run('jadwal Lab B minggu ini', { coll: 'sessions', where: [['labId', '==', 'lab-b'], ['startsAt', '>=', Date.now() - 86400000], ['startsAt', '<', Date.now() + 7 * 86400000]], orderBy: ['startsAt', 'asc'] }));
  const reads = results.reduce((a, r) => a + Math.max(0, r.n), 0);
  console.log(`\n${me.name} (${role}) · ${taught.length} kelas diajar, ${classes.filter((c) => c.studentNims.includes(nim)).length} kelas diikuti`);
  for (const r of results) console.log(`  ${r.n < 0 ? 'GAGAL' : 'ok   '} ${r.label.padEnd(28)} ${r.n < 0 ? (r as { err?: string }).err : r.n}`);
  console.log(`  ≈ ${reads} dokumen dibaca`);
  await deleteApp(app);
}

(async () => {
  for (const nim of process.argv.slice(2)) await check(nim);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
