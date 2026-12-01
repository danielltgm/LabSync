import type { User } from '@/data/types';

/**
 * UNDIP NIM: 14 digits, the 7th–8th are the entry year. 24060124120001 → 2024.
 * Lecturer NIPs (18 digits, start with a birth date) and other formats have no angkatan.
 */
export function angkatanFromNim(nim: string): number | undefined {
  if (!/^\d{14}$/.test(nim)) return undefined;
  const year = 2000 + Number(nim.slice(6, 8));
  const now = new Date().getFullYear();
  return year >= 2000 && year <= now + 1 ? year : undefined;
}

/** Angkatan for display and filters: set by hand when it exists, otherwise read from the NIM. Staff NIPs have none. */
export function angkatanOf(u: Pick<User, 'nim' | 'angkatan' | 'role'>): number | undefined {
  if (u.angkatan) return u.angkatan;
  return u.role === 'SUPERADMIN' ? undefined : angkatanFromNim(u.nim);
}
