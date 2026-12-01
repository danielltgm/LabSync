import { useLocalSearchParams } from 'expo-router';
import { CreditCard, Receipt, ShieldCheck } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { FineRow, PaymentRow } from '@/components/app/fines';
import { EmptyState, RowDivider, RowGroup, Segmented, Surface } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { isOpenFine, rupiah } from '@/data/fines';
import { useMe, useStore } from '@/data/store';
import { usePayFine } from '@/hooks/use-pay-fine';

/**
 * Praktikan: their lateness bills and payment history. Both come from Firestore (written by the
 * server), so they are the same after the app is closed and opened again.
 */
export default function BillsScreen() {
  const { state, checkPayment, toast } = useStore();
  const me = useMe();
  const { order } = useLocalSearchParams<{ order?: string }>();
  const [tab, setTab] = useState<'tagihan' | 'riwayat'>('tagihan');
  const { pay, busy } = usePayFine();

  // Back from the Midtrans page (web): ask the server to confirm the order with Midtrans.
  const checked = useRef<string | null>(null);
  useEffect(() => {
    if (!order || checked.current === order) return;
    checked.current = order;
    void checkPayment(order).then(() => toast({ title: 'Status pembayaran diperbarui', body: 'Dicek ulang ke Midtrans oleh server.', tone: 'default' }));
  }, [order, checkPayment, toast]);

  const fines = useMemo(() => state.fines.filter((f) => f.nim === me.nim), [state.fines, me.nim]);
  const payments = useMemo(() => state.payments.filter((p) => p.nim === me.nim), [state.payments, me.nim]);
  const open = fines.filter(isOpenFine);
  const closed = fines.filter((f) => !isOpenFine(f));
  const due = open.reduce((sum, f) => sum + f.amount, 0);
  const paidTotal = payments.filter((p) => p.status === 'SUCCESS').reduce((sum, p) => sum + p.amount, 0);

  return (
    <Screen header={<PageHeader title="Tagihan" subtitle="Denda keterlambatan praktikum" />}>
      <Surface className="bg-ink gap-3 p-5">
        <Text className="text-ink-foreground/70 font-mono text-[11px] font-bold uppercase">Belum dibayar</Text>
        <Text className="text-ink-foreground font-display text-[44px] font-extrabold leading-[48px]">{rupiah(due)}</Text>
        <Text className="text-ink-foreground/70 text-sm">
          {open.length ? `${open.length} tagihan terbuka` : 'Tidak ada tagihan terbuka'} · sudah dibayar {rupiah(paidTotal)}
        </Text>
        {open.length === 1 && (
          <Button className="bg-mustard h-12 rounded-2xl" disabled={!!busy} onPress={() => void pay(open[0].id)}>
            <Icon as={CreditCard} className="text-on-bright size-4" />
            <Text className="text-on-bright font-bold">{busy ? 'Membuka pembayaran…' : `Bayar ${rupiah(open[0].amount)}`}</Text>
          </Button>
        )}
      </Surface>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'tagihan', label: 'Tagihan', count: open.length || undefined },
          { value: 'riwayat', label: 'Riwayat bayar', count: payments.length || undefined },
        ]}
      />

      {tab === 'tagihan' ? (
        fines.length === 0 ? (
          <Surface>
            <EmptyState icon={Receipt} mood="happy" title="Bersih!" body="Kamu belum pernah terlambat. Presensi sebelum masa toleransi habis supaya tetap bebas denda." />
          </Surface>
        ) : (
          <>
            {open.length > 0 && (
              <Section title="Perlu dibayar">
                <RowGroup>
                  {open.map((f, i) => (
                    <View key={f.id}>
                      {i > 0 && <RowDivider />}
                      <FineRow state={state} fine={f} />
                    </View>
                  ))}
                </RowGroup>
              </Section>
            )}
            {closed.length > 0 && (
              <Section title="Selesai">
                <RowGroup>
                  {closed.map((f, i) => (
                    <View key={f.id}>
                      {i > 0 && <RowDivider />}
                      <FineRow state={state} fine={f} />
                    </View>
                  ))}
                </RowGroup>
              </Section>
            )}
          </>
        )
      ) : payments.length === 0 ? (
        <Surface>
          <EmptyState icon={CreditCard} title="Belum ada transaksi" body="Setiap kali kamu membuka halaman pembayaran, transaksinya tercatat di sini beserta statusnya." />
        </Surface>
      ) : (
        <RowGroup>
          {payments.map((p, i) => (
            <View key={p.id}>
              {i > 0 && <RowDivider />}
              <PaymentRow state={state} payment={p} />
            </View>
          ))}
        </RowGroup>
      )}

      <View className="flex-row items-start gap-2 px-1">
        <Icon as={ShieldCheck} className="text-muted-foreground mt-0.5 size-4" />
        <Text className="text-muted-foreground flex-1 text-xs leading-5">
          Pembayaran lewat Midtrans (sandbox, bukan uang asli). Status lunas hanya berubah setelah server menerima konfirmasi dari Midtrans. Membayar denda tidak mengubah status presensimu.
        </Text>
      </View>
    </Screen>
  );
}
