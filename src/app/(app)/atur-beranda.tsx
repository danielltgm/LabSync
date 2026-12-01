import { ArrowDown, ArrowUp, Check, Eye, EyeOff, LayoutGrid, Lock, RotateCcw, Smartphone } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { NavCustomizer, SHORTCUT_TONE } from '@/components/app/nav-customizer';
import { IconTile, ListRow, RowGroup, Segmented, Surface } from '@/components/app/primitives';
import { goBack, PageHeader, Screen, Section } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { ALWAYS_SHOWN, BLOCK_META, isDefaultLayout, PRESETS, resolveLayout, ROLE_BLOCKS } from '@/data/home-layout';
import { allShortcuts, SUGGESTED_SHORTCUTS, useShortcuts } from '@/data/nav';
import { useMe, useStore } from '@/data/store';
import type { HomeBlock, HomeLayout } from '@/data/types';
import { cn } from '@/lib/utils';

/**
 * Atur beranda: what Beranda shows and in which order. Some praktikan want shortcuts first rather
 * than the big meeting card, so it is theirs to arrange; the live meeting card always stays.
 */
export default function HomeLayoutScreen() {
  const { state, setHomeLayout, toast } = useStore();
  const me = useMe();
  const saved = useMemo(() => resolveLayout(me.role, state.homePrefs[me.nim]), [me.role, me.nim, state.homePrefs]);
  const [draft, setDraft] = useState<HomeLayout>({ order: saved.order, hidden: saved.hidden, hero: saved.hero, shortcuts: saved.shortcuts });
  const [barOpen, setBarOpen] = useState(false);
  const blocks = ROLE_BLOCKS[me.role];
  const defaultShortcuts = useShortcuts();
  const catalog = allShortcuts(me.role);
  const picked = draft.shortcuts.length ? draft.shortcuts : defaultShortcuts.map((s) => s.key);
  const dirty = JSON.stringify(draft) !== JSON.stringify({ order: saved.order, hidden: saved.hidden, hero: saved.hero, shortcuts: saved.shortcuts });
  const preset = PRESETS.find((p) => JSON.stringify(withShortcuts(p.layout(me.role), p.key)) === JSON.stringify(draft))?.key;

  function withShortcuts(l: HomeLayout, key: string): HomeLayout {
    // "Pintasan dulu" also picks the shortcuts people reach for most (presensi, izin, tagihan…).
    return key === 'pintasan' ? { ...l, shortcuts: SUGGESTED_SHORTCUTS[me.role].filter((k) => catalog.some((c) => c.key === k)) } : l;
  }

  const move = (b: HomeBlock, dir: -1 | 1) =>
    setDraft((d) => {
      const order = [...d.order];
      const i = order.indexOf(b);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= order.length) return d;
      [order[i], order[j]] = [order[j], order[i]];
      return { ...d, order };
    });
  const toggle = (b: HomeBlock) =>
    setDraft((d) => ({ ...d, hidden: d.hidden.includes(b) ? d.hidden.filter((x) => x !== b) : [...d.hidden, b] }));
  const toggleShortcut = (key: string) =>
    setDraft((d) => {
      const cur = d.shortcuts.length ? d.shortcuts : defaultShortcuts.map((s) => s.key);
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      return { ...d, shortcuts: next };
    });

  const save = async () => {
    try {
      await setHomeLayout(isDefaultLayout(me.role, draft) ? null : draft);
      toast({ title: 'Beranda diperbarui', tone: 'success' });
      goBack();
    } catch {
      // The store already showed the error.
    }
  };

  return (
    <Screen width="medium" header={<PageHeader title="Atur beranda" subtitle="Susun Beranda sesuai kebiasaanmu" />}>
      <Section title="Gaya">
        <View className="gap-2">
          {PRESETS.map((p) => {
            const l = withShortcuts(p.layout(me.role), p.key);
            const on = preset === p.key;
            return (
              <Pressable
                key={p.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setDraft(l)}
                className={cn('flex-row items-center gap-3 rounded-[24px] border-2 p-3', on ? 'border-primary bg-brand-soft' : 'bg-card border-transparent active:opacity-90')}
              >
                <MiniPhone layout={l} role={me.role} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-[15px] font-bold">{p.label}</Text>
                  <Text className="text-muted-foreground text-xs leading-4">{p.hint}</Text>
                </View>
                {on && (
                  <View className="bg-primary size-6 items-center justify-center rounded-full">
                    <Icon as={Check} className="text-primary-foreground size-3.5" strokeWidth={3} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title="Kartu pertemuan">
        <Surface className="gap-2 p-4">
          <Segmented<HomeLayout['hero']>
            value={draft.hero}
            onChange={(hero) => setDraft((d) => ({ ...d, hero }))}
            options={[
              { value: 'besar', label: 'Besar' },
              { value: 'ringkas', label: 'Ringkas' },
            ]}
          />
          <Text className="text-muted-foreground text-xs">
            {draft.hero === 'besar' ? 'Poster besar dengan tombol presensi.' : 'Satu baris: kelas, jam, ruang, dan tombol presensi saat sesi dibuka.'}
          </Text>
        </Surface>
      </Section>

      <Section title="Urutan">
        <RowGroup>
          {draft.order
            .filter((b) => blocks.includes(b))
            .map((b, i, list) => {
              const hidden = draft.hidden.includes(b);
              const locked = ALWAYS_SHOWN.includes(b);
              return (
                <View key={b} className={cn('flex-row items-center gap-2 px-4 py-2.5', i > 0 && 'border-border border-t')}>
                  <View className="min-w-0 flex-1">
                    <Text className={cn('text-[15px] font-semibold', hidden && 'text-muted-foreground line-through')}>{BLOCK_META[b].label}</Text>
                    <Text className="text-muted-foreground text-xs" numberOfLines={1}>{BLOCK_META[b].hint}</Text>
                  </View>
                  <RoundIcon icon={ArrowUp} label={`Naikkan ${BLOCK_META[b].label}`} disabled={i === 0} onPress={() => move(b, -1)} />
                  <RoundIcon icon={ArrowDown} label={`Turunkan ${BLOCK_META[b].label}`} disabled={i === list.length - 1} onPress={() => move(b, 1)} />
                  <RoundIcon
                    icon={locked ? Lock : hidden ? EyeOff : Eye}
                    label={locked ? 'Selalu tampil' : hidden ? `Tampilkan ${BLOCK_META[b].label}` : `Sembunyikan ${BLOCK_META[b].label}`}
                    disabled={locked}
                    active={!hidden && !locked}
                    onPress={() => toggle(b)}
                  />
                </View>
              );
            })}
        </RowGroup>
        <Text className="text-muted-foreground px-1 text-xs">Kartu utama selalu tampil, supaya sesi yang sedang dibuka tidak terlewat.</Text>
      </Section>

      <Section title="Isi pintasan">
        <View className="flex-row flex-wrap gap-2">
          {catalog.map((s) => {
            const on = picked.includes(s.key);
            const n = picked.indexOf(s.key) + 1;
            return (
              <Pressable
                key={s.key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={s.label}
                onPress={() => toggleShortcut(s.key)}
                className={cn('min-w-[45%] flex-1 flex-row items-center gap-2.5 rounded-2xl border-2 p-2.5', on ? 'border-primary bg-brand-soft' : 'bg-card border-transparent active:opacity-90')}
              >
                <IconTile icon={s.icon} tone={SHORTCUT_TONE[s.key] ?? 'neutral'} size="sm" />
                <Text className="min-w-0 flex-1 text-[13px] font-semibold" numberOfLines={1}>{s.label}</Text>
                {on && (
                  <View className="bg-primary size-5 items-center justify-center rounded-full">
                    <Text className="text-primary-foreground font-mono text-[10px] font-bold">{n}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        <View className="flex-row items-center justify-between gap-2 px-1">
          <Text className="text-muted-foreground min-w-0 flex-1 text-xs">Nomor = urutan tampil. {draft.shortcuts.length ? '' : 'Bawaan: semua yang tidak ada di bottom bar.'}</Text>
          {draft.shortcuts.length > 0 && (
            <Pressable hitSlop={8} onPress={() => setDraft((d) => ({ ...d, shortcuts: [] }))}>
              <Text className="text-primary text-xs font-semibold">Pakai bawaan</Text>
            </Pressable>
          )}
        </View>
      </Section>

      <Section title="Bottom bar">
        <RowGroup>
          <ListRow title="Atur bottom bar" subtitle="Pilih 3 menu di tengah" leading={<IconTile icon={Smartphone} size="sm" tone="neutral" />} onPress={() => setBarOpen(true)} />
        </RowGroup>
        <NavCustomizer open={barOpen} onOpenChange={setBarOpen} />
      </Section>

      <View className="flex-row gap-2">
        <Button
          variant="ghost"
          className="h-12 rounded-2xl"
          disabled={isDefaultLayout(me.role, draft)}
          onPress={() => setDraft({ order: ROLE_BLOCKS[me.role], hidden: [], hero: 'besar', shortcuts: [] })}
        >
          <Icon as={RotateCcw} className="size-4" />
          <Text>Bawaan</Text>
        </Button>
        <Button className="h-12 flex-1 rounded-2xl" disabled={!dirty} onPress={() => void save()}>
          <Icon as={LayoutGrid} className="text-primary-foreground size-4" />
          <Text>Simpan beranda</Text>
        </Button>
      </View>
    </Screen>
  );
}

function RoundIcon({ icon, label, onPress, disabled, active }: { icon: typeof Eye; label: string; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={cn('size-9 items-center justify-center rounded-full', active ? 'bg-brand-soft' : 'bg-muted', disabled ? 'opacity-35' : 'active:opacity-70')}
    >
      <Icon as={icon} className={cn('size-4', active ? 'text-brand-ink' : 'text-muted-foreground')} strokeWidth={2.4} />
    </Pressable>
  );
}

/** Tiny phone outline with the layout's blocks as bars: what Beranda will look like. */
function MiniPhone({ layout, role }: { layout: HomeLayout; role: Parameters<typeof resolveLayout>[0] }) {
  const r = resolveLayout(role, layout);
  const bar = (b: HomeBlock) => {
    if (b === 'jadwal') return <View key={b} className={cn('bg-violet rounded-md', r.hero === 'ringkas' ? 'h-2.5' : 'h-6')} />;
    if (b === 'pintasan')
      return (
        <View key={b} className="flex-row gap-0.5">
          {[0, 1, 2].map((i) => (
            <View key={i} className="bg-coral h-2.5 flex-1 rounded-[3px]" />
          ))}
        </View>
      );
    if (b === 'ringkasan')
      return (
        <View key={b} className="flex-row gap-0.5">
          {[0, 1, 2].map((i) => (
            <View key={i} className="bg-mustard h-2 flex-1 rounded-[3px]" />
          ))}
        </View>
      );
    return <View key={b} className="bg-foreground/15 h-1.5 rounded-full" />;
  };
  return (
    <View className="border-foreground/20 bg-background h-[86px] w-[50px] gap-1 overflow-hidden rounded-[12px] border-2 p-1.5">
      {r.blocks.slice(0, 6).map(bar)}
    </View>
  );
}
