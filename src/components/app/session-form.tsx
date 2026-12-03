import { Image } from "expo-image";
import { Building2, Check, Image as ImageIcon, MapPin, Minus, Plus, Users } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { LabPhotoStrip } from "@/components/app/lab-photos";
import { MaterialsEditor } from "@/components/app/materials-editor";
import { DateField, TimeField } from "@/components/app/pickers";
import { Chip } from "@/components/app/primitives";
import { RichTextEditor } from "@/components/app/rich-text";
import { Section } from "@/components/app/screen";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Text } from "@/components/ui/text";
import { Textarea } from "@/components/ui/textarea";
import { graceOf } from "@/data/fines";
import { useMe } from "@/data/store";
import type { ClassGroup, Course, Lab, Material } from "@/data/types";
import { useNow } from "@/hooks/use-now";
import {
  DAY,
  formatDate,
  fromDateTimeInput,
  MINUTE,
  startOfDay,
  toDateInput,
  toTimeInput,
  weekdayName,
} from "@/lib/format";
import { cn } from "@/lib/utils";

export interface SessionFormValue {
  classId: string;
  topic: string;
  description: string;
  date: string;
  time: string;
  durationMin: number;
  labId: string;
  lateAfterMin: number;
  repeatWeeks: number;
  changeNote: string;
  materials: Material[];
}

export function sessionFormDefaults(
  cls?: ClassGroup,
  now = Date.now(),
): SessionFormValue {
  let day = startOfDay(now);
  if (cls) {
    while (new Date(day).getDay() !== cls.weekday || day < startOfDay(now))
      day += DAY;
  }
  // Today's slot already started: the next one (meetings can't start in the past).
  if (fromDateTimeInput(toDateInput(day), cls?.startTime ?? "08:00") < now)
    day += cls ? 7 * DAY : DAY;
  return {
    classId: cls?.id ?? "",
    topic: "",
    description: "",
    date: toDateInput(day),
    time: cls?.startTime ?? "08:00",
    durationMin: 120,
    labId: cls?.labId ?? "",
    lateAfterMin: 15,
    repeatWeeks: 1,
    changeNote: "",
    materials: [],
  };
}

export function SessionForm({
  value,
  onChange,
  classes,
  courses,
  labs,
  mode,
  onSubmit,
  submitLabel,
  scheduleChanged,
  contentOnly,
  initialStartsAt,
}: {
  value: SessionFormValue;
  onChange: (v: SessionFormValue) => void;
  classes: ClassGroup[];
  courses: Course[];
  labs: Lab[];
  mode: "create" | "edit";
  onSubmit: () => void;
  submitLabel: string;
  /** Edit mode: time or lab changed, so students get notified and a reason is required. */
  scheduleChanged?: boolean;
  /** Open or finished meetings: only topic, keterangan and materi can change. */
  contentOnly?: boolean;
  /** Edit mode: the meeting's current start. Keeping it is fine even once it has passed. */
  initialStartsAt?: number;
}) {
  const [error, setError] = useState("");
  const me = useMe();
  // The grace period is practicum policy: the aslab sets it (per course); asprak only see it.
  const cls = classes.find((k) => k.id === value.classId);
  const policyCourse = courses.find((c) => c.id === cls?.courseId);
  const canSetGrace = me.role === "SUPERADMIN" && policyCourse?.lateAfterMin === undefined;
  const set = <K extends keyof SessionFormValue>(
    k: K,
    v: SessionFormValue[K],
  ) => onChange({ ...value, [k]: v });
  const now = useNow(30_000);
  const today = startOfDay(now);
  const startsAt = fromDateTimeInput(value.date, value.time);
  const endsAt = startsAt + value.durationMin * MINUTE;
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time);
  // New meetings, and moved ones, can't start in the past.
  const inPast =
    valid && !contentOnly && startsAt !== initialStartsAt && startsAt < now;

  const submit = () => {
    if (!value.classId) return setError("Pilih kelas.");
    if (value.topic.trim().length < 3) return setError("Isi topik pertemuan.");
    if (!valid) return setError("Pilih tanggal dan jam.");
    if (inPast)
      return setError("Waktu mulainya sudah lewat. Pilih tanggal dan jam yang belum lewat.");
    if (!value.labId) return setError("Pilih lab.");
    if (
      mode === "edit" &&
      scheduleChanged &&
      value.changeNote.trim().length < 5
    )
      return setError("Tulis alasan perubahan jadwal untuk praktikan.");
    setError("");
    onSubmit();
  };

  return (
    <View className="gap-6">
      {mode === "create" && (
        <Section title="Kelas">
          <ClassPicker
            classes={classes}
            courses={courses}
            value={value.classId}
            onPick={(c) =>
              onChange({
                ...value,
                classId: c.id,
                labId: c.labId,
                time: c.startTime,
              })
            }
          />
        </Section>
      )}

      <Section title="Isi pertemuan">
        <View className="gap-2">
          <Label nativeID="topic">Topik</Label>
          <Input
            aria-labelledby="topic"
            placeholder="Contoh: Lokasi, Geofence & Maps"
            value={value.topic}
            onChangeText={(v) => set("topic", v)}
          />
        </View>
        <View className="gap-2">
          <Label nativeID="desc">Keterangan untuk praktikan</Label>
          <RichTextEditor
            value={value.description}
            onChange={(v) => set("description", v)}
            placeholder="Persiapan, alat yang dibawa, tugas pendahuluan… Pakai tombol di atas untuk judul, daftar, atau catatan kecil."
          />
        </View>
      </Section>

      <Section title="Materi">
        <MaterialsEditor
          value={value.materials}
          onChange={(m) => set("materials", m)}
        />
      </Section>

      {!contentOnly && (
        <>
          <Section title="Waktu">
            <View className="flex-row flex-wrap gap-2">
              {[0, 1, 2, 7].map((d) => (
                <Chip
                  key={d}
                  label={
                    d === 0
                      ? "Hari ini"
                      : d === 1
                        ? "Besok"
                        : d === 7
                          ? "+1 minggu"
                          : formatDate(today + d * DAY, {
                              weekday: true,
                              short: true,
                            })
                  }
                  active={value.date === toDateInput(today + d * DAY)}
                  onPress={() => set("date", toDateInput(today + d * DAY))}
                />
              ))}
            </View>
            <View className="flex-row gap-3">
              <DateField
                label="Tanggal"
                value={value.date}
                onChange={(v) => set("date", v)}
              />
              <View className="w-36">
                <TimeField
                  label="Mulai"
                  value={value.time}
                  onChange={(v) => set("time", v)}                />
              </View>
            </View>
            <View className="gap-2">
              <Text className="text-sm font-medium">Durasi</Text>
              <View className="flex-row flex-wrap items-center gap-2">
                {[100, 120, 150, 170].map((m) => (
                  <Chip
                    key={m}
                    label={`${m} mnt`}
                    active={value.durationMin === m}
                    onPress={() => set("durationMin", m)}
                  />
                ))}
              </View>
              <View className="bg-card border-border flex-row items-center gap-3 rounded-2xl border p-3">
                <View className="min-w-0 flex-1">
                  <Text className="text-[15px] font-medium">
                    {value.durationMin} menit
                  </Text>
                  <Text className="text-muted-foreground text-xs">
                    Atur bebas, per 5 menit
                  </Text>
                </View>
                <Stepper
                  value={value.durationMin}
                  onChange={(v) => set("durationMin", v)}
                  min={15}
                  max={480}
                  step={5}
                />
              </View>
            </View>
            {valid && (
              <Text className="text-muted-foreground text-[13px]">
                {weekdayName(new Date(startsAt).getDay())},{" "}
                {formatDate(startsAt, { year: true })} · {toTimeInput(startsAt)}
                –{toTimeInput(endsAt)}
              </Text>
            )}
            {inPast && (
              <Text className="text-destructive text-[13px] font-semibold">
                Jam ini sudah lewat. Pertemuan hanya bisa dijadwalkan ke waktu yang belum lewat.
              </Text>
            )}
          </Section>

          <Section title="Lab">
            <LabPicker labs={labs} value={value.labId} usual={cls?.labId} onPick={(id) => set("labId", id)} />
          </Section>

          <Section title="Aturan presensi">
            {canSetGrace ? (
              <>
                <Text className="text-sm font-medium">
                  Dianggap terlambat setelah
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {[10, 15, 20, 30].map((m) => (
                    <Chip
                      key={m}
                      label={`${m} mnt`}
                      active={value.lateAfterMin === m}
                      onPress={() => set("lateAfterMin", m)}
                    />
                  ))}
                </View>
              </>
            ) : (
              <Text className="text-muted-foreground text-[13px] leading-5">
                Toleransi terlambat{" "}
                {graceOf({ lateAfterMin: value.lateAfterMin }, policyCourse)}{" "}
                menit setelah mulai. Diatur aslab di kebijakan mata kuliah,
                bersama nominal denda keterlambatan.
              </Text>
            )}
          </Section>
        </>
      )}

      {mode === "create" && (
        <Section title="Ulangi">
          <View className="bg-card border-border flex-row items-center gap-3 rounded-2xl border p-3">
            <View className="min-w-0 flex-1">
              <Text className="text-[15px] font-medium">
                Buat untuk {value.repeatWeeks} minggu
              </Text>
              <Text className="text-muted-foreground text-xs">
                Satu pertemuan per minggu, hari dan jam yang sama
              </Text>
            </View>
            <Stepper
              value={value.repeatWeeks}
              onChange={(v) => set("repeatWeeks", v)}
              min={1}
              max={14}
            />
          </View>
        </Section>
      )}

      {mode === "edit" && scheduleChanged && (
        <Section title="Alasan perubahan jadwal">
          <Textarea
            placeholder="Contoh: lab dipakai ujian, sesi mundur 1 jam."
            value={value.changeNote}
            onChangeText={(v) => set("changeNote", v)}
            className="min-h-20"
          />
          <Text className="text-muted-foreground text-xs">
            Dikirim sebagai push notification ke semua praktikan kelas ini.
          </Text>
        </Section>
      )}

      {!!error && <Text className="text-destructive text-sm">{error}</Text>}
      <Button size="lg" className="h-14 rounded-2xl" onPress={submit}>
        <Text className="text-base font-bold">{submitLabel}</Text>
      </Button>
    </View>
  );
}

export function Stepper({
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <View className="bg-muted flex-row items-center rounded-full p-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Kurangi"
        disabled={value <= min}
        onPress={() => onChange(Math.max(min, value - step))}
        className="bg-card size-8 items-center justify-center rounded-full disabled:opacity-40"
      >
        <Icon as={Minus} className="size-4" />
      </Pressable>
      <Text
        className="min-w-9 px-1 text-center font-bold"
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Tambah"
        disabled={value >= max}
        onPress={() => onChange(Math.min(max, value + step))}
        className="bg-card size-8 items-center justify-center rounded-full disabled:opacity-40"
      >
        <Icon as={Plus} className="size-4" />
      </Pressable>
    </View>
  );
}

/** Classes shown before the "+N lagi" chip. */
const VISIBLE = 8;

/**
 * Picks the meeting's class. A koordinator sees every class in the lab (70+), so the list is narrowed
 * by course first and long courses show a few classes plus a "+N lagi" chip.
 */
function ClassPicker({
  classes,
  courses,
  value,
  onPick,
}: {
  classes: ClassGroup[];
  courses: Course[];
  value: string;
  onPick: (c: ClassGroup) => void;
}) {
  const used = courses.filter((c) => classes.some((k) => k.courseId === c.id));
  const grouped = used.length > 1 && classes.length > VISIBLE;
  const [course, setCourse] = useState(
    () => classes.find((c) => c.id === value)?.courseId ?? used[0]?.id,
  );
  const [expanded, setExpanded] = useState(false);
  const list = grouped ? classes.filter((c) => c.courseId === course) : classes;
  const shown =
    expanded || list.length <= VISIBLE
      ? list
      : list.filter((c, i) => i < VISIBLE - 1 || c.id === value);
  const hidden = list.length - shown.length;
  const short = (c: ClassGroup) =>
    courses
      .find((x) => x.id === c.courseId)
      ?.name.split(" ")
      .map((w) => w[0])
      .join("");

  return (
    <View className="gap-3">
      {grouped && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="-mx-4 grow-0"
          contentContainerClassName="gap-2 px-4"
        >
          {used.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              active={course === c.id}
              onPress={() => {
                setCourse(c.id);
                setExpanded(false);
              }}
            />
          ))}
        </ScrollView>
      )}
      <View className="flex-row flex-wrap gap-2">
        {shown.map((c) => (
          <Chip
            key={c.id}
            label={grouped ? c.label : `${short(c)} · ${c.label}`}
            active={value === c.id}
            onPress={() => onPick(c)}
          />
        ))}
        {hidden > 0 && (
          <Chip label={`… +${hidden} lagi`} onPress={() => setExpanded(true)} />
        )}
      </View>
    </View>
  );
}

const TINTS = ["bg-violet", "bg-coral", "bg-mustard", "bg-aqua"];

/**
 * Lab rooms as photo cards, so the asprak can recognise the room. The class's usual room comes first
 * and is marked; the picked room shows all its photos and directions underneath.
 */
function LabPicker({
  labs,
  value,
  usual,
  onPick,
}: {
  labs: Lab[];
  value: string;
  usual?: string;
  onPick: (id: string) => void;
}) {
  const picked = labs.find((l) => l.id === value);
  const ordered = [...labs].sort(
    (a, b) => Number(b.id === usual) - Number(a.id === usual),
  );
  return (
    <View className="gap-3">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-4 grow-0"
        contentContainerClassName="gap-3 px-4 py-1"
      >
        {ordered.map((l) => {
          const active = l.id === value;
          const tint = TINTS[labs.indexOf(l) % TINTS.length];
          return (
            <Pressable
              key={l.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${l.name}, ${l.building} ${l.floor}`}
              onPress={() => onPick(l.id)}
              className={cn(
                "bg-card w-44 overflow-hidden rounded-3xl border-2 active:opacity-90",
                active ? "border-foreground" : "border-transparent",
              )}
            >
              {l.photos[0] ? (
                <Image
                  source={{ uri: l.photos[0] }}
                  style={{ width: "100%", height: 104 }}
                  contentFit="cover"
                  transition={150}
                />
              ) : (
                <View
                  className={cn("h-[104px] items-center justify-center gap-1", tint)}
                >
                  <Icon as={Building2} className="text-on-bright size-6" />
                  <Text className="font-display text-on-bright text-2xl font-extrabold uppercase">
                    {l.code}
                  </Text>
                </View>
              )}
              {active && (
                <View className="bg-foreground absolute right-2 top-2 size-7 items-center justify-center rounded-full">
                  <Icon as={Check} className="text-background size-4" strokeWidth={3} />
                </View>
              )}
              {l.id === usual && (
                <View className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5">
                  <Text className="text-[10px] font-bold uppercase text-white">Lab kelas</Text>
                </View>
              )}
              {l.photos.length > 1 && (
                <View className="absolute right-2 top-[76px] flex-row items-center gap-1 rounded-full bg-black/60 px-2 py-0.5">
                  <Icon as={ImageIcon} className="size-3 text-white" />
                  <Text className="text-[10px] font-bold text-white">{l.photos.length}</Text>
                </View>
              )}
              <View className="gap-0.5 p-3">
                <Text className="text-[14px] font-bold" numberOfLines={1}>
                  {l.name}
                </Text>
                <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                  {l.building}, {l.floor}
                </Text>
                <View className="mt-1 flex-row items-center gap-1">
                  <Icon as={Users} className="text-muted-foreground size-3" />
                  <Text className="text-muted-foreground text-xs">{l.capacity} kursi</Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      {picked && (
        <View className="bg-card gap-3 rounded-3xl p-3">
          {picked.photos.length > 0 ? (
            <LabPhotoStrip photos={picked.photos} />
          ) : (
            <Text className="text-muted-foreground text-[13px]">
              Belum ada foto {picked.name}. Aslab bisa menambahkannya di halaman lab.
            </Text>
          )}
          <View className="flex-row items-start gap-2">
            <Icon as={MapPin} className="text-muted-foreground mt-0.5 size-4" />
            <Text className="min-w-0 flex-1 text-[13px] leading-5">
              <Text className="text-[13px] font-bold">{picked.name}</Text> · {picked.building}, {picked.floor}
              {picked.directions ? ` · ${picked.directions}` : ""} · radius presensi {picked.radiusM} m
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
