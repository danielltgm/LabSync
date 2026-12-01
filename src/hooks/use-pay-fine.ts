import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { useStore } from '@/data/store';

/**
 * Pays a fine: the server creates the Midtrans transaction, the praktikan pays on Midtrans's own
 * page, then the server re-checks the order with Midtrans. Nothing here decides the result; the
 * bill and payment update through Firestore once the server has verified them.
 */
export function usePayFine() {
  const { payFine, checkPayment } = useStore();
  const [busy, setBusy] = useState<string | null>(null);

  const pay = useCallback(
    async (fineId: string) => {
      setBusy(fineId);
      try {
        const web = Platform.OS === 'web' && typeof window !== 'undefined';
        const returnUrl = web ? `${window.location.origin}/tagihan` : Linking.createURL('/tagihan');
        const started = await payFine(fineId, returnUrl).catch(() => null);
        if (!started) return;
        if (web) {
          // Same tab: Midtrans sends the browser back to /tagihan?order=…, which asks the server.
          window.location.assign(started.redirectUrl);
          return;
        }
        // Custom tab; closes when Midtrans redirects back to labsync://tagihan (or when closed by hand).
        await WebBrowser.openAuthSessionAsync(started.redirectUrl, returnUrl).catch(() => null);
        await checkPayment(started.orderId);
      } finally {
        setBusy(null);
      }
    },
    [payFine, checkPayment],
  );

  return { pay, busy };
}
