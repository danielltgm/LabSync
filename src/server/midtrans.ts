import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

import type { AppNotification, Fine, PaymentStatus, PaymentTransaction } from '@/data/types';
import { formatRupiah, isSandboxCheckoutUrl, midtransPaymentStatus } from '@/lib/fine-rules';
import { getAdminApp, getAuth, getFirestore } from '@/server/firebase-admin';

type Db = ReturnType<typeof getFirestore>;
type StoredPayment = PaymentTransaction & { checkoutExpiresAt?: number; checkoutLeaseUntil?: number };
type GatewayStatus = {
  order_id?: string;
  status_code?: string;
  gross_amount?: string;
  currency?: string;
  signature_key?: string;
  transaction_status?: string;
  transaction_id?: string;
  fraud_status?: string;
  payment_type?: string;
};

const SNAP_ORIGIN = 'https://app.sandbox.midtrans.com';
const STATUS_ORIGIN = 'https://api.sandbox.midtrans.com';
const MINUTE = 60_000;
const CHECKOUT_MINUTES = 60;
const validOrderId = (id: unknown): id is string => typeof id === 'string' && /^[\w.~-]{1,50}$/.test(id);
const validFineId = (id: unknown): id is string => typeof id === 'string' && /^[\w.-]{1,240}__[\w.-]{3,40}$/.test(id);
const checkoutDeadline = (payment: StoredPayment) => payment.checkoutExpiresAt ?? payment.createdAt + CHECKOUT_MINUTES * MINUTE;

class PaymentError extends Error {
  constructor(readonly status: number, code: string) {
    super(code);
  }
}

function serverKey() {
  const key = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!key?.startsWith('SB-Mid-server-') || process.env.MIDTRANS_IS_PRODUCTION === 'true') {
    throw new PaymentError(503, 'sandbox_not_configured');
  }
  return key;
}

function database() {
  const app = getAdminApp();
  if (!app) throw new PaymentError(503, 'server_not_configured');
  return { app, db: getFirestore(app) };
}

async function praktikan(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new PaymentError(401, 'unauthenticated');
  const { app, db } = database();
  const verified = await getAuth(app).verifyIdToken(token).catch(() => null);
  if (!verified) throw new PaymentError(401, 'unauthenticated');
  const profile = await db.collection('users').doc(verified.uid).get();
  if (profile.get('role') !== 'PRAKTIKAN') throw new PaymentError(403, 'forbidden');
  return { db, nim: verified.uid };
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function respond(operation: () => Promise<unknown>) {
  try {
    return json(await operation());
  } catch (error) {
    if (error instanceof PaymentError) return json({ error: error.message }, error.status);
    console.error('payment handler failed', error instanceof Error ? error.name : 'unknown');
    return json({ error: 'internal' }, 500);
  }
}

async function gatewayFetch(url: string, init?: RequestInit) {
  const key = serverKey();
  try {
    return await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`, ...init?.headers },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new PaymentError(502, 'gateway_error');
  }
}

function verifiedSignature(body: GatewayStatus | null, key: string) {
  if (!body || !validOrderId(body.order_id) || typeof body.status_code !== 'string' ||
      typeof body.gross_amount !== 'string' || typeof body.signature_key !== 'string' ||
      !/^[a-f0-9]{128}$/i.test(body.signature_key)) return false;
  const expected = createHash('sha512').update(body.order_id + body.status_code + body.gross_amount + key).digest();
  return timingSafeEqual(expected, Buffer.from(body.signature_key, 'hex'));
}

function matchesAmount(body: GatewayStatus, amount: number) {
  return typeof body.gross_amount === 'string' && /^\d+(?:\.0+)?$/.test(body.gross_amount) &&
    Number(body.gross_amount) === amount && (body.currency === undefined || body.currency === 'IDR');
}

function assertPayable(fine: Fine | undefined, nim: string): asserts fine is Fine {
  if (!fine || fine.nim !== nim) throw new PaymentError(404, 'fine_not_found');
  if ((fine.status !== 'unpaid' && fine.status !== 'pending') || !Number.isSafeInteger(fine.amount) || fine.amount <= 0) {
    throw new PaymentError(409, 'fine_not_payable');
  }
}

/** Reserve the order before calling Snap. Concurrent requests share the same payment document. */
async function reservePayment(db: Db, nim: string, fineId: string) {
  const fineRef = db.collection('fines').doc(fineId);
  const payments = db.collection('payments');
  const orderId = `LS-${randomUUID()}`;
  return db.runTransaction(async (tx): Promise<StoredPayment> => {
    const fine = (await tx.get(fineRef)).data() as Fine | undefined;
    assertPayable(fine, nim);
    if (fine.status === 'pending') {
      const active = validOrderId(fine.latestOrderId) ? (await tx.get(payments.doc(fine.latestOrderId))).data() as StoredPayment | undefined : undefined;
      if (active?.status !== 'pending' || active.nim !== nim || active.fineId !== fineId) throw new PaymentError(409, 'payment_pending');
      return active;
    }

    const now = Date.now();
    const payment: StoredPayment = {
      id: orderId, fineId, nim, sessionId: fine.sessionId, classId: fine.classId, amount: fine.amount,
      status: 'pending', createdAt: now, updatedAt: now, checkoutExpiresAt: now + CHECKOUT_MINUTES * MINUTE,
    };
    tx.create(payments.doc(orderId), payment);
    tx.update(fineRef, { status: 'pending', latestOrderId: orderId });
    return payment;
  });
}

async function openCheckout(db: Db, payment: StoredPayment) {
  const paymentRef = db.collection('payments').doc(payment.id);
  const fineRef = db.collection('fines').doc(payment.fineId);
  const claim = await db.runTransaction(async (tx) => {
    const current = (await tx.get(paymentRef)).data() as StoredPayment | undefined;
    const fine = (await tx.get(fineRef)).data() as Fine | undefined;
    assertPayable(fine, payment.nim);
    if (current?.status !== 'pending' || fine.latestOrderId !== payment.id) throw new PaymentError(409, 'fine_not_payable');
    const now = Date.now();
    const minutesLeft = Math.floor((checkoutDeadline(current) - now) / MINUTE);
    if (isSandboxCheckoutUrl(current.redirectUrl) && minutesLeft >= 1) return { checkout: { orderId: current.id, snapToken: current.snapToken, redirectUrl: current.redirectUrl } };
    if (minutesLeft < 1 || current.midtransStatus || (current.checkoutLeaseUntil ?? 0) > now) throw new PaymentError(409, 'payment_pending');
    const leaseUntil = now + 25_000;
    tx.update(paymentRef, { checkoutLeaseUntil: leaseUntil });
    return { leaseUntil, minutesLeft };
  });
  if (claim.checkout) return claim.checkout;

  const appUrl = process.env.MIDTRANS_APP_URL?.trim().replace(/\/+$/, '');
  const response = await gatewayFetch(`${SNAP_ORIGIN}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(appUrl ? { 'X-Override-Notification': `${appUrl}/api/payment/webhook` } : {}),
    },
    body: JSON.stringify({
      transaction_details: { order_id: payment.id, gross_amount: payment.amount },
      item_details: [{ id: 'DENDA', price: payment.amount, quantity: 1, name: 'Denda keterlambatan praktikum' }],
      enabled_payments: ['gopay', 'bank_transfer'],
      page_expiry: { unit: 'minutes', duration: claim.minutesLeft },
      expiry: { unit: 'minutes', duration: claim.minutesLeft },
      ...(appUrl ? { callbacks: { finish: `${appUrl}/denda` } } : {}),
    }),
  });
  const snap = await response.json().catch(() => null) as { token?: string; redirect_url?: string } | null;
  if (!response.ok || typeof snap?.token !== 'string' || !isSandboxCheckoutUrl(snap.redirect_url)) throw new PaymentError(502, 'gateway_error');

  const { token, redirect_url: redirectUrl } = snap;
  return db.runTransaction(async (tx) => {
    const current = (await tx.get(paymentRef)).data() as StoredPayment | undefined;
    const fine = (await tx.get(fineRef)).data() as Fine | undefined;
    assertPayable(fine, payment.nim);
    if (current?.status !== 'pending' || fine.latestOrderId !== payment.id ||
        current.checkoutLeaseUntil !== claim.leaseUntil) throw new PaymentError(409, 'payment_pending');
    tx.update(paymentRef, { snapToken: token, redirectUrl, updatedAt: Date.now() });
    return { orderId: payment.id, snapToken: token, redirectUrl };
  });
}

async function applyStatus(db: Db, orderId: string, status: PaymentStatus, gatewayStatus: GatewayStatus) {
  const paymentRef = db.collection('payments').doc(orderId);
  return db.runTransaction(async (tx) => {
    const payment = (await tx.get(paymentRef)).data() as StoredPayment | undefined;
    if (!payment) throw new PaymentError(404, 'payment_not_found');
    if (payment.status !== 'pending') return payment.status;
    if (gatewayStatus.transaction_status === 'page_expired' && payment.midtransStatus) return payment.status;

    const fineRef = db.collection('fines').doc(payment.fineId);
    const fine = (await tx.get(fineRef)).data() as Fine | undefined;
    if (!fine || fine.nim !== payment.nim || fine.amount !== payment.amount) throw new PaymentError(409, 'payment_mismatch');
    const now = Date.now();
    if (status !== payment.status || payment.midtransStatus !== gatewayStatus.transaction_status ||
        payment.midtransTransactionId !== gatewayStatus.transaction_id || payment.paymentType !== gatewayStatus.payment_type) {
      tx.update(paymentRef, {
        status, updatedAt: now, midtransStatus: gatewayStatus.transaction_status,
        midtransTransactionId: gatewayStatus.transaction_id, paymentType: gatewayStatus.payment_type,
        ...(status === 'success' ? { paidAt: now } : {}),
      });
    }
    if (status === 'pending') return status;

    const success = status === 'success';
    if (fine.latestOrderId === orderId && fine.status === 'pending') {
      tx.update(fineRef, success ? { status: 'paid', paidAt: now } : { status: 'unpaid' });
    }
    const notice: AppNotification = {
      id: `payment-${orderId}-${status}`, nim: payment.nim, createdAt: now,
      type: success ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
      title: success ? 'Pembayaran berhasil' : 'Pembayaran gagal atau kedaluwarsa',
      body: success ? `Pembayaran denda ${formatRupiah(payment.amount)} terverifikasi.` : `Pembayaran ${formatRupiah(payment.amount)} belum berhasil. Cek kembali tagihanmu.`,
      href: success ? '/denda/riwayat' : `/denda/${payment.fineId}`,
    };
    tx.create(db.collection('notifications').doc(notice.id), notice);
    return status;
  });
}

async function refreshStatus(db: Db, payment: StoredPayment) {
  if (payment.status !== 'pending') return payment.status;
  const response = await gatewayFetch(`${STATUS_ORIGIN}/v2/${encodeURIComponent(payment.id)}/status`);
  const body = await response.json().catch(() => null) as GatewayStatus | null;
  if (body?.status_code === '404' && (response.ok || response.status === 404)) {
    // Snap has no Core API record before a method is selected. Only release the order after the page has expired.
    if (!payment.midtransStatus && Date.now() > checkoutDeadline(payment) + 5 * MINUTE) {
      return applyStatus(db, payment.id, 'failed', { transaction_status: 'page_expired' });
    }
    return payment.status;
  }
  if (!response.ok || body?.order_id !== payment.id || !matchesAmount(body, payment.amount) || !body.transaction_status) {
    throw new PaymentError(502, 'gateway_status_invalid');
  }
  const status = midtransPaymentStatus(body.transaction_status, body.fraud_status);
  return status ? applyStatus(db, payment.id, status, body) : payment.status;
}

export function handlePaymentCreate(request: Request) {
  return respond(async () => {
    const { db, nim } = await praktikan(request);
    const body = await request.json().catch(() => null) as { fineId?: unknown } | null;
    if (!validFineId(body?.fineId)) throw new PaymentError(400, 'bad_request');
    serverKey();
    const fineId = body.fineId;
    let payment = await reservePayment(db, nim, fineId);
    if (payment.redirectUrl || payment.midtransStatus || Date.now() >= checkoutDeadline(payment)) {
      const status = await refreshStatus(db, payment);
      if (status === 'success') throw new PaymentError(409, 'fine_not_payable');
      if (status === 'failed') payment = await reservePayment(db, nim, fineId);
    }
    return openCheckout(db, payment);
  });
}

export function handlePaymentStatus(request: Request) {
  return respond(async () => {
    const { db, nim } = await praktikan(request);
    const orderId = new URL(request.url).searchParams.get('orderId');
    if (!validOrderId(orderId)) throw new PaymentError(400, 'bad_request');
    const payment = (await db.collection('payments').doc(orderId).get()).data() as StoredPayment | undefined;
    if (!payment || payment.nim !== nim) throw new PaymentError(404, 'payment_not_found');
    return { status: await refreshStatus(db, payment) };
  });
}

export function handlePaymentWebhook(request: Request) {
  return respond(async () => {
    const body = await request.json().catch(() => null) as GatewayStatus | null;
    if (!verifiedSignature(body, serverKey()) || !body?.order_id) throw new PaymentError(403, 'invalid_signature');
    const { db } = database();
    const payment = (await db.collection('payments').doc(body.order_id).get()).data() as StoredPayment | undefined;
    if (!payment) return { accepted: true };
    if (!matchesAmount(body, payment.amount)) throw new PaymentError(403, 'payment_mismatch');

    // The signature covers the order and amount. Query Midtrans for the current status, including fraud status.
    await refreshStatus(db, payment);
    return { accepted: true };
  });
}
