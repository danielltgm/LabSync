import type { Lab, PaymentStatus, Session } from '@/data/types';

export const DEFAULT_FINE_AMOUNT = 10_000;

export const fineIdFor = (sessionId: string, nim: string) => `${sessionId}__${nim}`;

export function resolveFineAmount(session: Pick<Session, 'fineAmount'>, lab?: Pick<Lab, 'defaultFineAmount'>): number {
  return [session.fineAmount, lab?.defaultFineAmount, DEFAULT_FINE_AMOUNT].find(
    (amount): amount is number => typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0,
  ) ?? DEFAULT_FINE_AMOUNT;
}

export function midtransPaymentStatus(status: string, fraud?: string): PaymentStatus | undefined {
  if (status === 'settlement' || (status === 'capture' && fraud === 'accept')) return 'success';
  if (status === 'pending' || (status === 'capture' && fraud === 'challenge')) return 'pending';
  if (['deny', 'cancel', 'expire', 'failure'].includes(status) || (status === 'capture' && fraud === 'deny')) return 'failed';
}

export const formatRupiah = (amount: number) => `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;

export function isSandboxCheckoutUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/app\.sandbox\.midtrans\.com\/snap\/(?:v2\/vtweb|v3\/redirection)\/[\w-]+(?:\?[^\s#]*)?$/.test(url);
}
