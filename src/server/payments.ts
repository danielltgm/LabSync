import { createHash, randomBytes } from 'node:crypto';

import { isOpenFine, mapGatewayStatus, rupiah } from '@/data/fines';
import type { AppNotification, Fine, NotificationType, Payment, PaymentStatus } from '@/data/types';
import { getAdminApp, getAuth, getFirestore } from '@/server/firebase-admin';
import { sendPush } from '@/server/push';

/*
 * Fine payments through Midtrans Snap (sandbox unless MIDTRANS_IS_PRODUCTION=true).
 *
 * client ──POST /api/pay {create}──▶ server ──Snap API──▶ Midtrans   (server key stays here)
 *        ◀── redirect_url ──────────
 * client opens the Midtrans page, the praktikan pays (sandbox: simulator, no real money)
 * Midtrans ──POST /api/midtrans/notify──▶ server: checks the signature, asks Midtrans for the
 *        status again, then updates payments/{orderId} and fines/{id}, notifies the praktikan.
 * client ──POST /api/pay {check}──▶ server asks Midtrans (fallback when a webhook is late/missing).
 *
 * The app never decides a payment's status: it only reads payments/fines, which only this file writes.
 */

type Db = ReturnType<typeof getFirestore>;

const headers = { 'Cache-Control': 'private, no-store' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

/** Snap payment page lifetime; an attempt older than this without a result counts as expired. */
const EXPIRY_MIN = 60;

class PayError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function gateway() {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) return null;
  const production = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return {
    serverKey,
    snapUrl: production ? 'https://app.midtrans.com/snap/v1/transactions' : 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    apiBase: production ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com',
    auth: `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`,
  };
}

/** Midtrans status body (webhook payload or GET /v2/{order}/status). */
interface GatewayStatus {
  order_id?: string;
  status_code?: string;
  gross_amount?: string;
  transaction_status?: string;
  fraud_status?: string;
  payment_type?: string;
  signature_key?: string;
  settlement_time?: string;
}

/** Return links the finish page may send the browser back to: this app's scheme or the web app. */
function safeReturn(url: unknown, origin: string) {
  if (typeof url !== 'string' || url.length > 300) return `${origin}/tagihan`;
  if (/^(labsync|exp\+labsync|exp):\/\//.test(url) || url.startsWith(`${origin}/`)) return url;
  return `${origin}/tagihan`;
}

async function verifyCaller(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new PayError(401, 'unauthenticated');
  const app = getAdminApp();
  if (!app) throw new PayError(503, 'server_not_configured');
  try {
    const { uid } = await getAuth(app).verifyIdToken(token);
    return { app, nim: uid };
  } catch {
    throw new PayError(401, 'unauthenticated');
  }
}

/**
 * POST /api/pay  Authorization: Bearer <ID token>
 *   { action: 'create', fineId, returnUrl? }  → { orderId, redirectUrl }
 *   { action: 'check', orderId }              → { status }
 */
export async function handlePay(request: Request) {
  try {
    const { app, nim } = await verifyCaller(request);
    const body = (await request.json().catch(() => ({}))) as { action?: string; fineId?: string; orderId?: string; returnUrl?: string };
    const db = getFirestore(app);
    const origin = new URL(request.url).origin;
    if (body.action === 'create') return json(await createPayment(db, nim, String(body.fineId ?? ''), safeReturn(body.returnUrl, origin), origin));
    if (body.action === 'check') {
      const payment = await db.doc(`payments/${String(body.orderId ?? '')}`).get();
      if (!payment.exists || payment.get('nim') !== nim) throw new PayError(404, 'payment_not_found');
      return json({ status: await refreshFromGateway(db, payment.id) });
    }
    return json({ error: 'bad_request' }, 400);
  } catch (e) {
    if (e instanceof PayError) return json({ error: e.message }, e.status);
    console.error('pay failed', e);
    return json({ error: 'internal' }, 500);
  }
}

async function createPayment(db: Db, nim: string, fineId: string, returnUrl: string, origin: string) {
  const gw = gateway();
  if (!gw) throw new PayError(503, 'payment_not_configured');
  const fineSnap = await db.doc(`fines/${fineId}`).get();
  if (!fineSnap.exists || fineSnap.get('nim') !== nim) throw new PayError(404, 'fine_not_found');
  const fine = { ...(fineSnap.data() as Fine), id: fineSnap.id };
  if (!isOpenFine(fine)) throw new PayError(409, 'fine_not_payable');

  // A payment page still open for this bill: hand it back instead of starting a second order.
  if (fine.status === 'PENDING' && fine.orderId) {
    const last = await db.doc(`payments/${fine.orderId}`).get();
    const p = last.data() as Payment | undefined;
    if (p?.status === 'PENDING' && p.redirectUrl && Date.now() - p.createdAt < (EXPIRY_MIN - 5) * 60_000) {
      await last.ref.update({ returnUrl });
      return { orderId: last.id, redirectUrl: p.redirectUrl };
    }
  }

  const [session, user] = await Promise.all([db.doc(`sessions/${fine.sessionId}`).get(), db.doc(`users/${nim}`).get()]);
  const orderId = `DENDA-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const meeting = session.get('meetingNo') as number | undefined;
  const res = await fetch(gw.snapUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: gw.auth,
      // Webhook for this order, so the sandbox works without setting a URL in the dashboard.
      'X-Override-Notification': `${origin}/api/midtrans/notify`,
    },
    body: JSON.stringify({
      transaction_details: { order_id: orderId, gross_amount: fine.amount },
      item_details: [{ id: `DENDA-P${meeting ?? ''}`, price: fine.amount, quantity: 1, name: `Denda terlambat pertemuan ${meeting ?? ''}`.trim().slice(0, 50) }],
      // Name only: no email or phone leaves LabSync.
      customer_details: { first_name: String(user.get('name') ?? nim).slice(0, 50) },
      callbacks: { finish: `${origin}/api/pay/finish` },
      expiry: { unit: 'minutes', duration: EXPIRY_MIN },
      custom_field1: fine.id.slice(0, 255),
    }),
  });
  const snap = (await res.json().catch(() => ({}))) as { token?: string; redirect_url?: string; error_messages?: string[] };
  if (!res.ok || !snap.redirect_url) {
    console.warn('snap create failed', res.status, snap.error_messages);
    throw new PayError(502, 'gateway_error');
  }

  const now = Date.now();
  const payment: Payment & { returnUrl: string } = {
    id: orderId,
    fineId: fine.id,
    sessionId: fine.sessionId,
    classId: fine.classId,
    nim,
    amount: fine.amount,
    status: 'PENDING',
    redirectUrl: snap.redirect_url,
    createdAt: now,
    updatedAt: now,
    returnUrl,
  };
  const ok = await db.runTransaction(async (tx) => {
    const current = await tx.get(fineSnap.ref);
    if (!isOpenFine(current.data() as Fine)) return false;
    tx.set(db.doc(`payments/${orderId}`), payment);
    tx.update(fineSnap.ref, { status: 'PENDING', orderId });
    return true;
  });
  if (!ok) throw new PayError(409, 'fine_not_payable');
  return { orderId, redirectUrl: snap.redirect_url };
}

/** Asks Midtrans for an order's status and applies it. Returns the LabSync status. */
async function refreshFromGateway(db: Db, orderId: string): Promise<PaymentStatus> {
  const gw = gateway();
  const payment = (await db.doc(`payments/${orderId}`).get()).data() as Payment | undefined;
  if (!payment) throw new PayError(404, 'payment_not_found');
  if (!gw || payment.status === 'SUCCESS') return payment.status;
  const res = await fetch(`${gw.apiBase}/v2/${encodeURIComponent(orderId)}/status`, { headers: { Accept: 'application/json', Authorization: gw.auth } });
  const body = (await res.json().catch(() => ({}))) as GatewayStatus;
  if (body.status_code === '404' || res.status === 404) {
    // Never picked a payment method on the Midtrans page: nothing to settle. Expire it after the page's lifetime.
    if (Date.now() - payment.createdAt > (EXPIRY_MIN + 5) * 60_000) return applyStatus(db, orderId, { transaction_status: 'expire', gross_amount: String(payment.amount) });
    return payment.status;
  }
  if (!res.ok || !body.transaction_status) throw new PayError(502, 'gateway_error');
  return applyStatus(db, orderId, body);
}

const NOTICE: Record<PaymentStatus, { type: NotificationType; title: string; body: (amount: string, extra: string) => string }> = {
  SUCCESS: { type: 'PAYMENT_SUCCESS', title: 'Pembayaran berhasil', body: (a, x) => `Denda ${a}${x} sudah lunas. Status presensimu tidak berubah.` },
  PENDING: { type: 'PAYMENT_PENDING', title: 'Selesaikan pembayaran', body: (a, x) => `Denda ${a}${x} menunggu pembayaran. Ikuti petunjuk di halaman Midtrans sebelum kedaluwarsa.` },
  FAILED: { type: 'PAYMENT_FAILED', title: 'Pembayaran gagal', body: (a, x) => `Pembayaran denda ${a}${x} gagal atau kedaluwarsa. Tagihan masih terbuka, coba bayar lagi.` },
};

/**
 * Applies a verified Midtrans status to the payment and its fine, once per change (idempotent:
 * Midtrans retries webhooks). A settled payment is final. Notifies the praktikan on each change.
 */
async function applyStatus(db: Db, orderId: string, gs: GatewayStatus): Promise<PaymentStatus> {
  const next = mapGatewayStatus(String(gs.transaction_status ?? '').toLowerCase(), gs.fraud_status);
  const outcome = await db.runTransaction(async (tx) => {
    const pRef = db.doc(`payments/${orderId}`);
    const pSnap = await tx.get(pRef);
    if (!pSnap.exists) return null;
    const payment = pSnap.data() as Payment;
    const fRef = db.doc(`fines/${payment.fineId}`);
    const fSnap = await tx.get(fRef);
    const fine = fSnap.data() as Fine | undefined;
    // Midtrans may add an admin fee for the chosen method (gross = fine + fee), so more than the
    // fine is fine; less (or no number) never settles a bill.
    const gross = gs.gross_amount === undefined ? undefined : Math.round(Number(gs.gross_amount));
    if (gross !== undefined && !(gross >= payment.amount)) {
      console.warn('payment amount too low', orderId, gs.gross_amount, payment.amount);
      return { status: payment.status, notify: false, payment };
    }
    if (payment.status === 'SUCCESS' || (payment.status === next && payment.gatewayStatus === gs.transaction_status)) return { status: payment.status, notify: false, payment };

    const now = Date.now();
    const update: Partial<Payment> = { status: next, gatewayStatus: gs.transaction_status, updatedAt: now, ...(gs.payment_type ? { method: gs.payment_type } : {}), ...(gross !== undefined && gs.payment_type ? { paidAmount: gross } : {}) };
    if (next === 'SUCCESS') update.settledAt = gs.settlement_time ? Date.parse(`${gs.settlement_time.replace(' ', 'T')}+07:00`) || now : now;
    tx.update(pRef, update);

    if (fine) {
      if (next === 'SUCCESS') {
        // Paid after the bill was cancelled (izin approved meanwhile): keep it cancelled, money owed back.
        if (fine.status === 'VOID') tx.update(fRef, { refundDue: true, orderId, paidAt: update.settledAt });
        else if (fine.status !== 'PAID') tx.update(fRef, { status: 'PAID', paidAt: update.settledAt, orderId });
      } else if (next === 'FAILED') {
        if (fine.status === 'PENDING' && fine.orderId === orderId) tx.update(fRef, { status: 'UNPAID' });
      } else if (fine.status === 'UNPAID') tx.update(fRef, { status: 'PENDING', orderId });
    }
    // PENDING is told once, when a method was picked (VA number / QR to finish); not for the page just opened.
    const notify = next !== 'PENDING' || (!!gs.payment_type && payment.gatewayStatus !== 'pending');
    return { status: next, notify, payment };
  });
  if (!outcome) throw new PayError(404, 'payment_not_found');

  if (outcome.notify) {
    const p = outcome.payment;
    const session = await db.doc(`sessions/${p.sessionId}`).get();
    const extra = session.exists ? ` pertemuan ${session.get('meetingNo')}` : '';
    const n = NOTICE[outcome.status];
    const notification: AppNotification = {
      id: `n-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
      nim: p.nim,
      type: n.type,
      title: n.title,
      body: n.body(rupiah(p.amount), extra),
      href: `/tagihan/${p.fineId}`,
      createdAt: Date.now(),
    };
    await db.doc(`notifications/${notification.id}`).set(notification);
    await sendPush([notification]).catch((e) => console.warn('push failed', e));
  }
  console.log(`payment ${orderId}: ${gs.transaction_status} -> ${outcome.status}`);
  return outcome.status;
}

/**
 * POST /api/midtrans/notify  (Midtrans HTTP notification)
 * Accepted only with a valid signature_key = SHA512(order_id + status_code + gross_amount + server key).
 * The status is then fetched from Midtrans again, so a replayed or forged body can't settle a bill.
 */
export async function handleMidtransNotify(request: Request) {
  const gw = gateway();
  const app = getAdminApp();
  if (!gw || !app) return json({ error: 'payment_not_configured' }, 503);
  const body = (await request.json().catch(() => null)) as GatewayStatus | null;
  if (!body?.order_id || !body.signature_key) return json({ error: 'bad_request' }, 400);
  const expected = createHash('sha512').update(`${body.order_id}${body.status_code ?? ''}${body.gross_amount ?? ''}${gw.serverKey}`).digest('hex');
  if (expected !== body.signature_key) {
    console.warn('midtrans notify: bad signature', body.order_id);
    return json({ error: 'invalid_signature' }, 403);
  }
  const db = getFirestore(app);
  if (!(await db.doc(`payments/${body.order_id}`).get()).exists) {
    // Dashboard "test notification" or another app's order: acknowledge so Midtrans stops retrying.
    return json({ ok: true, ignored: true });
  }
  try {
    const status = await refreshFromGateway(db, body.order_id).catch(async (e) => {
      // Status API unreachable: the signed notification itself is still trustworthy.
      console.warn('status check failed, using notification', e);
      return applyStatus(db, body.order_id!, body);
    });
    return json({ ok: true, status });
  } catch (e) {
    console.error('midtrans notify failed', e);
    return json({ error: 'internal' }, 500);
  }
}

/**
 * GET /api/pay/finish?order_id=…  Midtrans sends the browser here after the payment page. Sends it
 * back to the app (or the web app), which then asks the server for the verified status.
 */
export async function handlePayFinish(request: Request) {
  const url = new URL(request.url);
  const orderId = url.searchParams.get('order_id') ?? '';
  let target = `${url.origin}/tagihan`;
  const app = getAdminApp();
  if (app && /^[\w.~-]{1,60}$/.test(orderId)) {
    const p = await getFirestore(app).doc(`payments/${orderId}`).get().catch(() => null);
    const saved = p?.get('returnUrl') as string | undefined;
    if (saved) target = saved;
  }
  const sep = target.includes('?') ? '&' : '?';
  const location = orderId ? `${target}${sep}order=${encodeURIComponent(orderId)}` : target;
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } });
}
