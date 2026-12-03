import { router, useLocalSearchParams } from 'expo-router';
import { ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';

import { ASLAB_ONLY_BODY, ASLAB_ONLY_TITLE } from '@/components/app/new-session-gate';
import { EmptyState } from '@/components/app/primitives';
import { PageHeader, Screen, goBack } from '@/components/app/screen';
import { SessionForm, sessionFormDefaults } from '@/components/app/session-form';
import { SessionShareSheet } from '@/components/app/share-buttons';
import { useMe, useMyClasses, useStore } from '@/data/store';
import { fromDateTimeInput } from '@/lib/format';

export default function NewSession() {
  const params = useLocalSearchParams<{ kelas?: string }>();
  const { state, createSessions, toast } = useStore();
  const me = useMe();
  const classes = useMyClasses();
  const [value, setValue] = useState(() => sessionFormDefaults(classes.find((c) => c.id === params.kelas) ?? classes[0]));
  // Right after creating, offer to share the (first) new meeting with the class.
  const [created, setCreated] = useState<string | null>(null);

  // New meetings are the aslab's; asprak reschedule the ones they have.
  if (me.role !== 'SUPERADMIN') {
    return (
      <Screen header={<PageHeader title="Pertemuan baru" />}>
        <EmptyState icon={ShieldCheck} title={ASLAB_ONLY_TITLE} body={ASLAB_ONLY_BODY} actionLabel="Lihat jadwal" onAction={() => router.replace('/jadwal')} />
      </Screen>
    );
  }

  return (
    <Screen header={<PageHeader title="Pertemuan baru" subtitle="Topik, materi, dan jadwal" />}>
      <SessionForm
        mode="create"
        value={value}
        onChange={setValue}
        classes={classes}
        courses={state.courses}
        labs={state.labs}
        submitLabel={value.repeatWeeks > 1 ? `Buat ${value.repeatWeeks} pertemuan` : 'Buat pertemuan'}
        onSubmit={async () => {
          const ids = await createSessions({
            classId: value.classId,
            topic: value.topic.trim(),
            description: value.description.trim() || 'Belum ada keterangan.',
            startsAt: fromDateTimeInput(value.date, value.time),
            durationMin: value.durationMin,
            labId: value.labId,
            repeatWeeks: value.repeatWeeks,
            materials: value.materials,
          });
          toast({ title: `${ids.length} pertemuan dibuat`, body: 'Sesi berstatus terjadwal. Buka sesi saat praktikum dimulai.', tone: 'success' });
          setCreated(ids[0]);
        }}
      />
      {created && (
        <SessionShareSheet
          sessionId={created}
          open
          title="Pertemuan dibuat. Bagikan ke kelas?"
          onOpenChange={(o) => {
            if (!o) {
              setCreated(null);
              goBack();
            }
          }}
        />
      )}
    </Screen>
  );
}
