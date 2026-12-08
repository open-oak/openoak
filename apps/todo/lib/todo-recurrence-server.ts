import { createHash } from "node:crypto";
import { Prisma, type Task } from "../generated/prisma/client";
import { qualifiedTableName } from "./postgres-identifiers";
import { todoDatabaseSchema } from "./prisma";
import { anchoredRepeat, nextRepeatDueDate, parseRepeatRule, type RepeatRule } from "./todo-recurrence";
import { carryTaskReminder } from "./todo-reminder-time";

export async function lockTodoTasks(tx: Prisma.TransactionClient, ids: string[]) {
  // Read the schedule under the same row lock as the update. Bulk mutations
  // take locks in ID order so overlapping selections can complete safely.
  const table = Prisma.raw(qualifiedTableName(todoDatabaseSchema, "Task"));
  await tx.$queryRaw`SELECT id FROM ${table} WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
}

export function repeatTaskPatch(
  task: Pick<Task, "dueDate" | "recurrence">,
  input: { dueDate?: Date | null; recurrence?: RepeatRule | null },
) {
  const { dueDate, recurrence } = input;
  if (recurrence) return anchoredRepeat(recurrence, dueDate === undefined ? task.dueDate : dueDate);
  if (recurrence === null || dueDate === null) return { dueDate, recurrence: Prisma.DbNull };
  if (dueDate) {
    const rule = parseRepeatRule(task.recurrence);
    if (rule) return anchoredRepeat({ ...rule, dayOfMonth: undefined }, dueDate);
  }
  return { dueDate };
}

// Call within the transaction that changes isCompleted, with the source
// locked. The source marker survives reopen, deletion of its successor, and
// Trash restoration. The successor key is stable for the source occurrence.
export async function advanceCompletedRepeat(tx: Prisma.TransactionClient, before: Task, after: Task) {
  if (before.isCompleted || !after.isCompleted || after.repeatAdvanced || !after.dueDate) return;
  const recurrence = parseRepeatRule(after.recurrence);
  if (!recurrence) return;

  const source = await tx.task.findUniqueOrThrow({
    where: { id: after.id },
    include: { subtasks: true, personalStates: true, list: { include: { members: true } } },
  });
  const audience = new Set([source.list.ownerId, ...source.list.members.map(({ userId }) => userId)]);
  const stars = source.personalStates
    .filter(({ userId, isImportant }) => isImportant && audience.has(userId))
    .map(({ userId }) => ({ userId, isImportant: true }));
  const creatorImportant = source.personalStates.find(({ userId }) => userId === source.createdById)?.isImportant
    ?? source.isImportant;
  if (creatorImportant && audience.has(source.createdById) && !stars.some(({ userId }) => userId === source.createdById)) {
    stars.push({ userId: source.createdById, isImportant: true });
  }
  const occurrenceId = `repeat_${createHash("sha256").update(source.id).digest("hex")}`;
  const dueDate = nextRepeatDueDate(after.dueDate, recurrence);
  const reminder = source.reminderUserId && audience.has(source.reminderUserId)
    ? carryTaskReminder(source, after.dueDate, dueDate, recurrence.timeZone ?? "UTC")
    : {};
  await tx.task.create({
    data: {
      id: occurrenceId,
      title: source.title,
      notes: source.notes,
      listId: source.listId,
      createdById: source.createdById,
      dueDate,
      ...reminder,
      recurrence,
      sortOrder: source.sortOrder,
      isImportant: creatorImportant && audience.has(source.createdById),
      subtasks: { create: source.subtasks.map(({ title, sortOrder }) => ({ title, sortOrder })) },
      personalStates: { create: stars },
    },
  });
  await tx.task.update({ where: { id: source.id }, data: { repeatAdvanced: true } });
  return true;
}
