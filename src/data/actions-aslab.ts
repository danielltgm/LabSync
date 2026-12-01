import { appendLog } from './audit';
import type { DemoState } from './demo-seed';
import type { Lab, User } from './types';

export interface TransferStudentInput {
  fromClassId: string;
  toClassId: string;
  nims: string[];
}

export interface BulkLabsInput {
  courseId: string;
  labs: Lab[];
}

export interface BulkStudentsInput {
  classId: string;
  students: Pick<User, 'nim' | 'name' | 'email' | 'angkatan'>[];
}

export interface BulkAssistantsInput {
  classId: string;
  assistants: Pick<User, 'nim' | 'name' | 'email' | 'phone'>[];
}

const DEFAULT_LATE_AFTER_MIN = 15;
const DEFAULT_FINE_AMOUNT = 10_000;

function resolveAslabActor(draft: DemoState) {
  const aslab = draft.users.find((u) => u.role === 'ASLAB');
  return { actor: aslab?.nim ?? 'aslab', actorRole: 'ASLAB' as const };
}

function userName(draft: DemoState, nim: string) {
  return draft.users.find((u) => u.nim === nim)?.name ?? nim;
}

function classTargetLabel(draft: DemoState, courseId: string, classLabel: string) {
  const courseName = draft.courses.find((c) => c.id === courseId)?.name ?? courseId;
  return `${courseName} · ${classLabel}`;
}

/** Moves one or more students atomically from source class/lab to target class/lab without removing attendance history. */
export function transferStudent(draft: DemoState, input: TransferStudentInput): number {
  const fromId = input.fromClassId.trim();
  const toId = input.toClassId.trim();
  if (!fromId || !toId || fromId === toId || !input.nims.length) return 0;

  const fromClass = draft.classes.find((c) => c.id === fromId);
  const toClass = draft.classes.find((c) => c.id === toId);
  if (!fromClass || !toClass) return 0;

  const uniqueNims = Array.from(new Set(input.nims.map((n) => n.trim()).filter(Boolean)));
  const moving = uniqueNims.filter((n) => fromClass.studentNims.includes(n));
  if (!moving.length) return 0;

  const movingSet = new Set(moving);
  fromClass.studentNims = fromClass.studentNims.filter((n) => !movingSet.has(n));

  const targetSet = new Set(toClass.studentNims);
  for (const nim of moving) {
    if (!targetSet.has(nim)) {
      toClass.studentNims.push(nim);
      targetSet.add(nim);
    }
  }

  const fromLab = draft.labs.find((l) => l.id === fromClass.labId);
  const toLab = draft.labs.find((l) => l.id === toClass.labId);
  const fromLabel = `${classTargetLabel(draft, fromClass.courseId, fromClass.label)}${fromLab ? ` (${fromLab.code})` : ''}`;
  const toLabel = `${classTargetLabel(draft, toClass.courseId, toClass.label)}${toLab ? ` (${toLab.code})` : ''}`;
  const { actor, actorRole } = resolveAslabActor(draft);

  draft.log = appendLog(draft.log, {
    actor,
    actorRole,
    kind: 'ANGGOTA',
    classId: toClass.id,
    target: `${fromLabel} → ${toLabel}`,
    summary: `Memindahkan ${moving.length} praktikan antar lab/kelas`,
    changes: moving.slice(0, 12).map((n) => ({
      label: `${userName(draft, n)} (${n})`,
      from: fromLabel,
      to: toLabel,
    })),
  });

  return moving.length;
}

/** Inserts one or more labs linked to a single target course, skipping duplicate room codes/IDs. */
export function bulkInsertLabs(draft: DemoState, input: BulkLabsInput): number {
  const courseId = input.courseId.trim();
  if (!courseId || !input.labs.length) return 0;

  const existingIds = new Set(draft.labs.map((l) => l.id));
  const existingCodes = new Set(draft.labs.map((l) => l.code.trim().toUpperCase()));
  const added: Lab[] = [];
  const now = Date.now();
  const { actor, actorRole } = resolveAslabActor(draft);

  for (let i = 0; i < input.labs.length; i++) {
    const raw = input.labs[i];
    const code = raw.code.trim().toUpperCase();
    const name = raw.name.trim();
    if (!code || !name) continue;
    if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) continue;

    const candidateId = raw.id?.trim() || `lab-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${now.toString(36)}-${i}`;
    if (existingIds.has(candidateId) || existingCodes.has(code)) continue;

    const next: Lab = {
      id: candidateId,
      code,
      name,
      building: raw.building.trim() || 'Gedung E FSM UNDIP',
      floor: raw.floor.trim() || 'Lantai 2',
      lat: raw.lat,
      lng: raw.lng,
      radiusM: Math.max(10, Math.round(raw.radiusM || 45)),
      maxAccuracyM: Math.max(10, Math.round(raw.maxAccuracyM || 40)),
      capacity: Math.max(1, Math.round(raw.capacity || 40)),
      defaultLateAfterMin: Math.max(0, Math.round(raw.defaultLateAfterMin ?? DEFAULT_LATE_AFTER_MIN)),
      defaultFineAmount: Math.max(0, Math.round(raw.defaultFineAmount ?? DEFAULT_FINE_AMOUNT)),
      courseId,
      facilities: raw.facilities ?? [],
      photos: raw.photos ?? [],
      directions: raw.directions?.trim() || undefined,
      updatedBy: actor,
      updatedAt: now,
    };

    existingIds.add(next.id);
    existingCodes.add(code);
    draft.labs.push(next);
    added.push(next);
  }

  if (added.length) {
    const courseName = draft.courses.find((c) => c.id === courseId)?.name ?? courseId;
    draft.log = appendLog(draft.log, {
      actor,
      actorRole,
      kind: 'LAB',
      target: courseName,
      summary: `Menambah ${added.length} lab (${added.length === 1 ? 'satuan' : 'bulk'})`,
      changes: added.slice(0, 12).map((l) => ({ label: l.code, to: l.name })),
    });
  }

  return added.length;
}

/** Inserts or enrolls one or more students into a target class without duplicating membership. */
export function bulkInsertStudents(draft: DemoState, input: BulkStudentsInput): number {
  const cls = draft.classes.find((c) => c.id === input.classId);
  if (!cls || !input.students.length) return 0;

  const enrolled: string[] = [];
  for (const raw of input.students) {
    const nim = raw.nim.trim();
    if (!nim) continue;
    const name = raw.name.trim();
    const email = raw.email.trim().toLowerCase();
    const existing = draft.users.find((u) => u.nim === nim);

    if (!existing) {
      draft.users.push({
        nim,
        name: name || `Mahasiswa ${nim.slice(-4)}`,
        email: email || `${nim}@students.labsync.id`,
        role: 'PRAKTIKAN',
        ...(raw.angkatan ? { angkatan: raw.angkatan } : {}),
      });
    } else if (existing.angkatan === undefined && raw.angkatan) {
      existing.angkatan = raw.angkatan;
    }

    if (!cls.studentNims.includes(nim)) {
      cls.studentNims.push(nim);
      enrolled.push(nim);
    }
  }

  if (enrolled.length) {
    const { actor, actorRole } = resolveAslabActor(draft);
    draft.log = appendLog(draft.log, {
      actor,
      actorRole,
      kind: 'ANGGOTA',
      classId: cls.id,
      target: classTargetLabel(draft, cls.courseId, cls.label),
      summary: `Menambah ${enrolled.length} praktikan`,
      changes: enrolled.slice(0, 12).map((n) => ({ label: 'Praktikan', to: `${userName(draft, n)} (${n})` })),
    });
  }

  return enrolled.length;
}

/** Inserts or assigns one or more assistants (ASPRAK) to a target class without duplicating membership. */
export function bulkInsertAssistants(draft: DemoState, input: BulkAssistantsInput): number {
  const cls = draft.classes.find((c) => c.id === input.classId);
  if (!cls || !input.assistants.length) return 0;

  const assigned: string[] = [];
  for (const raw of input.assistants) {
    const nim = raw.nim.trim();
    if (!nim) continue;
    const name = raw.name.trim();
    const email = raw.email.trim().toLowerCase();
    const phone = raw.phone?.trim() || undefined;
    const existing = draft.users.find((u) => u.nim === nim);

    if (!existing) {
      draft.users.push({
        nim,
        name: name || `Asprak ${nim.slice(-4)}`,
        email: email || `${nim}@labsync.id`,
        role: 'ASPRAK',
        ...(phone ? { phone } : {}),
      });
    } else {
      if (existing.role === 'PRAKTIKAN') existing.role = 'ASPRAK';
      if (!existing.phone && phone) existing.phone = phone;
    }

    if (!cls.assistantNims.includes(nim)) {
      cls.assistantNims.push(nim);
      assigned.push(nim);
    }
  }

  if (assigned.length) {
    const { actor, actorRole } = resolveAslabActor(draft);
    draft.log = appendLog(draft.log, {
      actor,
      actorRole,
      kind: 'ANGGOTA',
      classId: cls.id,
      target: classTargetLabel(draft, cls.courseId, cls.label),
      summary: `Menugaskan ${assigned.length} asprak`,
      changes: assigned.slice(0, 12).map((n) => ({ label: 'Asprak', to: `${userName(draft, n)} (${n})` })),
    });
  }

  return assigned.length;
}
