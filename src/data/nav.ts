import type { Href } from 'expo-router';
import type { LucideIcon } from 'lucide-react-native';
import {
  Bell,
  Building,
  CalendarDays,
  CalendarPlus,
  FilePlus2,
  FileText,
  History,
  LayoutDashboard,
  MapPin,
  QrCode,
  ScanLine,
  Receipt,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react-native';

import { useMe, useStore } from './store';
import type { NavSlot, Role } from './types';

/**
 * Bottom bar = Beranda · 3 slots the user picks · Profil. The middle slot gets the big button.
 * Everything not in the bar shows up under "Pintasan" on Beranda, so no feature is hidden.
 */
export const SLOT_META: Record<NavSlot, { label: string; icon: LucideIcon; href: Href; roles: Role[]; hint: string }> = {
  jadwal: { label: 'Jadwal', icon: CalendarDays, href: '/jadwal', roles: ['PRAKTIKAN', 'ASISTEN', 'SUPERADMIN'], hint: 'Pertemuan per hari dan bulan' },
  presensi: { label: 'Presensi', icon: ScanLine, href: '/presensi', roles: ['PRAKTIKAN', 'ASISTEN', 'SUPERADMIN'], hint: 'Presensi lokasi dan QR sesi' },
  kelas: { label: 'Kelas', icon: Users, href: '/kelas', roles: ['PRAKTIKAN', 'ASISTEN', 'SUPERADMIN'], hint: 'Kelas, anggota, rekap' },
  izin: { label: 'Izin', icon: FileText, href: '/izin', roles: ['PRAKTIKAN', 'ASISTEN', 'SUPERADMIN'], hint: 'Ajukan atau tinjau izin' },
  admin: { label: 'Pengguna', icon: ShieldCheck, href: '/admin', roles: ['SUPERADMIN'], hint: 'Peran dan akun' },
  peta: { label: 'Peta', icon: MapPin, href: '/peta', roles: ['PRAKTIKAN', 'ASISTEN', 'SUPERADMIN'], hint: 'Lokasi dan foto ruangan' },
  log: { label: 'Log', icon: History, href: '/log', roles: ['ASISTEN', 'SUPERADMIN'], hint: 'Siapa mengubah apa' },
  dasbor: { label: 'Dasbor', icon: LayoutDashboard, href: '/dasbor', roles: ['SUPERADMIN'], hint: 'Kegiatan lab dan keuangan denda' },
};

export const DEFAULT_SLOTS: Record<Role, NavSlot[]> = {
  PRAKTIKAN: ['jadwal', 'presensi', 'kelas'],
  ASISTEN: ['jadwal', 'presensi', 'kelas'],
  SUPERADMIN: ['kelas', 'dasbor', 'admin'],
};

export const SLOT_NAMES = ['Kiri', 'Tengah', 'Kanan'] as const;

export function slotsAllowed(role: Role) {
  return (Object.keys(SLOT_META) as NavSlot[]).filter((s) => SLOT_META[s].roles.includes(role));
}

/** The signed-in user's 3 slots (their choice when valid, otherwise the role default). */
export function useNavSlots(): NavSlot[] {
  const { state } = useStore();
  const me = useMe();
  const pref = state.navPrefs[me.nim];
  const allowed = slotsAllowed(me.role);
  if (pref && pref.length === 3 && new Set(pref).size === 3 && pref.every((s) => allowed.includes(s))) return pref;
  return DEFAULT_SLOTS[me.role];
}

/** Icon for the big centre button: presensi keeps the role-specific scan / QR glyph. */
export function centerIcon(slot: NavSlot, role: Role): LucideIcon {
  if (slot === 'presensi') return role === 'PRAKTIKAN' ? ScanLine : QrCode;
  return SLOT_META[slot].icon;
}

export interface Shortcut {
  key: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  href: Href;
}

/** Actions that are never tabs, per role. */
const EXTRA: Record<Role, Shortcut[]> = {
  PRAKTIKAN: [
    { key: 'izin-baru', label: 'Ajukan izin', hint: 'Sakit, keluarga, akademik', icon: FilePlus2, href: '/izin/baru' },
    { key: 'riwayat', label: 'Riwayat presensi', hint: 'Semua pertemuanmu', icon: History, href: '/riwayat' },
    { key: 'tagihan', label: 'Tagihan', hint: 'Denda dan pembayaran', icon: Receipt, href: '/tagihan' },
    { key: 'lab', label: 'Ruangan lab', hint: 'Foto dan petunjuk arah', icon: Building, href: '/lab' },
    { key: 'notifikasi', label: 'Notifikasi', hint: 'Sesi, jadwal, izin', icon: Bell, href: '/notifikasi' },
  ],
  ASISTEN: [
    { key: 'sesi-baru', label: 'Pertemuan baru', hint: 'Topik, materi, jadwal', icon: CalendarPlus, href: '/sesi/baru' },
    { key: 'lab', label: 'Ruangan lab', hint: 'Foto dan lokasi', icon: Building, href: '/lab' },
    { key: 'notifikasi', label: 'Notifikasi', hint: 'Izin dan sesi', icon: Bell, href: '/notifikasi' },
  ],
  SUPERADMIN: [
    { key: 'kelas-baru', label: 'Kelas baru', hint: 'Jadwal, asprak, praktikan', icon: UserPlus, href: '/kelas/baru' },
    { key: 'impor-kelas', label: 'Impor massal', hint: 'Kelas, praktikan, asprak', icon: Upload, href: '/impor/kelas' },
    { key: 'kebijakan', label: 'Kebijakan', hint: 'Toleransi terlambat & denda', icon: Receipt, href: '/kebijakan' },
    { key: 'lab', label: 'Ruangan lab', hint: 'Lokasi, radius, foto', icon: Building, href: '/lab' },
    { key: 'notifikasi', label: 'Notifikasi', hint: 'Permintaan dan info', icon: Bell, href: '/notifikasi' },
  ],
};

const asShortcut = (s: NavSlot): Shortcut => ({ key: s, label: SLOT_META[s].label, hint: SLOT_META[s].hint, icon: SLOT_META[s].icon, href: SLOT_META[s].href });

/** Every shortcut the role can have, bar features included (for picking them in Atur beranda). */
export function allShortcuts(role: Role): Shortcut[] {
  return [...slotsAllowed(role).map(asShortcut), ...EXTRA[role]];
}

/** Shortcuts offered first when someone switches Beranda to "Pintasan dulu". */
export const SUGGESTED_SHORTCUTS: Record<Role, string[]> = {
  PRAKTIKAN: ['presensi', 'izin-baru', 'jadwal', 'tagihan', 'riwayat', 'kelas'],
  ASISTEN: ['presensi', 'izin', 'jadwal', 'sesi-baru', 'kelas', 'log'],
  SUPERADMIN: ['kelas', 'admin', 'dasbor', 'kelas-baru', 'impor-kelas', 'kebijakan'],
};

/**
 * What Pintasan shows: the shortcuts picked in Atur beranda, in that order, or by default everything
 * the role can open that is not already in its bar.
 */
export function useShortcuts(picked?: string[]): Shortcut[] {
  const me = useMe();
  const slots = useNavSlots();
  if (picked?.length) {
    const all = new Map(allShortcuts(me.role).map((s) => [s.key, s]));
    const list = picked.map((k) => all.get(k)).filter((x): x is Shortcut => !!x);
    if (list.length) return list;
  }
  const tabs = slotsAllowed(me.role)
    .filter((s) => !slots.includes(s))
    .map(asShortcut);
  return [...tabs, ...EXTRA[me.role]];
}
