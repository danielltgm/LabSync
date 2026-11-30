import { useFocusEffect } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { useCallback, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import type { Fine, PaymentStatus } from '@/data/types';
import { firebase } from '@/firebase/client';
import { isSandboxCheckoutUrl } from '@/lib/fine-rules';

const API_BASE = Platform.OS === 'web' ? '' : (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');
const ERRORS: Record<string, string> = {
  sandbox_not_configured: 'Midtrans Sandbox belum dikonfigurasi di server.',
  api_not_configured: 'Alamat server pembayaran belum dikonfigurasi.',
  payment_pending: 'Transaksi masih diproses. Cek kembali statusnya sebentar lagi.',
  fine_not_payable: 'Tagihan ini sudah lunas atau dibebaskan.',
  unauthenticated: 'Sesi masuk berakhir. Silakan masuk lagi.',
};

async function paymentRequest<T>(nim: string, path: string, body?: object): Promise<T> {
  if (Platform.OS !== 'web' && !API_BASE) throw new Error('api_not_configured');
  const user = firebase?.auth.currentUser;
  if (!user || user.uid !== nim) throw new Error('unauthenticated');
  const response = await fetch(`${API_BASE}/api/payment/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error ?? 'payment_error');
  return result as T;
}

export function MidtransCheckout({ fine, demo }: { fine: Fine; demo: boolean }) {
  const [checkout, setCheckout] = useState<{ orderId: string; redirectUrl: string }>();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const checkingRef = useRef(false);
  const orderId = fine.status === 'pending' ? fine.latestOrderId : undefined;

  const refresh = useCallback(async (manual: boolean) => {
    if (!orderId || checkingRef.current) return;
    checkingRef.current = true;
    if (manual) setChecking(true);
    try {
      const { status } = await paymentRequest<{ status: PaymentStatus }>(fine.nim, `status?orderId=${encodeURIComponent(orderId)}`);
      if (manual) setMessage(status === 'pending' ? 'Midtrans masih menunggu pembayaran.' : 'Status terbaru sudah diterima.');
    } catch {
      if (manual) setMessage('Status belum bisa diperiksa. Coba lagi sebentar.');
    } finally {
      checkingRef.current = false;
      if (manual) setChecking(false);
    }
  }, [fine.nim, orderId]);

  useFocusEffect(useCallback(() => {
    if (demo || !orderId) return;
    let checks = 0;
    const timer = setInterval(() => {
      void refresh(false);
      if (++checks === 8) clearInterval(timer);
    }, 15_000);
    return () => clearInterval(timer);
  }, [demo, orderId, refresh]));

  const prepare = async () => {
    setBusy(true);
    setMessage('');
    try {
      const next = await paymentRequest<{ orderId: string; redirectUrl: string }>(fine.nim, 'create', { fineId: fine.id });
      if (!isSandboxCheckoutUrl(next.redirectUrl)) throw new Error('payment_error');
      setCheckout(next);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      setMessage(ERRORS[code] ?? 'Pembayaran belum bisa dibuka. Coba lagi sebentar.');
    } finally {
      setBusy(false);
    }
  };

  if (demo) return <Text className="text-muted-foreground text-sm">Masuk dengan akun Firebase untuk mencoba Midtrans Sandbox.</Text>;

  const readyCheckout = checkout && checkout.orderId === orderId ? checkout : undefined;
  return (
    <View className="gap-3">
      <Text className="text-muted-foreground text-sm">Pembayaran ini memakai Midtrans Sandbox untuk simulasi.</Text>
      {readyCheckout ? (
        <Button onPress={() => {
          void openBrowserAsync(readyCheckout.redirectUrl)
            .then(() => refresh(false))
            .catch(() => setMessage('Halaman Midtrans tidak bisa dibuka. Coba lagi.'));
        }}>
          <Text>Buka halaman Midtrans</Text>
        </Button>
      ) : (
        <Button disabled={busy} onPress={() => void prepare()}>
          <Text>{busy ? 'Menyiapkan pembayaran…' : orderId ? 'Lanjutkan pembayaran' : 'Bayar via Midtrans'}</Text>
        </Button>
      )}
      {!!orderId && (
        <Button variant="outline" disabled={busy || checking} onPress={() => void refresh(true)}>
          <Text>{checking ? 'Memeriksa status…' : 'Cek status pembayaran'}</Text>
        </Button>
      )}
      {!!message && <Text accessibilityLiveRegion="polite" className="text-muted-foreground text-sm">{message}</Text>}
    </View>
  );
}
