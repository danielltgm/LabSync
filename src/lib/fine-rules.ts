import type { Lab, Session } from '@/data/types';

export const DEFAULT_FINE_AMOUNT = 10_000;

export const fineIdFor = (sessionId: string, nim: string) => `${sessionId}__${nim}`;

export function resolveFineAmount(session: Pick<Session, 'fineAmount'>, lab?: Pick<Lab, 'defaultFineAmount'>): number {
  return [session.fineAmount, lab?.defaultFineAmount, DEFAULT_FINE_AMOUNT].find(
    (amount): amount is number => typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0,
  ) ?? DEFAULT_FINE_AMOUNT;
}

export const formatRupiah = (amount: number) => `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;
