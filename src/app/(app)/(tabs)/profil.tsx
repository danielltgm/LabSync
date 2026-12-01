import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import {
  ArrowLeftRight,
  Bell,
  BellOff,
  Building,
  Copy,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  History,
  House,
  LayoutGrid,
  LocateFixed,
  KeyRound,
  LogOut,
  Mail,
  Palette,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AccountList, AccountSwitcher, LogoutAllDialog } from '@/components/app/account-switcher';
import { ChangePasswordDialog } from '@/components/app/change-password';
import { ConfirmDialog } from '@/components/app/confirm';
import { DemoLocationPicker } from '@/components/app/demo-location';
import { Mascot } from '@/components/app/mascot';
import { BarPlacementPicker, NavCustomizer, ROLE_STYLE } from '@/components/app/nav-customizer';
import { Avatar, Columns, IconTile, ListRow, Meter, RowDivider, RowGroup, Segmented, Surface } from '@/components/app/primitives';
import { Screen, Section } from '@/components/app/screen';
import { Pill } from '@/components/app/status';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { SLOT_META, useNavSlots } from '@/data/nav';
import { attendedClasses, classesForUser, studentStats } from '@/data/selectors';
import { useMe, useMyRoles, useStore, useUnreadCount } from '@/data/store';
import { useHomeLayout } from '@/hooks/use-home-layout';
import { useLayout } from '@/hooks/use-layout';
import { setPrefs, usePrefs } from '@/hooks/use-prefs';
import { setThemePreference, useThemePreference, type ThemePreference } from '@/hooks/use-theme';
import { angkatanOf } from '@/lib/nim';
import { enablePush, PUSH_SUPPORTED } from '@/lib/push';
import { cn } from '@/lib/utils';
import { useWidgetPrefs } from '@/widgets/prefs';
import { WIDGET_THEME_CATALOG } from '@/widgets/theme';

const ROLE_LABEL = { PRAKTIKAN: 'Praktikan', ASISTEN: 'Asprak', SUPERADMIN: 'Aslab' } as const;

export default function ProfileScreen() {
  const { state, logout, logoutAll, toast, accounts } = useStore();
  const me = useMe();
  const unread = useUnreadCount();
  const theme = useThemePreference();
  const prefs = usePrefs();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [switching, setSwitching] = useState(false);
  const nextAccount = accounts.find((a) => a.nim !== me.nim);
  const classes = useMemo(() => classesForUser(state, me), [state, me]);
  // Own attendance whenever this account takes a class (an asisten who takes another course too).
  const attended = useMemo(() => attendedClasses(state, me), [state, me]);
  const stats = useMemo(() => (attended.length ? studentStats(state, me.nim) : null), [state, me.nim, attended.length]);
  const [changingPassword, setChangingPassword] = useState(false);
  const roles = useMyRoles();
  const [customizing, setCustomizing] = useState(false);
  const slots = useNavSlots();
  const home = useHomeLayout();
  const homeLabel = home.blocks[0] === 'pintasan' ? 'Pintasan dulu' : home.hero === 'ringkas' ? 'Kartu ringkas' : 'Jadwal dulu (bawaan)';
  const widgetPrefs = useWidgetPrefs();
  const widgetThemeLabel = WIDGET_THEME_CATALOG.find((t) => t.id === widgetPrefs.theme)?.label ?? 'Ikuti kelas';
  const { wide } = useLayout();

  return (
    <Screen tabs>
      {/* Wide screens: identity and activity on the left, settings on the right. Phones stack them. */}
      <Columns
        main={
          <>
            <Surface className="bg-ink gap-4 overflow-hidden p-5">
              <View className="absolute -right-20 -top-20 size-64 rounded-full border-[30px] border-white/5" />
              <View className="flex-row items-start justify-between">
                <Avatar name={me.name} size="xl" />
                <Mascot mood="front" size={80} />
              </View>
              <View className="gap-1">
                <Text className="text-ink-foreground font-display text-[40px] font-extrabold uppercase leading-[40px]">{me.name}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Salin NIM"
                  onPress={() => {
                    void Clipboard.setStringAsync(me.nim);
                    toast({ title: 'NIM disalin', tone: 'success' });
                  }}
                  className="flex-row items-center gap-1.5 self-start"
                >
                  <Text className="text-mustard font-mono text-sm font-bold">NIM {me.nim}</Text>
                  <Icon as={Copy} className="text-mustard size-3.5" />
                </Pressable>
              </View>
              <View className="flex-row flex-wrap gap-2">
                {roles.map((r) => (
                  <View key={r} className={cn('rounded-full px-3 py-1.5', ROLE_STYLE[r].bg)}>
                    <Text className={cn('font-mono text-[11px] font-bold uppercase', ROLE_STYLE[r].fg)}>{ROLE_LABEL[r]}</Text>
                  </View>
                ))}
                {!!angkatanOf(me) && (
                  <View className="rounded-full bg-white/10 px-3 py-1.5">
                    <Text className="text-ink-foreground font-mono text-[11px] font-bold">Angkatan {angkatanOf(me)}</Text>
                  </View>
                )}
                <View className="rounded-full bg-white/10 px-3 py-1.5">
                  <Text className="text-ink-foreground font-mono text-[11px] font-bold">{classes.length} kelas</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSwitching(true)}
                  className="bg-mustard flex-row items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3 active:opacity-80"
                >
                  <Icon as={ArrowLeftRight} className="text-on-bright size-3.5" strokeWidth={2.6} />
                  <Text className="text-on-bright font-mono text-[11px] font-bold uppercase">
                    {accounts.length > 1 ? `Ganti akun · ${accounts.length}` : 'Ganti akun'}
                  </Text>
                </Pressable>
              </View>
              <View className="flex-row items-center gap-1.5">
                <Icon as={Mail} className="text-ink-muted size-3.5" />
                <Text className="text-ink-muted text-[13px]">{me.email}</Text>
              </View>
            </Surface>

            {stats && (
              <Section title="Kehadiranku">
                <Surface className="gap-4 p-4">
                  {stats.perClass.map((p) => (
                    <View key={p.cls.id} className="gap-1.5">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="min-w-0 flex-1 text-sm font-semibold" numberOfLines={1}>
                          {p.course.name}
                        </Text>
                        <Text
                          className={cn('font-display text-xl font-extrabold', p.tally.rate < 80 ? 'text-warning-ink' : 'text-foreground')}
                        >
                          {p.tally.rate}%
                        </Text>
                      </View>
                      <Meter value={p.tally.rate} tone={p.tally.rate < 75 ? 'danger' : p.tally.rate < 80 ? 'warning' : 'brand'} />
                    </View>
                  ))}
                </Surface>
              </Section>
            )}

            <Section title="Aktivitas">
              <RowGroup>
                <ListRow
                  title="Notifikasi"
                  subtitle={unread ? `${unread} belum dibaca` : 'Semua sudah dibaca'}
                  leading={<IconTile icon={Bell} size="sm" />}
                  onPress={() => router.push('/notifikasi')}
                />
                {me.role === 'PRAKTIKAN' && (
                  <>
                    <RowDivider />
                    <ListRow
                      title="Riwayat presensi"
                      leading={<IconTile icon={RotateCcw} tone="success" size="sm" />}
                      onPress={() => router.push('/riwayat')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Pengajuan izin"
                      leading={<IconTile icon={FileText} tone="warning" size="sm" />}
                      onPress={() => router.push('/izin')}
                    />
                  </>
                )}
                {me.role !== 'PRAKTIKAN' && attended.length > 0 && (
                  <>
                    <RowDivider />
                    <ListRow
                      title="Riwayat presensiku"
                      subtitle={`${attended.length} kelas yang kamu ikuti`}
                      leading={<IconTile icon={RotateCcw} tone="success" size="sm" />}
                      onPress={() => router.push('/riwayat')}
                    />
                  </>
                )}
                {me.role === 'ASISTEN' && (
                  <>
                    <RowDivider />
                    <ListRow
                      title="Kelas & praktikan"
                      leading={<IconTile icon={Users} size="sm" />}
                      onPress={() => router.push('/kelas')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Tinjau izin"
                      leading={<IconTile icon={FileText} tone="warning" size="sm" />}
                      onPress={() => router.push('/izin')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Lokasi & radius lab"
                      leading={<IconTile icon={Building} tone="info" size="sm" />}
                      onPress={() => router.push('/lab')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Export rekap Excel"
                      leading={<IconTile icon={FileSpreadsheet} tone="success" size="sm" />}
                      onPress={() => router.push('/kelas')}
                    />
                  </>
                )}
                {me.role !== 'PRAKTIKAN' && (
                  <>
                    <RowDivider />
                    <ListRow
                      title="Log perubahan"
                      subtitle={me.role === 'SUPERADMIN' ? 'Semua perubahan di semua kelas' : 'Perubahan di kelasmu'}
                      leading={<IconTile icon={History} tone="neutral" size="sm" />}
                      onPress={() => router.push('/log')}
                    />
                  </>
                )}
                {me.role === 'SUPERADMIN' && (
                  <>
                    <RowDivider />
                    <ListRow
                      title="Konsol aslab"
                      subtitle="Pengguna, peran, penugasan asisten"
                      leading={<IconTile icon={ShieldCheck} size="sm" />}
                      onPress={() => router.push('/admin')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Lokasi & radius lab"
                      leading={<IconTile icon={Building} tone="info" size="sm" />}
                      onPress={() => router.push('/lab')}
                    />
                    <RowDivider />
                    <ListRow
                      title="Semua kelas"
                      leading={<IconTile icon={GraduationCap} tone="success" size="sm" />}
                      onPress={() => router.push('/kelas')}
                    />
                  </>
                )}
              </RowGroup>
            </Section>
          </>
        }
        side={
          <>
            <Section title="Akun di perangkat ini">
              <AccountList />
            </Section>

            <Section title="Keamanan">
              <RowGroup>
                <ListRow
                  title="Ubah password"
                  subtitle="Butuh password lama"
                  leading={<IconTile icon={KeyRound} tone="neutral" size="sm" />}
                  onPress={() => setChangingPassword(true)}
                />
              </RowGroup>
            </Section>
            <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />

            <Section title="Beranda, widget & bottom bar">
              <RowGroup>
                <ListRow
                  title="Atur beranda"
                  subtitle={homeLabel}
                  leading={<IconTile icon={House} tone="warning" size="sm" />}
                  onPress={() => router.push('/atur-beranda')}
                />
                <RowDivider />
                <ListRow
                  title="Atur widget"
                  subtitle={`Tema ${widgetThemeLabel}${widgetPrefs.showMascot ? ' · Labi aktif' : ''}`}
                  leading={<IconTile icon={Palette} tone="info" size="sm" />}
                  onPress={() => router.push('/atur-widget')}
                />
                <RowDivider />
                <ListRow
                  title="Atur bottom bar"
                  subtitle={`Beranda · ${slots.map((s) => SLOT_META[s].label).join(' · ')} · Profil`}
                  leading={<IconTile icon={LayoutGrid} tone="brand" size="sm" />}
                  onPress={() => setCustomizing(true)}
                />
              </RowGroup>
              <BarPlacementPicker value={prefs.barPlacement} onChange={(v) => setPrefs({ barPlacement: v })} wide={wide} />
              <NavCustomizer open={customizing} onOpenChange={setCustomizing} />
            </Section>

            <Section title="Tampilan">
              <Segmented<ThemePreference>
                value={theme}
                onChange={setThemePreference}
                options={[
                  { value: 'system', label: 'Sistem' },
                  { value: 'light', label: 'Terang' },
                  { value: 'dark', label: 'Gelap' },
                ]}
              />
            </Section>

            <Section title="Notifikasi & izin perangkat">
              <RowGroup>
                <ListRow
                  title="Push notification"
                  subtitle={
                    !PUSH_SUPPORTED
                      ? 'Di web, notifikasi muncul saat LabSync dibuka. Push ada di aplikasi Android.'
                      : prefs.push === 'granted'
                      ? 'Aktif di perangkat ini, untuk semua akun di sini'
                      : prefs.push === 'denied'
                        ? 'Ditolak. Pemberitahuan tetap masuk ke kotak notifikasi.'
                        : 'Belum diizinkan'
                  }
                  leading={
                    <IconTile
                      icon={prefs.push === 'granted' ? Bell : BellOff}
                      tone={prefs.push === 'granted' ? 'success' : 'danger'}
                      size="sm"
                    />
                  }
                  trailing={
                    <Switch
                      checked={PUSH_SUPPORTED && prefs.push === 'granted'}
                      disabled={!PUSH_SUPPORTED}
                      onCheckedChange={(on) =>
                        on
                          ? void enablePush().then((r) => toast({ title: r.message, tone: r.ok ? 'success' : 'danger' }))
                          : setPrefs({ push: 'denied' })
                      }
                    />
                  }
                  chevron={false}
                />
                <RowDivider />
                <ToggleRow label="Sesi dibuka" checked={prefs.notifySessionOpened} onChange={(v) => setPrefs({ notifySessionOpened: v })} />
                <RowDivider />
                <ToggleRow label="Perubahan jadwal" checked={prefs.notifySchedule} onChange={(v) => setPrefs({ notifySchedule: v })} />
                <RowDivider />
                <ToggleRow label="Keputusan izin" checked={prefs.notifyLeave} onChange={(v) => setPrefs({ notifyLeave: v })} />
                <RowDivider />
                <ToggleRow label="Denda & pembayaran" checked={prefs.notifyPayment} onChange={(v) => setPrefs({ notifyPayment: v })} />
                <RowDivider />
                <View className="gap-2 px-4 py-3">
                  <Text className="text-[15px] font-medium">Pengingat sebelum sesi</Text>
                  <Segmented
                    value={String(prefs.reminderMin)}
                    onChange={(v) => setPrefs({ reminderMin: Number(v) as 0 | 15 | 30 | 60 })}
                    options={[
                      { value: '0', label: 'Mati' },
                      { value: '15', label: '15 mnt' },
                      { value: '30', label: '30 mnt' },
                      { value: '60', label: '1 jam' },
                    ]}
                  />
                </View>
                <RowDivider />
                <ListRow
                  title="Akses lokasi"
                  subtitle="Dipakai hanya saat halaman presensi dan peta dibuka"
                  leading={<IconTile icon={LocateFixed} tone="info" size="sm" />}
                  chevron={false}
                  trailing={<Pill tone="success" label="Saat dipakai" />}
                />
              </RowGroup>
            </Section>

            <RowGroup>
              <ListRow
                title="Lihat pengenalan lagi"
                subtitle="Tur singkat fitur LabSync bareng Labi"
                leading={<IconTile icon={Sparkles} tone="warning" size="sm" />}
                onPress={() => router.push('/pengenalan')}
              />
            </RowGroup>

            {/* Location simulation is a development aid only; release builds always use real GPS. */}
            {__DEV__ && (
              <Section title="Pengembangan">
                <DemoLocationPicker />
              </Section>
            )}

            <Pressable
              accessibilityRole="button"
              onPress={() => setConfirmLogout(true)}
              className="bg-coral h-14 flex-row items-center justify-center gap-2 rounded-full active:opacity-90"
            >
              <Icon as={LogOut} className="text-on-bright size-5" strokeWidth={2.4} />
              <Text className="text-on-bright text-base font-bold">{accounts.length > 1 ? `Keluar dari ${me.name.split(' ')[0]}` : 'Keluar'}</Text>
            </Pressable>
            {accounts.length > 1 && (
              <Pressable accessibilityRole="button" onPress={() => setConfirmAll(true)} className="items-center py-1 active:opacity-70">
                <Text className="text-destructive text-sm font-semibold">Keluar dari semua akun ({accounts.length})</Text>
              </Pressable>
            )}
            <Text className="text-muted-foreground text-center text-xs">LabSync · Sprint 3</Text>
          </>
        }
      />

      <ConfirmDialog
        open={confirmLogout}
        onOpenChange={setConfirmLogout}
        title={nextAccount ? `Keluar dari ${me.name}?` : 'Keluar dari LabSync?'}
        body={
          nextAccount
            ? `Akun lain tetap masuk. Kamu pindah ke ${nextAccount.name}. Untuk memakai akun ini lagi perlu kata sandinya.`
            : 'Kamu perlu masuk lagi dengan NIM/email dan kata sandi.'
        }
        confirmLabel="Keluar"
        destructive
        onConfirm={() => void logout()}
      />
      <LogoutAllDialog open={confirmAll} onOpenChange={setConfirmAll} onConfirm={() => void logoutAll()} count={accounts.length} />
      <AccountSwitcher open={switching} onOpenChange={setSwitching} />
    </Screen>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <View className="min-h-12 flex-row items-center gap-3 px-4 py-2.5">
      <Text className="min-w-0 flex-1 text-[15px]">{label}</Text>
      <Switch checked={checked} onCheckedChange={onChange} />
    </View>
  );
}
