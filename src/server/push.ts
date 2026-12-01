import { createHash } from 'node:crypto';

import type { AppNotification, NotificationType } from '@/data/types';
import { FieldValue, getAdminApp, getAuth, getFirestore, getMessaging } from '@/server/firebase-admin';

/*
 * Push notifications (Android, FCM).
 *
 * devices/{sha256(token)}: { token, platform, nims: [...], updatedAt }. One phone can hold several
 * accounts (multi-account), so a device lists every NIM signed in on it. Clients never read this
 * collection (no rule allows it); only this server writes and reads it.
 *
 * users/{nim}.notifyPrefs: { sessionOpened, schedule, leave, payment } (false = don't push that kind).
 * In-app notifications are always created; prefs only decide whether the phone is pinged.
 */

export interface NotifyPrefs {
  sessionOpened?: boolean;
  schedule?: boolean;
  leave?: boolean;
  /** Fines and payments (new bill, paid, failed). */
  payment?: boolean;
}

const PREF_OF: Partial<Record<NotificationType, keyof NotifyPrefs>> = {
  SESSION_OPENED: 'sessionOpened',
  SCHEDULE_CHANGED: 'schedule',
  LEAVE_APPROVED: 'leave',
  LEAVE_REJECTED: 'leave',
  LEAVE_SUBMITTED: 'leave',
  FINE_CREATED: 'payment',
  PAYMENT_SUCCESS: 'payment',
  PAYMENT_PENDING: 'payment',
  PAYMENT_FAILED: 'payment',
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const deviceId = (token: string) => createHash('sha256').update(token).digest('hex').slice(0, 40);

/**
 * POST /api/push  Authorization: Bearer <ID token>
 *   { action: 'register', token, platform }   this account wants pushes on this device
 *   { action: 'unregister', token }           this account left the device (logout / switch off)
 *   { action: 'prefs', prefs: NotifyPrefs }   which kinds to push for this account
 */
export async function handlePush(request: Request) {
  const idToken = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!idToken) return json({ error: 'unauthenticated' }, 401);
  const app = getAdminApp();
  if (!app) return json({ error: 'server_not_configured' }, 503);
  let nim: string;
  try {
    ({ uid: nim } = await getAuth(app).verifyIdToken(idToken));
  } catch {
    return json({ error: 'unauthenticated' }, 401);
  }
  let body: { action?: string; token?: string; platform?: string; prefs?: NotifyPrefs };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const db = getFirestore(app);

  if (body.action === 'prefs') {
    const p = body.prefs ?? {};
    const prefs: NotifyPrefs = {};
    for (const k of ['sessionOpened', 'schedule', 'leave', 'payment'] as const) if (typeof p[k] === 'boolean') prefs[k] = p[k];
    await db.doc(`users/${nim}`).set({ notifyPrefs: prefs }, { merge: true });
    return json({ ok: true });
  }

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!token || token.length > 4096) return json({ error: 'bad_request' }, 400);
  const ref = db.doc(`devices/${deviceId(token)}`);

  if (body.action === 'register') {
    const platform = body.platform === 'ios' ? 'ios' : 'android';
    await ref.set({ token, platform, nims: FieldValue.arrayUnion(nim), updatedAt: Date.now() }, { merge: true });
    return json({ ok: true });
  }
  if (body.action === 'unregister') {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const nims = ((snap.get('nims') as string[]) ?? []).filter((n) => n !== nim);
      if (nims.length) tx.update(ref, { nims, updatedAt: Date.now() });
      else tx.delete(ref);
    });
    return json({ ok: true });
  }
  return json({ error: 'bad_request' }, 400);
}

/**
 * Pings the phones of everyone the action just notified. Best effort: a failure here never fails
 * the action (the in-app notification is already saved). Dead tokens are cleaned up.
 */
export async function sendPush(notifications: AppNotification[]) {
  if (!notifications.length) return;
  const app = getAdminApp();
  if (!app) return;
  const db = getFirestore(app);
  const nims = [...new Set(notifications.map((n) => n.nim))];

  // Devices and prefs of the recipients (array-contains-any takes up to 30 values).
  const devices = new Map<string, { token: string; nims: string[] }>();
  for (let i = 0; i < nims.length; i += 30) {
    const snap = await db.collection('devices').where('nims', 'array-contains-any', nims.slice(i, i + 30)).get();
    for (const d of snap.docs) devices.set(d.id, { token: String(d.get('token')), nims: (d.get('nims') as string[]) ?? [] });
  }
  if (!devices.size) return;
  const users = await db.getAll(...nims.map((n) => db.doc(`users/${n}`)));
  const prefs = new Map(users.map((u) => [u.id, (u.get('notifyPrefs') as NotifyPrefs | undefined) ?? {}]));
  const names = new Map(users.map((u) => [u.id, String(u.get('name') ?? '')]));

  const messages: { deviceId: string; message: Parameters<ReturnType<typeof getMessaging>['send']>[0] }[] = [];
  for (const n of notifications) {
    const key = PREF_OF[n.type];
    if (key && prefs.get(n.nim)?.[key] === false) continue;
    for (const [id, dev] of devices) {
      if (!dev.nims.includes(n.nim)) continue;
      // Several accounts on one phone: say whose notification it is.
      const who = dev.nims.length > 1 ? `${names.get(n.nim)?.split(' ')[0] ?? n.nim} · ` : '';
      messages.push({
        deviceId: id,
        message: {
          token: dev.token,
          // Data-only, the way expo-notifications expects FCM messages it should display itself.
          data: {
            title: `${who}${n.title}`,
            body: n.body,
            channelId: 'default',
            href: n.href ?? '/notifikasi',
            nim: n.nim,
            notificationId: n.id,
          },
          android: { priority: 'high', ttl: 24 * 3600 * 1000 },
        },
      });
    }
  }
  if (!messages.length) return;

  const res = await getMessaging(app)
    .sendEach(messages.map((m) => m.message))
    .catch((e) => {
      console.warn('push failed', e);
      return null;
    });
  if (!res) return;
  const dead = new Set<string>();
  res.responses.forEach((r, i) => {
    const code = r.error?.code ?? '';
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') dead.add(messages[i].deviceId);
  });
  await Promise.all([...dead].map((id) => db.doc(`devices/${id}`).delete().catch(() => undefined)));
}
