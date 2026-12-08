import type { Prisma } from "../generated/prisma/client";

export type TodoAccessLevel = "owner" | "editor";

export interface ListAccessSubject {
  ownerId: string;
  kind: "DEFAULT" | "CUSTOM";
  memberIds: readonly string[];
}

export function resolveListAccess(subject: ListAccessSubject, userId: string): TodoAccessLevel | null {
  if (subject.ownerId === userId) return "owner";
  if (subject.kind === "CUSTOM" && subject.memberIds.includes(userId)) return "editor";
  return null;
}

export function readableListWhere(userId: string): Prisma.ListWhereInput {
  return {
    OR: [
      { ownerId: userId },
      { kind: "CUSTOM", members: { some: { userId } } },
    ],
  };
}

// Collaboration v1 has one non-owner role: editors can change list content
// and presentation. Invite management and final list deletion remain owner-only.
export function editableListWhere(userId: string): Prisma.ListWhereInput {
  return readableListWhere(userId);
}

export function ownerListWhere(userId: string): Prisma.ListWhereInput {
  return { ownerId: userId };
}

export function readableTaskWhere(userId: string): Prisma.TaskWhereInput {
  return { list: readableListWhere(userId) };
}

export function editableTaskWhere(userId: string): Prisma.TaskWhereInput {
  return { list: editableListWhere(userId) };
}

export function readableSubtaskWhere(userId: string): Prisma.SubtaskWhereInput {
  return { task: readableTaskWhere(userId) };
}

export function editableSubtaskWhere(userId: string): Prisma.SubtaskWhereInput {
  return { task: editableTaskWhere(userId) };
}

export function personalFlagWhere(
  userId: string,
  flag: "isImportant",
  value = true,
): Prisma.TaskWhereInput {
  return {
    OR: [
      { personalStates: { some: { userId, [flag]: value } } },
      {
        createdById: userId,
        [flag]: value,
        personalStates: { none: { userId } },
      },
    ],
  };
}

export function personalMyDayWhere(userId: string, date: Date | Prisma.DateTimeNullableFilter): Prisma.TaskWhereInput {
  return {
    OR: [
      { personalStates: { some: { userId, myDayDate: date } } },
      { createdById: userId, myDayDate: date, personalStates: { none: { userId } } },
    ],
  };
}

export type PersonalizableTask = {
  createdById: string;
  isImportant: boolean;
  isMyDay?: boolean;
  myDayDate: Date | null;
  personalStates?: Array<{ isImportant: boolean; myDayDate: Date | null }>;
};

/** Creator columns provide a fallback for tasks without a personal-state row. */
export function projectPersonalTaskFlags<T extends PersonalizableTask>(
  task: T,
  userId: string,
  today: Date,
): Omit<T, "personalStates" | "isImportant" | "myDayDate" | "isMyDay"> & {
  isImportant: boolean;
  myDayDate: string | null;
  isMyDay: boolean;
} {
  const { personalStates, isImportant, myDayDate: storedDate, isMyDay: _legacyIsMyDay, ...rest } = task;
  void _legacyIsMyDay;
  const state = personalStates?.[0];
  const creator = task.createdById === userId;
  const myDayDate = state ? state.myDayDate : creator ? storedDate : null;
  return {
    ...rest,
    isImportant: state?.isImportant ?? (creator && isImportant),
    myDayDate: myDayDate?.toISOString().slice(0, 10) ?? null,
    isMyDay: myDayDate?.getTime() === today.getTime(),
  };
}

export const genericUnavailableMessage = "This list or task is unavailable.";
