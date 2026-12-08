import { randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import { prisma } from "./prisma";
import { anchoredRepeat } from "./todo-recurrence";
import { MAX_TODO_SORT_ORDER } from "./todo-validation";
import type { ImportDocument, ImportedList, ImportedTask } from "./todo-import";

export type ImportListSummary = {
  name: string;
  isDefault: boolean;
  tasks: number;
  steps: number;
  completed: number;
  withDueDate: number;
  repeatsMapped: number;
  repeatsKeptAsNote: number;
  remindersKeptAsNote: number;
  duplicatesSkipped: number;
  attachmentsSkipped: number;
  flaggedEmailTasksSkipped: number;
  flaggedEmail?: true;
};

export type ImportSummary = {
  nativeRestore?: true;
  listsCreated: number;
  listsUpdated: number;
  tasksImported: number;
  tasksSkipped: number;
  stepsImported: number;
  flaggedEmailListsSkipped: number;
  attachmentsSkipped: number;
  lists: ImportListSummary[];
};

export const TASK_BATCH_SIZE = 500;

export async function lockTodoImport(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('openoak:todo:import:' || ${userId}::text, 0))`;
}

/** A task already in the target list with the same title (and, when known, the same creation time) is not imported again. */
export function importTaskKey(title: string, createdAt: Date | null) {
  return createdAt ? `${title}\u0000${createdAt.toISOString()}` : title;
}

export async function previewImport(userId: string, document: ImportDocument) {
  return prisma.$transaction((tx) => processImport(tx, userId, document, false), {
    isolationLevel: "RepeatableRead",
    timeout: 60_000,
  });
}

/** Recheck existing tasks under the import lock before writing the confirmed import. */
export async function applyImport(userId: string, document: ImportDocument) {
  return prisma.$transaction(async (tx) => {
    await lockTodoImport(tx, userId);
    return processImport(tx, userId, document, true);
  }, { isolationLevel: "ReadCommitted", timeout: 60_000 });
}

function summarizeList(source: ImportedList, fresh: ImportedTask[]): ImportListSummary {
  return {
    name: source.name,
    isDefault: source.isDefault,
    tasks: fresh.length,
    steps: fresh.reduce((count, task) => count + task.steps.length, 0),
    completed: fresh.filter((task) => task.isCompleted).length,
    withDueDate: fresh.filter((task) => task.dueDate || task.recurrence).length,
    repeatsMapped: fresh.filter((task) => task.recurrence).length,
    repeatsKeptAsNote: fresh.filter((task) => task.repeatKeptAsNote).length,
    remindersKeptAsNote: fresh.filter((task) => task.reminderKeptAsNote).length,
    duplicatesSkipped: source.tasks.length - fresh.length,
    attachmentsSkipped: source.tasks.filter((task) => task.hasAttachments).length,
    flaggedEmailTasksSkipped: 0,
  };
}

type ImportTarget = { id: string | null; keys?: Set<string> };

async function processImport(
  tx: Prisma.TransactionClient,
  userId: string,
  document: ImportDocument,
  write: boolean,
): Promise<ImportSummary> {
  const summary: ImportSummary = {
    listsCreated: 0,
    listsUpdated: 0,
    tasksImported: 0,
    tasksSkipped: 0,
    stepsImported: 0,
    flaggedEmailListsSkipped: document.skipped.flaggedEmailLists,
    attachmentsSkipped: document.skipped.attachments,
    lists: [],
  };

  const ownedLists = await tx.list.findMany({
    where: { ownerId: userId },
    select: { id: true, name: true, kind: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const defaultId = ownedLists.find((list) => list.kind === "DEFAULT")?.id;
  // First visits can preview before profile setup. Confirming initializes the
  // default list, so model that empty destination without writing a profile.
  const defaultTarget = defaultId || !write ? { id: defaultId ?? null } : null;
  const byName = new Map<string, ImportTarget>();
  for (const list of ownedLists) {
    const key = list.name.toLowerCase();
    if (list.kind === "CUSTOM" && !byName.has(key)) byName.set(key, { id: list.id });
  }
  let nextListSort = ownedLists.reduce((max, list) => Math.max(max, list.sortOrder), -1) + 1;

  for (const source of document.lists) {
    if (!source.tasks.length) {
      summary.lists.push(summarizeList(source, []));
      continue;
    }
    const nameKey = source.name.toLowerCase();
    let target: ImportTarget | undefined = (source.isDefault ? defaultTarget : null) ?? byName.get(nameKey);
    const created = !target;
    if (!target) {
      const list = write ? await tx.list.create({
        data: { name: source.name, ownerId: userId, kind: "CUSTOM", sortOrder: Math.min(nextListSort, MAX_TODO_SORT_ORDER) },
        select: { id: true },
      }) : null;
      nextListSort += 1;
      target = { id: list?.id ?? null, keys: new Set() };
      byName.set(nameKey, target);
      summary.listsCreated += 1;
    }

    const keys = target.keys ??= target.id ? await existingTaskKeys(tx, target.id) : new Set<string>();
    const fresh = source.tasks.filter((task) => {
      const key = importTaskKey(task.title, task.createdAt);
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    });
    // The title-only key applies to subsequent source lists that map here,
    // just as it does to tasks already present in the database.
    for (const task of fresh) keys.add(importTaskKey(task.title, null));

    const counts = summarizeList(source, fresh);
    summary.lists.push(counts);
    summary.tasksImported += counts.tasks;
    summary.tasksSkipped += counts.duplicatesSkipped;
    summary.stepsImported += counts.steps;
    if (!fresh.length) continue;
    if (!created) summary.listsUpdated += 1;
    if (write && target.id) await writeTasks(tx, userId, target.id, fresh);
  }

  for (const list of document.flaggedLists ?? []) {
    summary.lists.push({
      ...summarizeList({ name: list.name, isDefault: false, tasks: [] }, []),
      flaggedEmail: true,
      flaggedEmailTasksSkipped: list.tasks,
    });
  }
  return summary;
}

async function existingTaskKeys(tx: Prisma.TransactionClient, listId: string) {
  const tasks = await tx.task.findMany({
    where: { listId },
    select: { title: true, createdAt: true },
  });
  const keys = new Set<string>();
  for (const task of tasks) {
    keys.add(importTaskKey(task.title, task.createdAt));
    keys.add(importTaskKey(task.title, null));
  }
  return keys;
}

async function writeTasks(tx: Prisma.TransactionClient, userId: string, listId: string, tasks: ImportedTask[]) {
  const maxSort = await tx.task.aggregate({ where: { listId }, _max: { sortOrder: true } });
  let nextSort = (maxSort._max?.sortOrder ?? -1) + 1;

  for (let start = 0; start < tasks.length; start += TASK_BATCH_SIZE) {
    const batch = tasks.slice(start, start + TASK_BATCH_SIZE);
    // Assign IDs so steps can reference their task without relying on insert order.
    const rows = batch.map((task) => ({ id: `imp${randomUUID().replace(/-/g, "")}`, task }));
    await tx.task.createMany({
      data: rows.map(({ id, task }) => ({
        id,
        title: task.title,
        notes: task.notes,
        ...(task.recurrence ? anchoredRepeat(task.recurrence, task.dueDate) : { dueDate: task.dueDate }),
        isCompleted: task.isCompleted,
        completedAt: task.completedAt,
        isImportant: task.isImportant,
        isMyDay: false,
        listId,
        createdById: userId,
        sortOrder: Math.min(nextSort++, MAX_TODO_SORT_ORDER),
        ...(task.createdAt ? { createdAt: task.createdAt } : {}),
      })),
    });
    const steps = rows.flatMap(({ id, task }) => task.steps.map((step, sortOrder) => ({
      taskId: id,
      title: step.title,
      isCompleted: step.isCompleted,
      sortOrder,
    })));
    if (steps.length) await tx.subtask.createMany({ data: steps });
  }

  await tx.list.update({ where: { id: listId }, data: { updatedAt: new Date() } });
}
