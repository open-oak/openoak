import { createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import { prisma } from "./prisma";
import { invalidateTodoReminderCache } from "./todo-reminder-cache";
import type { TodoArchive } from "./todo-archive";
import { lockTodoImport, TASK_BATCH_SIZE, type ImportSummary } from "./todo-import-server";

function restoreId(userId: string, type: "list" | "task" | "step", sourceId: string) {
  // IDs survive retries and remain distinct when two accounts restore the same file.
  return `restore_${createHash("sha256").update(JSON.stringify([userId, type, sourceId])).digest("hex")}`;
}

export function previewTodoRestore(userId: string, archive: TodoArchive) {
  return prisma.$transaction((tx) => restore(tx, userId, archive, false), {
    isolationLevel: "RepeatableRead",
    timeout: 60_000,
  });
}

export async function applyTodoRestore(userId: string, archive: TodoArchive) {
  const summary = await prisma.$transaction(async (tx) => {
    await lockTodoImport(tx, userId);
    return restore(tx, userId, archive, true);
  }, { timeout: 60_000 });
  if (summary.tasksImported && archive.lists.some(({ tasks }) => tasks.some((task) => task.reminder && !task.isCompleted))) {
    invalidateTodoReminderCache();
  }
  return summary;
}

async function restore(tx: Prisma.TransactionClient, userId: string, archive: TodoArchive, write: boolean) {
  const summary: ImportSummary = {
    nativeRestore: true,
    listsCreated: 0,
    listsUpdated: 0,
    tasksImported: 0,
    tasksSkipped: 0,
    stepsImported: 0,
    flaggedEmailListsSkipped: 0,
    attachmentsSkipped: 0,
    lists: [],
  };
  const defaultList = await tx.list.findFirst({
    where: { ownerId: userId, kind: "DEFAULT" },
    select: { id: true, _count: { select: { tasks: true } } },
  });

  for (const { id, tasks, ...fields } of archive.lists) {
    const isDefault = fields.kind === "DEFAULT";
    const stableId = restoreId(userId, "list", id);
    const existing = isDefault ? defaultList : await tx.list.findFirst({
      where: { id: { in: [id, stableId] }, ownerId: userId, kind: "CUSTOM" },
      select: { id: true },
    });
    const targetId = existing?.id ?? stableId;
    if (!existing && !isDefault) summary.listsCreated++;
    if (write && !existing) {
      await tx.list.create({ data: { id: targetId, ownerId: userId, ...fields } });
    }
    const counts = {
      name: fields.name, isDefault, tasks: 0, steps: 0, completed: 0, withDueDate: 0,
      repeatsMapped: 0, repeatsKeptAsNote: 0, remindersKeptAsNote: 0, duplicatesSkipped: 0,
      attachmentsSkipped: 0, flaggedEmailTasksSkipped: 0,
    };

    for (let start = 0; start < tasks.length; start += TASK_BATCH_SIZE) {
      const rows = tasks.slice(start, start + TASK_BATCH_SIZE).map((task) => ({
        task,
        id: restoreId(userId, "task", task.id),
      }));
      const ids = rows.flatMap(({ id, task }) => [id, task.id]);
      const present = await tx.task.findMany({
        where: { id: { in: ids }, OR: [{ createdById: userId }, { list: { ownerId: userId } }] },
        select: { id: true },
      });
      const trashed = await tx.taskTrash.findMany({
        where: { taskId: { in: ids }, OR: [{ createdById: userId }, { list: { ownerId: userId } }] },
        select: { taskId: true },
      });
      const seen = new Set([...present.map(({ id }) => id), ...trashed.map(({ taskId }) => taskId)]);
      const fresh = rows.filter(({ id, task }) => !seen.has(id) && !seen.has(task.id));
      for (const { task } of fresh) {
        counts.tasks++;
        counts.steps += task.subtasks.length;
        if (task.isCompleted) counts.completed++;
        if (task.dueDate) counts.withDueDate++;
        if (task.recurrence) counts.repeatsMapped++;
      }
      counts.duplicatesSkipped += rows.length - fresh.length;

      if (write && fresh.length) {
        await tx.task.createMany({
          data: fresh.map(({ id, task: { id: sourceId, subtasks, recurrence, reminder, ...task } }) => {
            void sourceId;
            void subtasks;
            return {
              ...task, id, listId: targetId, createdById: userId,
              isMyDay: Boolean(task.myDayDate),
              recurrence: recurrence ?? undefined,
              ...(reminder && { ...reminder, reminderUserId: userId }),
            };
          }),
        });
        const steps = fresh.flatMap(({ id, task }) => task.subtasks.map((step) => ({
          ...step, id: restoreId(userId, "step", step.id), taskId: id,
        })));
        // A task batch can contain more steps than one insert can bind.
        for (let offset = 0; offset < steps.length; offset += TASK_BATCH_SIZE) {
          await tx.subtask.createMany({ data: steps.slice(offset, offset + TASK_BATCH_SIZE) });
        }
      }
    }

    if (write && isDefault && !defaultList?._count.tasks) {
      // The built-in Tasks view stores its appearance on the profile. Preserve
      // any appearance the recipient has already set.
      if (fields.themeColor !== null) {
        await tx.todoProfile.updateMany({ where: { id: userId, tasksTheme: null }, data: { tasksTheme: fields.themeColor } });
      }
      if (fields.backgroundImage !== null) {
        await tx.todoProfile.updateMany({ where: { id: userId, tasksBg: null }, data: { tasksBg: fields.backgroundImage } });
      }
    }
    if (counts.tasks && (existing || isDefault)) summary.listsUpdated++;
    summary.tasksImported += counts.tasks;
    summary.tasksSkipped += counts.duplicatesSkipped;
    summary.stepsImported += counts.steps;
    summary.lists.push(counts);
  }
  return summary;
}
