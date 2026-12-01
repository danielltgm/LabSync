import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { Role } from './types';

/** An account signed in on this device. Only the profile summary is kept here, never a password. */
export interface SavedAccount {
  /** Firebase app name holding this account's session (demo mode: `demo:<nim>`). */
  slot: string;
  nim: string;
  name: string;
  role: Role;
  /** Every role, the account's own first (e.g. asisten who also takes a course). */
  roles?: Role[];
  email?: string;
}

interface Registry {
  /** Slot to open on launch. */
  active: string | null;
  list: SavedAccount[];
}

const KEY = 'labsync.accounts.v1';
let registry: Registry = { active: null, list: [] };
let loaded = false;
let loading: Promise<Registry> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Reads the saved accounts once; later calls return the same promise. */
export function loadAccounts(): Promise<Registry> {
  loading ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Registry>;
        registry = { active: parsed.active ?? null, list: Array.isArray(parsed.list) ? parsed.list : [] };
      }
    })
    .catch(() => undefined)
    .then(() => {
      loaded = true;
      emit();
      return registry;
    });
  return loading;
}

function save(next: Registry) {
  registry = next;
  AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  emit();
}

export const accountsLoaded = () => loaded;
export const savedAccounts = () => registry.list;

/** Adds or refreshes an account, newest first, and makes it the one opened on launch. */
export function rememberAccount(account: SavedAccount) {
  const prev = registry.list.find((a) => a.slot === account.slot);
  const unchanged =
    prev && prev.nim === account.nim && prev.name === account.name && prev.role === account.role && (prev.roles ?? []).join() === (account.roles ?? []).join() && prev.email === account.email && registry.active === account.slot;
  if (unchanged) return;
  // One entry per NIM. A profile update keeps its place in the list; a new account goes first.
  const others = registry.list.filter((a) => a.slot !== account.slot && a.nim !== account.nim);
  const list = prev ? registry.list.filter((a) => a.slot === account.slot || a.nim !== account.nim).map((a) => (a.slot === account.slot ? account : a)) : [account, ...others];
  save({ active: account.slot, list });
}

export function setActiveSlot(slot: string | null) {
  if (registry.active === slot) return;
  save({ ...registry, active: slot });
}

export function forgetAccount(slot: string) {
  const list = registry.list.filter((a) => a.slot !== slot);
  save({ active: registry.active === slot ? (list[0]?.slot ?? null) : registry.active, list });
}

export function forgetAllAccounts() {
  save({ active: null, list: [] });
}

export function useSavedAccounts() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => registry.list,
    () => registry.list,
  );
}
