import { FEATURES } from '@/config/features';

import type { HomeBlock, HomeLayout, Role } from './types';

/*
 * Beranda layout per account: which blocks show, in what order, how big the meeting card is, and
 * which shortcuts sit in Pintasan. Some praktikan want the shortcuts first instead of one big
 * schedule card; others like it as it is, so the default stays and everyone can change it.
 */

export const BLOCK_META: Record<HomeBlock, { label: string; hint: string }> = {
  jadwal: { label: 'Kartu utama', hint: 'Pertemuan yang sedang jalan atau berikutnya' },
  pintasan: { label: 'Pintasan', hint: 'Tombol cepat: presensi, izin, tagihan…' },
  ringkasan: { label: 'Ringkasan angka', hint: 'Kehadiran, izin, sesi minggu ini' },
  ulasan: { label: 'Ulasan pertemuan', hint: 'Ajakan memberi ulasan setelah praktikum' },
  'hari-ini': { label: 'Jadwal hari ini', hint: 'Urutan pertemuan hari ini' },
  berikutnya: { label: 'Berikutnya', hint: 'Tiga pertemuan setelah hari ini' },
  'izin-masuk': { label: 'Izin masuk', hint: 'Izin praktikan yang perlu ditinjau' },
  'praktikum-kamu': { label: 'Praktikum kamu', hint: 'Kelas yang kamu ikuti sebagai praktikan' },
  perhatian: { label: 'Perlu perhatian', hint: 'Kelas tanpa asprak, kehadiran rendah' },
  berlangsung: { label: 'Sedang berlangsung', hint: 'Sesi yang sedang dibuka di semua lab' },
};

/** Blocks that only exist while their feature is on (src/config/features.ts). */
const OFF_BLOCKS = new Set<HomeBlock>(FEATURES.reviews ? [] : ['ulasan']);
const onlyOn = (blocks: HomeBlock[]) => blocks.filter((b) => !OFF_BLOCKS.has(b));

/** Blocks each role has, in their default order. */
export const ROLE_BLOCKS: Record<Role, HomeBlock[]> = {
  PRAKTIKAN: onlyOn(['jadwal', 'ringkasan', 'ulasan', 'hari-ini', 'berikutnya', 'pintasan']),
  ASISTEN: onlyOn(['jadwal', 'ringkasan', 'izin-masuk', 'hari-ini', 'praktikum-kamu', 'ulasan', 'pintasan']),
  SUPERADMIN: onlyOn(['jadwal', 'ringkasan', 'pintasan', 'perhatian', 'praktikum-kamu', 'ulasan', 'berlangsung']),
};

/** The meeting card can be hidden only as long as it isn't live (see Beranda). */
export const ALWAYS_SHOWN: HomeBlock[] = ['jadwal'];

/** Ready-made layouts for the "Gaya beranda" picker. */
export const PRESETS: { key: string; label: string; hint: string; layout: (role: Role) => HomeLayout }[] = [
  {
    key: 'jadwal',
    label: 'Jadwal dulu',
    hint: 'Kartu pertemuan besar di atas (bawaan)',
    layout: (role) => ({ order: ROLE_BLOCKS[role], hidden: [], hero: 'besar', shortcuts: [] }),
  },
  {
    key: 'pintasan',
    label: 'Pintasan dulu',
    hint: 'Tombol cepat di atas, kartu pertemuan ringkas',
    layout: (role) => ({ order: ['pintasan', ...ROLE_BLOCKS[role].filter((b) => b !== 'pintasan')], hidden: [], hero: 'ringkas', shortcuts: [] }),
  },
  {
    key: 'ringkas',
    label: 'Ringkas',
    hint: 'Hanya pertemuan, pintasan, dan hari ini',
    layout: (role) => ({
      order: ['jadwal', 'pintasan', ...ROLE_BLOCKS[role].filter((b) => b !== 'jadwal' && b !== 'pintasan')],
      hidden: ROLE_BLOCKS[role].filter((b) => !['jadwal', 'pintasan', 'hari-ini', 'izin-masuk', 'perhatian'].includes(b)),
      hero: 'ringkas',
      shortcuts: [],
    }),
  },
];

const ALL_BLOCKS = Object.keys(BLOCK_META) as HomeBlock[];
const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** Validates a layout from untrusted input (also what the app writes to users/{nim}.home). */
export function cleanHomeLayout(raw: unknown): HomeLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const blocks = (v: unknown) => (Array.isArray(v) ? uniq(v.filter((b): b is HomeBlock => ALL_BLOCKS.includes(b as HomeBlock))) : []);
  const shortcuts = Array.isArray(r.shortcuts) ? uniq(r.shortcuts.filter((k): k is string => typeof k === 'string' && /^[a-z-]{2,32}$/.test(k))).slice(0, 12) : [];
  return {
    order: blocks(r.order),
    hidden: blocks(r.hidden).filter((b) => !ALWAYS_SHOWN.includes(b)),
    hero: r.hero === 'ringkas' ? 'ringkas' : 'besar',
    shortcuts,
  };
}

/** The layout to draw for a role: saved choices, with any block the role has but the save lacks put back in its default place. */
export function resolveLayout(role: Role, saved: HomeLayout | undefined | null): HomeLayout & { blocks: HomeBlock[] } {
  const defaults = ROLE_BLOCKS[role];
  const clean = saved ? cleanHomeLayout(saved) : null;
  const order = (clean?.order ?? []).filter((b) => defaults.includes(b));
  for (const b of defaults) {
    if (order.includes(b)) continue;
    // Insert after the block that precedes it by default (or at the start).
    const prev = defaults.slice(0, defaults.indexOf(b)).reverse().find((x) => order.includes(x));
    order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, b);
  }
  const hidden = (clean?.hidden ?? []).filter((b) => defaults.includes(b));
  return {
    order,
    hidden,
    hero: clean?.hero ?? 'besar',
    shortcuts: clean?.shortcuts ?? [],
    blocks: order.filter((b) => !hidden.includes(b)),
  };
}

/** Same layout as the role default (saving it clears the preference instead). */
export function isDefaultLayout(role: Role, l: HomeLayout) {
  const d = ROLE_BLOCKS[role];
  return l.hero === 'besar' && !l.hidden.length && !l.shortcuts.length && l.order.length === d.length && l.order.every((b, i) => b === d[i]);
}
