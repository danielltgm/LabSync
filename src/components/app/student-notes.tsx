import { EyeOff, MessageSquareText, Pencil, Trash } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useConfirm } from '@/components/app/confirm';
import { Chip, EmptyState, Segmented, Surface } from '@/components/app/primitives';
import { Pill } from '@/components/app/status';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Textarea } from '@/components/ui/textarea';
import { useMe, useStore } from '@/data/store';
import type { StudentNote } from '@/data/types';
import { useNow } from '@/hooks/use-now';
import { relativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Quick starts for the usual feedback; the asisten edits from there. */
const TEMPLATES = [
  'Bagus, pertahankan.',
  'Kurang lengkap: ',
  'Nilai belum maksimal karena ',
  'Untuk pertemuan berikutnya, coba ',
  'Terlambat mengumpulkan.',
];

type Visibility = StudentNote['visibility'];

/** "P8 · Topik" for a meeting note, "Seluruh kelas" otherwise. */
export function useNoteScope() {
  const { state } = useStore();
  return (n: Pick<StudentNote, 'sessionId'>) => {
    const s = n.sessionId ? state.sessions.find((x) => x.id === n.sessionId) : undefined;
    return s ? `P${s.meetingNo} · ${s.topic}` : 'Seluruh kelas';
  };
}

export function notesFor(notes: StudentNote[], classId: string, nim: string) {
  return notes.filter((n) => n.classId === classId && n.nim === nim).sort((a, b) => b.createdAt - a.createdAt);
}

function NoteCard({ note, onEdit, onDelete }: { note: StudentNote; onEdit?: () => void; onDelete?: () => void }) {
  const { state } = useStore();
  const now = useNow(60_000);
  const scope = useNoteScope();
  const author = state.users.find((u) => u.nim === note.authorNim)?.name ?? 'Asisten';
  return (
    <View className={cn('gap-2 rounded-2xl p-3.5', note.visibility === 'STAF' ? 'bg-muted border-border border border-dashed' : 'bg-card border-border border')}>
      <View className="flex-row flex-wrap items-center gap-2">
        <Text className="font-mono text-[11px] font-bold uppercase" numberOfLines={1}>
          {scope(note)}
        </Text>
        {note.visibility === 'STAF' && <Pill tone="neutral" label="Internal" />}
      </View>
      <Text className="text-[15px] leading-6">{note.body}</Text>
      <View className="flex-row items-center gap-2">
        <Text className="text-muted-foreground min-w-0 flex-1 text-xs" numberOfLines={1}>
          {author} · {relativeTime(note.updatedAt ?? note.createdAt, now)}
          {note.updatedAt ? ' · diubah' : ''}
        </Text>
        {onEdit && (
          <Pressable accessibilityRole="button" accessibilityLabel="Ubah catatan" onPress={onEdit} hitSlop={8} className="active:opacity-60">
            <Icon as={Pencil} className="text-muted-foreground size-4" />
          </Pressable>
        )}
        {onDelete && (
          <Pressable accessibilityRole="button" accessibilityLabel="Hapus catatan" onPress={onDelete} hitSlop={8} className="active:opacity-60">
            <Icon as={Trash} className="text-destructive size-4" />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/**
 * Asisten notes about one praktikan in one class: every note so far, plus a composer.
 * `sessionId` preselects a meeting (opened from that meeting's recap); `assignmentId` ties the note to a grade.
 */
export function StudentNotesDialog({
  classId,
  nim,
  sessionId,
  assignmentId,
  onClose,
}: {
  classId: string;
  nim: string | null;
  sessionId?: string;
  assignmentId?: string;
  onClose: () => void;
}) {
  const { state, saveNote, deleteNote, toast } = useStore();
  const me = useMe();
  const { confirm, dialog } = useConfirm();
  const student = nim ? state.users.find((u) => u.nim === nim) : undefined;
  const sessions = useMemo(
    () => state.sessions.filter((s) => s.classId === classId && s.status !== 'DIBATALKAN').sort((a, b) => b.meetingNo - a.meetingNo),
    [state.sessions, classId],
  );
  const notes = nim ? notesFor(state.notes, classId, nim) : [];

  const [body, setBody] = useState('');
  const [scope, setScope] = useState<string>(sessionId ?? '');
  const [visibility, setVisibility] = useState<Visibility>('PRAKTIKAN');
  const [editing, setEditing] = useState<StudentNote | null>(null);
  const [busy, setBusy] = useState(false);
  const [prevKey, setPrevKey] = useState<string | null>(null);
  const key = nim ? `${nim}:${sessionId ?? ''}` : null;
  if (key !== prevKey) {
    setPrevKey(key);
    setBody('');
    setScope(sessionId ?? '');
    setVisibility('PRAKTIKAN');
    setEditing(null);
  }

  const save = () => {
    if (!nim || body.trim().length < 2) return;
    setBusy(true);
    saveNote({
      id: editing?.id,
      classId,
      nim,
      sessionId: (editing ? editing.sessionId : scope) || undefined,
      assignmentId: editing ? editing.assignmentId : assignmentId,
      body,
      visibility,
    })
      .then(() => {
        toast({
          title: editing ? 'Catatan diperbarui' : 'Catatan tersimpan',
          body: visibility === 'PRAKTIKAN' ? `${student?.name.split(' ')[0] ?? 'Praktikan'} bisa membacanya.` : 'Hanya asisten dan aslab yang bisa membaca.',
          tone: 'success',
        });
        setBody('');
        setEditing(null);
      }, () => undefined)
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open={!!nim} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[94vw] max-w-lg gap-3 rounded-3xl">
        <DialogHeader>
          <DialogTitle>Catatan · {student?.name ?? nim}</DialogTitle>
          <DialogDescription>Masukan per pertemuan atau untuk seluruh kelas. Catatan internal tidak terlihat oleh praktikan.</DialogDescription>
        </DialogHeader>
        <ScrollView className="max-h-[60vh]" contentContainerClassName="gap-3" keyboardShouldPersistTaps="handled">
          <Surface className="gap-3 p-3.5">
            {!editing && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                <Chip label="Seluruh kelas" active={!scope} onPress={() => setScope('')} />
                {sessions.map((s) => (
                  <Chip key={s.id} label={`P${s.meetingNo}`} active={scope === s.id} onPress={() => setScope(s.id)} />
                ))}
              </ScrollView>
            )}
            <Textarea
              value={body}
              onChangeText={setBody}
              placeholder={scope || editing?.sessionId ? 'Mis. kenapa nilainya segini, apa yang kurang, apa yang perlu dicoba' : 'Evaluasi keseluruhan untuk praktikan ini'}
              className="min-h-24"
              maxLength={2000}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {TEMPLATES.map((t) => (
                <Chip key={t} label={t.replace(/:? $/, '…')} onPress={() => setBody((b) => (b.trim() ? `${b.trim()} ${t}` : t))} />
              ))}
            </ScrollView>
            <Segmented<Visibility>
              value={visibility}
              onChange={setVisibility}
              options={[
                { value: 'PRAKTIKAN', label: 'Untuk praktikan' },
                { value: 'STAF', label: 'Internal' },
              ]}
            />
            <View className="flex-row gap-2">
              {editing && (
                <Button
                  variant="outline"
                  className="h-11 flex-1 rounded-xl"
                  onPress={() => {
                    setEditing(null);
                    setBody('');
                  }}
                >
                  <Text>Batal ubah</Text>
                </Button>
              )}
              <Button className="h-11 flex-1 rounded-xl" disabled={busy || body.trim().length < 2} onPress={save}>
                <Icon as={visibility === 'STAF' ? EyeOff : MessageSquareText} className="text-primary-foreground size-4" />
                <Text>{busy ? 'Menyimpan…' : editing ? 'Simpan perubahan' : visibility === 'STAF' ? 'Simpan internal' : 'Kirim ke praktikan'}</Text>
              </Button>
            </View>
          </Surface>

          {notes.length === 0 ? (
            <EmptyState icon={MessageSquareText} title="Belum ada catatan" body="Catatan untuk praktikan muncul di halaman kelasnya dan dikirim sebagai notifikasi." />
          ) : (
            notes.map((n) => (
              <NoteCard
                key={n.id}
                note={n}
                onEdit={
                  n.authorNim === me.nim || me.role === 'SUPERADMIN'
                    ? () => {
                        setEditing(n);
                        setBody(n.body);
                        setVisibility(n.visibility);
                      }
                    : undefined
                }
                onDelete={
                  n.authorNim === me.nim || me.role === 'SUPERADMIN'
                    ? () =>
                        confirm({
                          title: 'Hapus catatan?',
                          body: 'Catatan hilang dari halaman praktikan. Penghapusan tercatat di log.',
                          confirmLabel: 'Hapus',
                          destructive: true,
                          onConfirm: () => void deleteNote(n.id),
                        })
                    : undefined
                }
              />
            ))
          )}
        </ScrollView>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}

/** Praktikan side: notes the asisten wrote for them in this class, newest first. */
export function MyNotes({ classId }: { classId: string }) {
  const { state } = useStore();
  const me = useMe();
  const notes = notesFor(state.notes, classId, me.nim).filter((n) => n.visibility === 'PRAKTIKAN');
  if (!notes.length) return null;
  return (
    <View className="gap-2.5">
      {notes.map((n) => (
        <NoteCard key={n.id} note={n} />
      ))}
    </View>
  );
}
