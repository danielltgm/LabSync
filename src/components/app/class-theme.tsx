import { Image } from 'expo-image';
import type { LucideIcon } from 'lucide-react-native';
import { Bot, Brain, Camera, Check, Code, Cpu, Database, FlaskConical, Globe, ImagePlus, Network, Paintbrush, Palette, RotateCcw, Shield, Smartphone, SquareTerminal, Trash } from 'lucide-react-native';
import { useId, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import Svg, { Circle, Defs, Line, Pattern, Rect } from 'react-native-svg';

import { Segmented } from '@/components/app/primitives';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useStore } from '@/data/store';
import type { ClassGroup, ClassTheme, ThemeColor, ThemeIcon, ThemePattern } from '@/data/types';
import { DEFAULT_THEME, THEME_COLORS, THEME_ICONS, THEME_PATTERNS, themeOf } from '@/lib/class-theme';
import { pickCoverPhoto } from '@/lib/photos';
import { cn } from '@/lib/utils';

/** Glyph for each theme icon (labels are in src/lib/class-theme.ts). */
export const THEME_GLYPHS: Record<ThemeIcon, LucideIcon> = {
  flask: FlaskConical,
  code: Code,
  cpu: Cpu,
  database: Database,
  network: Network,
  smartphone: Smartphone,
  globe: Globe,
  brain: Brain,
  bot: Bot,
  terminal: SquareTerminal,
  palette: Palette,
  shield: Shield,
};

/** Cover photo of a class, when it has one and it has loaded. */
export function useClassCover(cls: Pick<ClassGroup, 'id' | 'theme'> | undefined) {
  const { state } = useStore();
  if (!cls?.theme?.coverAt) return undefined;
  return state.classCovers.find((c) => c.id === cls.id)?.dataUrl;
}

/* ------------------------------------------------------------- pieces */

/** Decorative background in the class colour's ink: rings (the geofence motif), dots, stripes or nothing. */
export function ThemePatternLayer({ pattern, dark }: { pattern: ThemePattern; dark: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ink = dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)';
  if (pattern === 'polos') return null;
  if (pattern === 'cincin') {
    return (
      <>
        <View pointerEvents="none" className="absolute -bottom-24 -right-20 size-72 rounded-full border-[32px]" style={{ borderColor: ink }} />
        <View pointerEvents="none" className="absolute -bottom-8 -right-4 size-40 rounded-full border-[20px]" style={{ borderColor: ink }} />
      </>
    );
  }
  return (
    <View pointerEvents="none" className="absolute inset-0">
      <Svg width="100%" height="100%">
        <Defs>
          {pattern === 'titik' ? (
            <Pattern id={`p${id}`} width={18} height={18} patternUnits="userSpaceOnUse">
              <Circle cx={4} cy={4} r={2.2} fill={ink} />
            </Pattern>
          ) : (
            <Pattern id={`p${id}`} width={16} height={16} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
              <Line x1={0} y1={0} x2={0} y2={16} stroke={ink} strokeWidth={6} />
            </Pattern>
          )}
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#p${id})`} />
      </Svg>
    </View>
  );
}

/** Square tile in the class colour with its icon. */
export function ClassBadge({ theme, size = 'md', className }: { theme: ClassTheme; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) {
  const c = THEME_COLORS[theme.color];
  const box = size === 'lg' ? 'size-14 rounded-2xl' : size === 'sm' ? 'size-8 rounded-xl' : size === 'xs' ? 'size-5 rounded-md' : 'size-11 rounded-2xl';
  const glyph = size === 'lg' ? 'size-7' : size === 'sm' ? 'size-4' : size === 'xs' ? 'size-3' : 'size-5';
  return (
    <View className={cn('items-center justify-center', box, className)} style={{ backgroundColor: c.bg }}>
      <Icon as={THEME_GLYPHS[theme.icon]} className={cn(glyph, c.fgClass)} strokeWidth={2.4} />
    </View>
  );
}

/**
 * Coloured class header: colour, pattern, the cover photo faded in at 30%, icon, name.
 * Staff of the class get a button to change it.
 */
export function ClassBanner({
  cls,
  title,
  subtitle,
  editable,
  theme: override,
  cover: coverOverride,
  compact,
  children,
}: {
  cls: ClassGroup;
  title: string;
  subtitle?: string;
  editable?: boolean;
  /** Preview values (the editor). */
  theme?: ClassTheme;
  cover?: string | null;
  /** Smaller, for the editor's preview. */
  compact?: boolean;
  children?: ReactNode;
}) {
  const saved = useClassCover(cls);
  const theme = override ?? themeOf(cls);
  const cover = coverOverride === undefined ? saved : (coverOverride ?? undefined);
  const c = THEME_COLORS[theme.color];
  const [editing, setEditing] = useState(false);
  return (
    <View className={cn('overflow-hidden rounded-[28px]', compact ? 'p-3.5' : 'p-5')} style={{ backgroundColor: c.bg }}>
      {cover ? <Image source={{ uri: cover }} style={{ position: 'absolute', inset: 0, opacity: 0.3 }} contentFit="cover" /> : null}
      <ThemePatternLayer pattern={theme.pattern} dark={c.dark} />
      <View className="flex-row items-start gap-3">
        <View className={cn('items-center justify-center rounded-2xl', compact ? 'size-11' : 'size-14')} style={{ backgroundColor: c.dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)' }}>
          <Icon as={THEME_GLYPHS[theme.icon]} className={cn(compact ? 'size-6' : 'size-7', c.fgClass)} strokeWidth={2.2} />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text className={cn('font-display font-extrabold uppercase', compact ? 'text-lg leading-5' : 'text-[22px] leading-[24px]', c.fgClass)} numberOfLines={compact ? 2 : 3}>
            {title}
          </Text>
          {!!subtitle && (
            <Text className={cn('text-sm font-semibold opacity-80', c.fgClass)} numberOfLines={compact ? 1 : 2}>
              {subtitle}
            </Text>
          )}
        </View>
        {editable && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ubah tema kelas"
            onPress={() => setEditing(true)}
            className="flex-row items-center gap-1.5 rounded-full px-3 py-2 active:opacity-80"
            style={{ backgroundColor: c.dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.1)' }}
          >
            <Icon as={Paintbrush} className={cn('size-4', c.fgClass)} strokeWidth={2.4} />
            <Text className={cn('text-xs font-bold', c.fgClass)}>Tema</Text>
          </Pressable>
        )}
      </View>
      {children}
      {editable && <ThemeEditor cls={cls} title={title} subtitle={subtitle} open={editing} onOpenChange={setEditing} />}
    </View>
  );
}

/* ------------------------------------------------------------- editor */

/** Asprak: pick the class's colour, icon, pattern and an optional cover photo, with a live preview. */
export function ThemeEditor({ cls, title, subtitle, open, onOpenChange }: { cls: ClassGroup; title: string; subtitle?: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { setClassTheme, toast } = useStore();
  const savedCover = useClassCover(cls);
  const [draft, setDraft] = useState<ClassTheme>(themeOf(cls));
  /** undefined = unchanged, null = remove, string = new photo. */
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const shownCover = cover === undefined ? (savedCover ?? null) : cover;

  const reset = () => {
    setDraft(themeOf(cls));
    setCover(undefined);
  };
  const pick = async (source: 'library' | 'camera') => {
    try {
      const uri = await pickCoverPhoto(source);
      if (uri) setCover(uri);
    } catch (e) {
      toast({ title: (e as Error).message === 'CAMERA_DENIED' ? 'Izin kamera ditolak' : 'Foto tidak bisa dipakai', tone: 'danger' });
    }
  };
  const save = async () => {
    setBusy(true);
    try {
      const isDefault = draft.color === DEFAULT_THEME.color && draft.icon === DEFAULT_THEME.icon && draft.pattern === DEFAULT_THEME.pattern;
      const keepsCover = cover === undefined ? !!cls.theme?.coverAt : !!cover;
      await setClassTheme(cls.id, isDefault && !keepsCover ? null : { color: draft.color, icon: draft.icon, pattern: draft.pattern }, cover);
      toast({ title: 'Tema kelas disimpan', body: 'Praktikan melihatnya di kartu kelas dan jadwal.', tone: 'success' });
      onOpenChange(false);
    } catch {
      // The store already showed the error.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[92vh] w-[94vw] max-w-lg gap-3 rounded-3xl">
        <DialogHeader>
          <DialogTitle>Tema kelas</DialogTitle>
          <DialogDescription>Terlihat oleh semua anggota kelas.</DialogDescription>
        </DialogHeader>

        <ClassBanner cls={cls} title={title} subtitle={subtitle} theme={draft} cover={shownCover} compact />

        <ScrollView className="max-h-[48vh] grow-0" contentContainerClassName="gap-3" showsVerticalScrollIndicator={false}>
          <View className="gap-1.5">
            <Text className="text-sm font-semibold">
              Warna <Text className="text-muted-foreground text-sm font-normal">· {THEME_COLORS[draft.color].label}</Text>
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
              {(Object.keys(THEME_COLORS) as ThemeColor[]).map((k) => {
                const c = THEME_COLORS[k];
                const on = draft.color === k;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={c.label}
                    onPress={() => setDraft((d) => ({ ...d, color: k }))}
                    className={cn('size-10 items-center justify-center rounded-full border-2', on ? 'border-foreground' : 'border-transparent')}
                  >
                    <View className="size-8 items-center justify-center rounded-full" style={{ backgroundColor: c.bg }}>
                      {on && <Icon as={Check} className={cn('size-4', c.fgClass)} strokeWidth={3} />}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-semibold">
              Ikon <Text className="text-muted-foreground text-sm font-normal">· {THEME_ICONS[draft.icon].label}</Text>
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
              {(Object.keys(THEME_ICONS) as ThemeIcon[]).map((k) => {
                const on = draft.icon === k;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={THEME_ICONS[k].label}
                    onPress={() => setDraft((d) => ({ ...d, icon: k }))}
                    className={cn('size-11 items-center justify-center rounded-2xl border', on ? 'border-primary bg-brand-soft' : 'border-border active:bg-accent')}
                  >
                    <Icon as={THEME_GLYPHS[k]} className={cn('size-5', on && 'text-brand-ink')} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-semibold">Pola</Text>
            <Segmented<ThemePattern> value={draft.pattern} onChange={(p) => setDraft((d) => ({ ...d, pattern: p }))} options={THEME_PATTERNS} />
          </View>

          <View className="gap-1.5">
            <Text className="text-sm font-semibold">
              Foto sampul <Text className="text-muted-foreground text-sm font-normal">· opsional, tampil samar 30%</Text>
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <Button variant="outline" size="sm" className="rounded-xl" onPress={() => void pick('library')}>
                <Icon as={ImagePlus} className="size-4" />
                <Text>{shownCover ? 'Ganti' : 'Pilih foto'}</Text>
              </Button>
              {Platform.OS !== 'web' && (
                <Button variant="outline" size="sm" className="rounded-xl" onPress={() => void pick('camera')}>
                  <Icon as={Camera} className="size-4" />
                  <Text>Kamera</Text>
                </Button>
              )}
              {shownCover && (
                <Button variant="ghost" size="sm" className="rounded-xl" onPress={() => setCover(null)}>
                  <Icon as={Trash} className="text-destructive size-4" />
                  <Text className="text-destructive">Hapus</Text>
                </Button>
              )}
            </View>
          </View>
        </ScrollView>

        <DialogFooter className="flex-row gap-2">
          <Button
            variant="ghost"
            className="rounded-xl"
            onPress={() => {
              setDraft(DEFAULT_THEME);
              setCover(null);
            }}
          >
            <Icon as={RotateCcw} className="size-4" />
            <Text>Bawaan</Text>
          </Button>
          <Button className="flex-1 rounded-xl" disabled={busy} onPress={() => void save()}>
            <Text>{busy ? 'Menyimpan…' : 'Simpan tema'}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
