import {
  Check,
  LayoutGrid,
  Pin,
  RefreshCw,
  RotateCcw,
  Sparkles,
  SquareRoundCorner,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { RowDivider, RowGroup, Segmented, Surface } from '@/components/app/primitives';
import { PageHeader, Screen, Section } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { useMe, useStore } from '@/data/store';
import { useNow } from '@/hooks/use-now';
import { useColors } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { buildWidgetData } from '@/widgets/data';
import type { WidgetName } from '@/widgets/labsync-widgets';
import {
  DEFAULT_WIDGET_PREFS,
  DOCK_CATALOG,
  saveWidgetPrefs,
  useWidgetPrefs,
  type WidgetAppearance,
  type WidgetDockAction,
  type WidgetPattern,
  type WidgetPrefs,
  type WidgetRadius,
  type WidgetSummaryGauge,
  type WidgetSummarySlot,
} from '@/widgets/prefs';
import { LiveWidgetPreview } from '@/widgets/preview';
import { pinWidget, refreshWidgets, WIDGET_PLATFORM_SUPPORTED } from '@/widgets/sync';
import { WIDGET_THEME_CATALOG } from '@/widgets/theme';

type WallpaperId = 'dark' | 'light' | 'mesh';

const WALLPAPERS: { id: WallpaperId; label: string; bg: string; accentA: string; accentB: string }[] = [
  { id: 'dark', label: 'Gelap', bg: '#0E1016', accentA: '#2D2758', accentB: '#4A2438' },
  { id: 'mesh', label: 'Warna', bg: '#1D2B45', accentA: '#6B66F0', accentB: '#F46143' },
  { id: 'light', label: 'Terang', bg: '#D6E4DC', accentA: '#A6E4EF', accentB: '#F5C443' },
];

const PATTERNS: { value: WidgetPattern; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'cincin', label: 'Cincin' },
  { value: 'titik', label: 'Titik' },
  { value: 'garis', label: 'Garis' },
  { value: 'grid', label: 'Grid' },
  { value: 'polos', label: 'Polos' },
];

const DOCK_KEYS = Object.keys(DOCK_CATALOG) as WidgetDockAction[];

export default function WidgetStudioScreen() {
  const { state, toast } = useStore();
  const me = useMe();
  const now = useNow(30_000);
  const { scheme } = useColors();
  const saved = useWidgetPrefs();

  const [draft, setDraft] = useState<WidgetPrefs>(saved);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setDraft(saved);
  }, [saved]);
  const [selected, setSelected] = useState<WidgetName>('LabSyncNext');
  const [expandedSize, setExpandedSize] = useState(false);
  const [wallpaper, setWallpaper] = useState<WallpaperId>('mesh');
  const [offset, setOffset] = useState(0);
  const [saving, setSaving] = useState(false);

  const data = useMemo(() => buildWidgetData(state, me, now), [state, me, now]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const isDefault = JSON.stringify(draft) === JSON.stringify(DEFAULT_WIDGET_PREFS);

  const previewDims = useMemo(() => {
    if (selected === 'LabSyncNext') {
      return expandedSize ? { width: 320, height: 232 } : { width: 320, height: 158 };
    }
    if (selected === 'LabSyncSummary') {
      return expandedSize ? { width: 320, height: 158 } : { width: 168, height: 168 };
    }
    return { width: 320, height: 76 };
  }, [selected, expandedSize]);

  const previewMode: 'light' | 'dark' =
    draft.appearance === 'system' ? scheme : draft.appearance;

  const wp = WALLPAPERS.find((w) => w.id === wallpaper) ?? WALLPAPERS[1];

  const patch = (next: Partial<WidgetPrefs>) => {
    touched.current = true;
    setDraft((d) => ({ ...d, ...next }));
  };

  const toggleDockAction = (key: WidgetDockAction) => {
    touched.current = true;
    setDraft((d) => {
      const cur = [...d.dockActions];
      if (cur.includes(key)) {
        if (cur.length <= 1) return d;
        return { ...d, dockActions: cur.filter((x) => x !== key) };
      }
      if (cur.length >= 4) {
        return { ...d, dockActions: [...cur.slice(1), key] };
      }
      return { ...d, dockActions: [...cur, key] };
    });
  };

  const handleSave = async () => {
    if (draft.dockActions.length !== 4) {
      toast({ title: 'Pilih tepat 4 pintasan untuk widget Dock', tone: 'danger' });
      return;
    }
    setSaving(true);
    try {
      await saveWidgetPrefs(draft);
      await refreshWidgets();
      toast({ title: 'Gaya widget disimpan & diperbarui', tone: 'success' });
    } finally {
      setSaving(false);
    }
  };

  const handlePin = async () => {
    if (dirty && draft.dockActions.length === 4) {
      await saveWidgetPrefs(draft);
    }
    const ok = await pinWidget(selected);
    if (ok) {
      toast({ title: 'Ikuti pop-up launcher untuk menaruh widget', tone: 'success' });
    } else {
      toast({
        title: 'Launcher tidak mendukung pin otomatis. Tambah widget lewat tahan lama Home Screen → Widget → LabSync.',
        tone: 'default',
      });
    }
  };

  const handleRefresh = async () => {
    await refreshWidgets();
    toast({ title: 'Widget disegarkan', tone: 'success' });
  };

  return (
    <Screen
      width="medium"
      header={<PageHeader title="Atur widget" subtitle="Kustomisasi warna, maskot, motif & isi widget home screen" />}
    >
      {/* Live Widget Preview Stage */}
      <Surface className="gap-3 overflow-hidden p-4">
        <Segmented<WidgetName>
          value={selected}
          onChange={(w) => {
            setSelected(w);
            setExpandedSize(false);
          }}
          options={[
            { value: 'LabSyncNext', label: 'Jadwal' },
            { value: 'LabSyncSummary', label: 'Kehadiran' },
            { value: 'LabSyncQuick', label: 'Dock 4×1' },
          ]}
        />

        {/* Simulated Home Screen Wallpaper */}
        <View
          className="relative items-center justify-center overflow-hidden rounded-[26px] px-3 py-6"
          style={{ backgroundColor: wp.bg, minHeight: 210 }}
        >
          <View
            pointerEvents="none"
            className="absolute -left-14 -top-14 size-44 rounded-full"
            style={{ backgroundColor: wp.accentA, opacity: 0.45 }}
          />
          <View
            pointerEvents="none"
            className="absolute -bottom-16 -right-12 size-48 rounded-full"
            style={{ backgroundColor: wp.accentB, opacity: 0.4 }}
          />
          <LiveWidgetPreview
            widget={selected}
            data={data}
            prefs={draft}
            mode={previewMode}
            width={previewDims.width}
            height={previewDims.height}
            now={now}
            sessionOffset={offset}
            onStepOffset={(delta) => setOffset((o) => o + delta)}
          />
        </View>

        {/* Preview Controls Row */}
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <View className="flex-row items-center gap-1.5">
            <Text className="text-muted-foreground mr-1 text-xs font-medium">Latar:</Text>
            {WALLPAPERS.map((item) => {
              const on = item.id === wallpaper;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setWallpaper(item.id)}
                  className={cn(
                    'flex-row items-center gap-1.5 rounded-full border px-2.5 py-1',
                    on ? 'border-primary bg-brand-soft' : 'border-border bg-muted',
                  )}
                >
                  <View className="size-3 rounded-full" style={{ backgroundColor: item.bg }} />
                  <Text className="text-[11px] font-semibold">{item.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {selected !== 'LabSyncQuick' && (
            <Pressable
              onPress={() => setExpandedSize((v) => !v)}
              className={cn(
                'flex-row items-center gap-1.5 rounded-full border px-3 py-1',
                expandedSize ? 'border-primary bg-brand-soft' : 'border-border bg-muted',
              )}
            >
              <Icon as={LayoutGrid} className="text-foreground size-3" />
              <Text className="text-[11px] font-semibold">
                {selected === 'LabSyncNext'
                  ? expandedSize
                    ? 'Ukuran 4×3'
                    : 'Ukuran 4×2'
                  : expandedSize
                    ? 'Ukuran 4×2'
                    : 'Ukuran 2×2'}
              </Text>
            </Pressable>
          )}
        </View>

        {WIDGET_PLATFORM_SUPPORTED ? (
          <View className="flex-row gap-2">
            <Button variant="secondary" className="h-11 flex-1 rounded-2xl" onPress={() => void handlePin()}>
              <Icon as={Pin} className="text-foreground size-4" />
              <Text>Pasang ke Home Screen</Text>
            </Button>
            <Button variant="ghost" className="h-11 rounded-2xl px-3.5" onPress={() => void handleRefresh()}>
              <Icon as={RefreshCw} className="text-foreground size-4" />
            </Button>
          </View>
        ) : (
          <View className="bg-muted flex-row items-center gap-2 rounded-2xl px-3 py-2">
            <Icon as={Sparkles} className="text-primary size-4" />
            <Text className="text-muted-foreground min-w-0 flex-1 text-xs">
              Preview interaktif. Widget home screen aktif di aplikasi Android — pengaturanmu tetap tersimpan.
            </Text>
          </View>
        )}
      </Surface>

      {/* Theme & Color Picker */}
      <Section title="Tema & warna">
        <View className="flex-row flex-wrap gap-2">
          {WIDGET_THEME_CATALOG.map((t) => {
            const on = draft.theme === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => patch({ theme: t.id })}
                className={cn(
                  'min-w-[30%] flex-1 gap-2 rounded-[20px] border-2 p-3',
                  on ? 'border-primary bg-brand-soft' : 'bg-card border-transparent active:opacity-90',
                )}
              >
                <View className="flex-row items-center justify-between">
                  <View className="flex-row overflow-hidden rounded-full border border-black/10">
                    <View className="h-5 w-4" style={{ backgroundColor: t.swatch[0] }} />
                    <View className="h-5 w-4" style={{ backgroundColor: t.swatch[1] }} />
                  </View>
                  {on && (
                    <View className="bg-primary size-5 items-center justify-center rounded-full">
                      <Icon as={Check} className="text-primary-foreground size-3" strokeWidth={3} />
                    </View>
                  )}
                </View>
                <Text className="text-[13px] font-bold" numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text className="text-muted-foreground px-1 text-xs">
          {WIDGET_THEME_CATALOG.find((t) => t.id === draft.theme)?.hint}
        </Text>
      </Section>

      {/* Appearance & Glass Opacity */}
      <Section title="Mode & transparansi">
        <Surface className="gap-3 p-4">
          <View className="gap-1.5">
            <Text className="text-sm font-semibold">Mode warna</Text>
            <Segmented<WidgetAppearance>
              value={draft.appearance}
              onChange={(appearance) => patch({ appearance })}
              options={[
                { value: 'system', label: 'Sistem' },
                { value: 'light', label: 'Terang' },
                { value: 'dark', label: 'Gelap' },
              ]}
            />
          </View>
          {draft.theme === 'glass' && (
            <View className="gap-1.5">
              <Text className="text-sm font-semibold">Kepekatan kaca</Text>
              <Segmented<string>
                value={String(draft.glassOpacity)}
                onChange={(v) => patch({ glassOpacity: Number(v) as 45 | 65 | 85 })}
                options={[
                  { value: '45', label: 'Tipis 45%' },
                  { value: '65', label: 'Sedang 65%' },
                  { value: '85', label: 'Tebal 85%' },
                ]}
              />
            </View>
          )}
        </Surface>
      </Section>

      {/* Pattern, Shape & Mascot */}
      <Section title="Motif, bentuk & maskot">
        <Surface className="gap-4 p-4">
          <View className="gap-2">
            <Text className="text-sm font-semibold">Motif latar</Text>
            <View className="flex-row flex-wrap gap-1.5">
              {PATTERNS.map((p) => {
                const on = draft.pattern === p.value;
                return (
                  <Pressable
                    key={p.value}
                    onPress={() => patch({ pattern: p.value })}
                    className={cn(
                      'rounded-full border px-3.5 py-1.5',
                      on ? 'border-primary bg-primary' : 'border-border bg-muted',
                    )}
                  >
                    <Text className={cn('text-xs font-bold', on ? 'text-primary-foreground' : 'text-foreground')}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View className="gap-2">
            <View className="flex-row items-center gap-1.5">
              <Icon as={SquareRoundCorner} className="text-muted-foreground size-4" />
              <Text className="text-sm font-semibold">Sudut kartu</Text>
            </View>
            <Segmented<WidgetRadius>
              value={draft.radius}
              onChange={(radius) => patch({ radius })}
              options={[
                { value: 'round', label: 'Bulat' },
                { value: 'medium', label: 'Sedang' },
                { value: 'sharp', label: 'Tajam' },
              ]}
            />
          </View>

          <View className="flex-row items-center justify-between gap-3 pt-1">
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] font-semibold">Tampilkan maskot Labi</Text>
              <Text className="text-muted-foreground text-xs">
                Ekspresi Labi berubah otomatis ikut status live, kehadiran, dan denda
              </Text>
            </View>
            <Switch checked={draft.showMascot} onCheckedChange={(showMascot) => patch({ showMascot })} />
          </View>
        </Surface>
      </Section>

      {/* Content: LabSyncNext */}
      <Section title="Konten widget Jadwal (4×2)">
        <RowGroup>
          <View className="gap-2 px-4 py-3">
            <Text className="text-[15px] font-medium">Judul besar yang ditonjolkan</Text>
            <Segmented<'course' | 'topic'>
              value={draft.nextTitle}
              onChange={(nextTitle) => patch({ nextTitle })}
              options={[
                { value: 'course', label: 'Mata kuliah' },
                { value: 'topic', label: 'Topik pertemuan' },
              ]}
            />
          </View>
          <RowDivider />
          <ToggleRow
            label="Bar progres sesi live"
            hint="Tampilkan bar waktu berjalan atau progres kehadiran kelas (asprak)"
            checked={draft.nextShowProgress}
            onChange={(nextShowProgress) => patch({ nextShowProgress })}
          />
          <RowDivider />
          <ToggleRow
            label="Tombol geser sesi (‹ ›)"
            hint="Geser sampai 6 jadwal berikutnya langsung dari home screen"
            checked={draft.nextShowPager}
            onChange={(nextShowPager) => patch({ nextShowPager })}
          />
          <RowDivider />
          <ToggleRow
            label="Tombol aksi cepat"
            hint="Tampilkan tombol Presensi / Tampilkan QR / Detail di pojok kanan"
            checked={draft.nextShowAction}
            onChange={(nextShowAction) => patch({ nextShowAction })}
          />
        </RowGroup>
      </Section>

      {/* Content: LabSyncSummary */}
      <Section title="Konten widget Kehadiran (2×2)">
        <Surface className="gap-4 p-4">
          <View className="gap-1.5">
            <Text className="text-sm font-semibold">Gaya angka kehadiran</Text>
            <Segmented<WidgetSummaryGauge>
              value={draft.summaryGauge}
              onChange={(summaryGauge) => patch({ summaryGauge })}
              options={[
                { value: 'ring', label: 'Cincin progres' },
                { value: 'big', label: 'Angka besar + bar' },
              ]}
            />
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-semibold">Info tambahan di bagian bawah</Text>
            <View className="flex-row flex-wrap gap-1.5">
              {(
                [
                  { value: 'fines', label: 'Status denda' },
                  { value: 'breakdown', label: 'Rincian H·T·I·A' },
                  { value: 'lowest', label: 'Kelas terendah' },
                  { value: 'streak', label: 'Streak hadir' },
                ] as { value: WidgetSummarySlot; label: string }[]
              ).map((opt) => {
                const on = draft.summarySlot === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => patch({ summarySlot: opt.value })}
                    className={cn(
                      'rounded-full border px-3 py-1.5',
                      on ? 'border-primary bg-primary' : 'border-border bg-muted',
                    )}
                  >
                    <Text className={cn('text-xs font-bold', on ? 'text-primary-foreground' : 'text-foreground')}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Surface>
      </Section>

      {/* Content: LabSyncQuick (4x1 Dock) */}
      <Section title="Pintasan widget Dock (4×1)">
        <View className="flex-row flex-wrap gap-2">
          {DOCK_KEYS.map((key) => {
            const item = DOCK_CATALOG[key];
            const idx = draft.dockActions.indexOf(key);
            const on = idx >= 0;
            return (
              <Pressable
                key={key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() => toggleDockAction(key)}
                className={cn(
                  'min-w-[45%] flex-1 flex-row items-center gap-2.5 rounded-2xl border-2 p-2.5',
                  on ? 'border-primary bg-brand-soft' : 'bg-card border-transparent active:opacity-90',
                )}
              >
                <View className="size-8 items-center justify-center rounded-xl" style={{ backgroundColor: item.accent }}>
                  <Text className="font-mono text-xs font-extrabold" style={{ color: item.fg }}>
                    {on ? idx + 1 : '·'}
                  </Text>
                </View>
                <Text className="min-w-0 flex-1 text-[13px] font-semibold" numberOfLines={1}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text className="text-muted-foreground px-1 text-xs">
          Pilih 4 pintasan favorit ({draft.dockActions.length}/4 dipilih). Ketuk item baru untuk mengganti slot paling awal.
        </Text>
      </Section>

      {/* Save & Reset Bar */}
      <View className="flex-row gap-2">
        <Button
          variant="ghost"
          className="h-12 rounded-2xl"
          disabled={isDefault}
          onPress={() => {
            touched.current = true;
            setDraft(DEFAULT_WIDGET_PREFS);
          }}
        >
          <Icon as={RotateCcw} className="size-4" />
          <Text>Bawaan</Text>
        </Button>
        <Button className="h-12 flex-1 rounded-2xl" disabled={!dirty || saving} onPress={() => void handleSave()}>
          <Icon as={Sparkles} className="text-primary-foreground size-4" />
          <Text>{saving ? 'Menerapkan…' : 'Simpan & terapkan'}</Text>
        </Button>
      </View>
    </Screen>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View className="min-h-12 flex-row items-center gap-3 px-4 py-2.5">
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-medium">{label}</Text>
        {hint ? <Text className="text-muted-foreground text-xs">{hint}</Text> : null}
      </View>
      <Switch checked={checked} onCheckedChange={onChange} />
    </View>
  );
}
