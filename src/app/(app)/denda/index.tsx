import { Wallet } from 'lucide-react-native';

import { EmptyState } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { FineCard, paymentSessionLabel } from '@/components/payment/fine-card';
import { useMe, useStore } from '@/data/store';

export default function FinesScreen() {
  const { state } = useStore();
  const me = useMe();
  const fines = me.role === 'PRAKTIKAN' ? state.fines.filter((item) => item.nim === me.nim).sort((a, b) => b.createdAt - a.createdAt) : [];
  const active = fines.filter((item) => item.status === 'unpaid' || item.status === 'pending');
  const closed = fines.filter((item) => item.status === 'paid' || item.status === 'waived');

  return (
    <Screen header={<PageHeader title="Tagihan denda" />}>
      {me.role !== 'PRAKTIKAN' ? (
        <EmptyState icon={Wallet} title="Khusus praktikan" />
      ) : (
        <>
          {fines.length === 0 && <EmptyState icon={Wallet} title="Belum ada tagihan" body="Denda keterlambatan praktikum akan muncul di sini." />}
          {active.length > 0 && <Section title="Tagihan aktif">{active.map((fine) => <FineCard key={fine.id} fine={fine} sessionLabel={paymentSessionLabel(state, fine.sessionId)} />)}</Section>}
          {closed.length > 0 && <Section title="Lunas dan dibebaskan">{closed.map((fine) => <FineCard key={fine.id} fine={fine} sessionLabel={paymentSessionLabel(state, fine.sessionId)} />)}</Section>}
        </>
      )}
    </Screen>
  );
}
