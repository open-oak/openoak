"use server";

import { cache } from "react";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { moveTaskToTrash, restoreTrashedTask } from "@/lib/task-recovery";
import {
  MAX_LIST_NAME_LENGTH,
  MAX_SUBTASK_TITLE_LENGTH,
  MAX_TASK_NOTES_LENGTH,
  MAX_TODO_SORT_ORDER,
  MAX_TASK_TITLE_LENGTH,
} from "@/lib/todo-validation";
import { ensureTodoProfile } from "@/lib/auth";
import {
  editableListWhere,
  editableSubtaskWhere,
  editableTaskWhere,
  personalFlagWhere,
  personalMyDayWhere,
  projectPersonalTaskFlags,
  readableTaskWhere,
} from "@/lib/todo-access";
import {
  buildTaskPageOrderBy,
  buildTaskPageWhere,
  decodeTaskCursor,
  encodeTaskCursor,
  normalizeTaskPageSize,
  normalizeTaskSort,
  emptyTaskPage,
  plannedDueFilters,
} from "@/lib/task-pagination";
import { readMyDaySection, type MyDaySection } from "@/lib/my-day-plans";
import { getMyDayDates, getTodoDay, normalizeTodoTimeZone, type PlannedGroup } from "@/lib/todo-day";
import { nextRepeatDueDate, parseRepeatRule, type RepeatRule } from "@/lib/todo-recurrence";
import { carryTaskReminder, parseReminderZone, reminderInstant } from "@/lib/todo-reminder-time";
import { invalidateTodoReminderCache } from "@/lib/todo-reminder-cache";
import { advanceCompletedRepeat, lockTodoTasks, repeatTaskPatch } from "@/lib/todo-recurrence-server";
import type {
  Task,
  TaskPageRequest,
  TaskPageResult,
  TaskViewRequest,
  TaskViewResult,
} from "@/lib/types";
import { revalidatePath } from "next/cache";

function revalidateTaskViews() {
  revalidatePath("/", "page");
  revalidatePath("/important", "page");
  revalidatePath("/planned", "page");
  revalidatePath("/tasks", "page");
  revalidatePath("/all", "page");
  revalidatePath("/completed", "page");
  revalidatePath("/lists/[listId]", "page");
}

function revalidateAppLayout() {
  revalidatePath("/", "layout");
}

export async function ensureUser() {
  return ensureTodoProfile();
}

function taskPersonalState(userId: string) {
  return {
    personalStates: {
      where: { userId },
      select: { isImportant: true, myDayDate: true },
      take: 1,
    },
  } as const;
}

async function setPersonalFlags(
  userId: string,
  taskId: string,
  flags: { isImportant?: boolean; myDayDate?: Date | null; isMyDay?: boolean },
  constraint?: Prisma.TaskWhereInput,
) {
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({
      where: { id: taskId, ...editableTaskWhere(userId), ...constraint },
      select: { id: true, listId: true, createdById: true },
    });
    if (!task) return false;

    await tx.taskPersonalState.upsert({
      where: { taskId_userId: { taskId, userId } },
      create: { taskId, userId, ...flags },
      update: flags,
    });
    if (task.createdById === userId) {
      await tx.task.update({ where: { id: taskId }, data: flags });
    }
    await tx.list.update({ where: { id: task.listId }, data: { updatedAt: new Date() } });
    return true;
  }, constraint ? { isolationLevel: "Serializable" } : undefined);
}

async function setBulkPersonalFlag(
  userId: string,
  taskIds: string[],
  flags: { isImportant?: boolean; myDayDate?: Date | null; isMyDay?: boolean },
  constraint?: Prisma.TaskWhereInput,
) {
  return prisma.$transaction(async (tx) => {
    const tasks = await tx.task.findMany({
      where: { id: { in: taskIds }, ...editableTaskWhere(userId) },
      select: { id: true, listId: true, createdById: true },
    });
    if (tasks.length !== taskIds.length) throw new Error("One or more tasks are unavailable");
    const matching = constraint
      ? await tx.task.findMany({ where: { id: { in: taskIds }, ...constraint }, select: { id: true } })
      : tasks;
    const matchingIds = new Set(matching.map((task) => task.id));
    const affected = tasks.filter((task) => matchingIds.has(task.id));
    for (const task of affected) {
      await tx.taskPersonalState.upsert({
        where: { taskId_userId: { taskId: task.id, userId } },
        create: { taskId: task.id, userId, ...flags },
        update: flags,
      });
    }
    await tx.task.updateMany({
      where: { id: { in: affected.filter((task) => task.createdById === userId).map((task) => task.id) } },
      data: flags,
    });
    await tx.list.updateMany({
      where: { id: { in: Array.from(new Set(affected.map((task) => task.listId))) } },
      data: { updatedAt: new Date() },
    });
  }, constraint ? { isolationLevel: "Serializable" } : undefined);
}

async function updateBulkTaskContent(
  userId: string,
  taskIds: string[],
  data: Prisma.TaskUpdateManyMutationInput,
) {
  const remindersChanged = await prisma.$transaction(async (tx) => {
    if (data.isCompleted === true) await lockTodoTasks(tx, taskIds);
    const tasks = await tx.task.findMany({
      where: { id: { in: taskIds }, ...editableTaskWhere(userId) },
    });
    if (tasks.length !== taskIds.length) throw new Error("One or more tasks are unavailable");
    const updated = await tx.task.updateMany({ where: { id: { in: taskIds }, ...editableTaskWhere(userId) }, data });
    if (updated.count !== tasks.length) throw new Error("One or more tasks are unavailable");
    let remindersChanged = data.isCompleted === false && tasks.some((task) => task.isCompleted && task.reminderAt);
    if (data.isCompleted === true) {
      for (const task of tasks) {
        const advanced = await advanceCompletedRepeat(tx, task, { ...task, isCompleted: true });
        if (advanced && task.reminderAt) remindersChanged = true;
      }
    }
    await tx.list.updateMany({
      where: { id: { in: Array.from(new Set(tasks.map((task) => task.listId))) } },
      data: { updatedAt: new Date() },
    });
    return remindersChanged;
  });
  if (remindersChanged) invalidateTodoReminderCache();
}

async function updateTaskContent(
  userId: string,
  taskId: string,
  data: { title?: string; notes?: string; isCompleted?: boolean; dueDate?: Date | null; recurrence?: RepeatRule | null },
  skipDueDate?: string,
) {
  const result = await prisma.$transaction(async (tx) => {
    const { dueDate, recurrence, ...content } = data;
    const scheduleChange = dueDate !== undefined || recurrence !== undefined || skipDueDate !== undefined;
    if (scheduleChange || content.isCompleted === true) await lockTodoTasks(tx, [taskId]);
    const where = { id: taskId, AND: editableTaskWhere(userId) };
    const task = await tx.task.findFirst({ where });
    if (!task) return null;
    const patch: Prisma.TaskUpdateInput = scheduleChange ? repeatTaskPatch(task, { dueDate, recurrence }) : {};
    if (skipDueDate !== undefined) {
      const rule = parseRepeatRule(task.recurrence);
      if (!rule || !task.dueDate || task.isCompleted || task.repeatAdvanced) throw new Error("This occurrence cannot be skipped.");
      if (task.dueDate.toISOString() !== skipDueDate) return { task, remindersChanged: false };
      const nextDue = nextRepeatDueDate(task.dueDate, rule);
      Object.assign(patch, { dueDate: nextDue, ...carryTaskReminder(task, task.dueDate, nextDue, rule.timeZone ?? "UTC") });
    }
    const updated = await tx.task.update({ where, data: { ...content, ...patch } });
    const advanced = content.isCompleted === true && await advanceCompletedRepeat(tx, task, updated);
    await tx.list.update({ where: { id: task.listId }, data: { updatedAt: new Date() } });
    const remindersChanged = Boolean(updated.reminderAt && (
      advanced || skipDueDate !== undefined || (task.isCompleted && !updated.isCompleted) || (!task.title && updated.title)
    ));
    return { task: advanced ? { ...updated, repeatAdvanced: true } : updated, remindersChanged };
  });
  if (result?.remindersChanged) invalidateTodoReminderCache();
  return result?.task ?? null;
}

async function updateSubtaskContent(
  userId: string,
  subtaskId: string,
  data: Prisma.SubtaskUpdateManyMutationInput,
) {
  return prisma.$transaction(async (tx) => {
    const subtask = await tx.subtask.findFirst({
      where: { id: subtaskId, ...editableSubtaskWhere(userId) },
      select: { id: true, taskId: true, task: { select: { listId: true } } },
    });
    if (!subtask) return false;
    await tx.subtask.update({ where: { id: subtask.id }, data });
    await tx.task.update({ where: { id: subtask.taskId }, data: { updatedAt: new Date() } });
    await tx.list.update({ where: { id: subtask.task.listId }, data: { updatedAt: new Date() } });
    return true;
  });
}

async function cleanupGhostTasks(userId: string) {
  const oneMinuteAgo = new Date(Date.now() - 60_000);
  await prisma.task.deleteMany({
    where: {
      ...editableTaskWhere(userId),
      title: "",
      isCompleted: false,
      OR: [{ notes: null }, { notes: "" }],
      subtasks: { none: {} },
      updatedAt: { lt: oneMinuteAgo },
    },
  });
}

async function resolveEditableListId(userId: string, listId?: string | null) {
  if (!listId) return getDefaultListId();

  const list = await prisma.list.findFirst({
    where: { id: listId, ...editableListWhere(userId) },
    select: { id: true },
  });

  return list?.id ?? null;
}

export async function addTask(formData: FormData) {
  const rawTitle = formData.get("title") as string;
  const title = (rawTitle?.trim() || "").slice(0, MAX_TASK_TITLE_LENGTH);
  const isImportant = formData.get("isImportant") === "true";
  const isMyDay = formData.get("isMyDay") === "true";
  const listId = formData.get("listId") as string;
  const dueDateStr = formData.get("dueDate") as string | null;

  if (!title) return;

  const user = await ensureUser();

  const myDayDate = isMyDay ? getMyDayDates(user.timeZone).today : null;
  const targetListId = await resolveEditableListId(user.id, listId);
  if (!targetListId) return;

  try {
    const createdTask = await prisma.$transaction(async (tx) => {
      const target = await tx.list.findFirst({
        where: { id: targetListId, ...editableListWhere(user.id) },
        select: { id: true },
      });
      if (!target) return null;
      const maxSort = await tx.task.aggregate({
        where: { listId: target.id, title: { not: "" } },
        _max: { sortOrder: true },
      });
      const task = await tx.task.create({
        data: {
          title,
          createdById: user.id,
          listId: target.id,
          isImportant,
          isMyDay,
          myDayDate,
          sortOrder: Math.min((maxSort._max?.sortOrder ?? -1) + 1, MAX_TODO_SORT_ORDER),
          personalStates: { create: { userId: user.id, isImportant, isMyDay, myDayDate } },
          ...(dueDateStr ? { dueDate: new Date(dueDateStr) } : {}),
        },
        include: { subtasks: { select: { id: true, title: true, isCompleted: true } } },
      });
      await tx.list.update({ where: { id: target.id }, data: { updatedAt: new Date() } });
      return task;
    });
    if (!createdTask) return;
    revalidateTaskViews();
    return projectPersonalTaskFlags(createdTask, user.id, myDayDate ?? getMyDayDates(user.timeZone).today);
  } catch (error) {
    console.error("addTask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to add task" };
  }
}

export async function toggleTask(taskId: string, completed: boolean) {
  const user = await ensureUser();
  try {
    const updated = await updateTaskContent(user.id, taskId, { isCompleted: completed });
    if (!updated) return { error: "Task unavailable" };
    revalidateTaskViews();
    return { repeatAdvanced: updated.repeatAdvanced };
  } catch (error) {
    console.error("toggleTask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update task" };
  }
}

export async function toggleImportant(taskId: string, important: boolean) {
  const user = await ensureUser();
  try {
    if (!(await setPersonalFlags(user.id, taskId, { isImportant: important }))) return;
  } catch (error) {
    console.error("toggleImportant failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update task" };
  }
  revalidateTaskViews();
}

export async function updateTask(taskId: string, data: { title?: string; notes?: string; isCompleted?: boolean }) {
  const user = await ensureUser();
  const updateData: { title?: string; notes?: string; isCompleted?: boolean } = {};
  if (typeof data?.title === "string") updateData.title = data.title.trim().slice(0, MAX_TASK_TITLE_LENGTH);
  if (typeof data?.notes === "string") updateData.notes = data.notes.slice(0, MAX_TASK_NOTES_LENGTH);
  if (typeof data?.isCompleted === "boolean") updateData.isCompleted = data.isCompleted;
  if (Object.keys(updateData).length === 0) return;

  try {
    const updated = await updateTaskContent(user.id, taskId, updateData);
    revalidateTaskViews();
    if (typeof updateData.isCompleted === "boolean" && updated) return { repeatAdvanced: updated.repeatAdvanced };
  } catch (error) {
    console.error("updateTask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update task" };
  }
}

export async function deleteTask(taskId: string) {
  const user = await ensureUser();
  try {
    await prisma.$transaction(async (tx) => {
      const task = await tx.task.findFirst({
        where: { id: taskId, ...editableTaskWhere(user.id) },
        select: { id: true, listId: true },
      });
      if (!task) return;
      await moveTaskToTrash(tx, user.id, task.id);
      await tx.list.update({ where: { id: task.listId }, data: { updatedAt: new Date() } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    console.error("deleteTask failed:", error);
    return { error: "Failed to delete task" };
  }
  revalidateTaskViews();
}

export async function discardBlankTask(taskId: string) {
  const user = await ensureUser();
  try {
    const discarded = await prisma.$transaction(async (tx) => {
      const task = await tx.task.findFirst({
        where: { id: taskId, title: "", ...editableTaskWhere(user.id) },
        select: { id: true, listId: true },
      });
      if (!task) return false;

      const deleted = await tx.task.deleteMany({
        where: { id: task.id, title: "", ...editableTaskWhere(user.id) },
      });
      if (deleted.count === 0) return false;

      await tx.list.update({ where: { id: task.listId }, data: { updatedAt: new Date() } });
      return true;
    });
    if (discarded) revalidateTaskViews();
    return { discarded };
  } catch (error) {
    console.error("discardBlankTask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to discard blank task" };
  }
}

export async function addSubtask(taskId: string, title: string) {
  const trimmedTitle = title.trim().slice(0, MAX_SUBTASK_TITLE_LENGTH);
  if (!trimmedTitle) return;
  const user = await ensureUser();
  try {
    const subtask = await prisma.$transaction(async (tx) => {
      const parentTask = await tx.task.findFirst({
        where: { id: taskId, ...editableTaskWhere(user.id) },
        select: { id: true, listId: true },
      });
      if (!parentTask) return null;
      const created = await tx.subtask.create({ data: { title: trimmedTitle, taskId } });
      await tx.task.update({ where: { id: parentTask.id }, data: { updatedAt: new Date() } });
      await tx.list.update({ where: { id: parentTask.listId }, data: { updatedAt: new Date() } });
      return created;
    });
    if (!subtask) return;
    revalidateTaskViews();
    return subtask;
  } catch (error) {
    console.error("addSubtask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to add step" };
  }
}

export async function toggleSubtask(subtaskId: string, completed: boolean) {
  const user = await ensureUser();
  try {
    if (!(await updateSubtaskContent(user.id, subtaskId, { isCompleted: completed }))) return;
  } catch (error) {
    console.error("toggleSubtask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update step" };
  }
  revalidateTaskViews();
}

export async function updateSubtask(subtaskId: string, title: string) {
  const trimmed = title.trim().slice(0, MAX_SUBTASK_TITLE_LENGTH);
  if (!trimmed) return;
  const user = await ensureUser();
  try {
    if (!(await updateSubtaskContent(user.id, subtaskId, { title: trimmed }))) return;
  } catch (error) {
    console.error("updateSubtask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update step" };
  }
  revalidateTaskViews();
}

export async function deleteSubtask(subtaskId: string) {
  const user = await ensureUser();
  try {
    await prisma.$transaction(async (tx) => {
      const subtask = await tx.subtask.findFirst({
        where: { id: subtaskId, ...editableSubtaskWhere(user.id) },
        select: { id: true, taskId: true, task: { select: { listId: true } } },
      });
      if (!subtask) return;
      await tx.subtask.delete({ where: { id: subtask.id } });
      await tx.task.update({ where: { id: subtask.taskId }, data: { updatedAt: new Date() } });
      await tx.list.update({ where: { id: subtask.task.listId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    console.error("deleteSubtask failed:", error);
    revalidateTaskViews();
    return { error: "Failed to delete step" };
  }
  revalidateTaskViews();
}

export async function getTask(taskId: string) {
  const user = await ensureUser();
  const task = await prisma.task.findFirst({
    where: { id: taskId, ...readableTaskWhere(user.id) },
    select: {
      id: true,
      title: true,
      notes: true,
      isCompleted: true,
      isImportant: true,
      myDayDate: true,
      listId: true,
      dueDate: true,
      reminderAt: true,
      reminderTime: true,
      reminderZone: true,
      recurrence: true,
      repeatAdvanced: true,
      sortOrder: true,
      createdAt: true,
      updatedAt: true,
      createdById: true,
      ...taskPersonalState(user.id),
      subtasks: {
        select: { id: true, title: true, isCompleted: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  return task ? projectPersonalTaskFlags(task, user.id, getMyDayDates(user.timeZone).today) : null;
}

export async function createList(name: string) {
  const trimmedName = name.trim().slice(0, MAX_LIST_NAME_LENGTH);
  if (!trimmedName) return null;
  const user = await ensureUser();
  try {
    const list = await prisma.list.create({
      data: {
        name: trimmedName,
        ownerId: user.id,
        kind: "CUSTOM",
      },
    });
    revalidateAppLayout();
    return {
      ...list,
      accessLevel: "owner" as const,
      ownerDisplay: "You",
      shared: false,
      memberCount: 0,
      section: "owned" as const,
    };
  } catch (error) {
    console.error("createList failed:", error);
    return null;
  }
}

export async function updateList(listId: string, name: string) {
  const trimmedName = name.trim().slice(0, MAX_LIST_NAME_LENGTH);
  if (!trimmedName) return;
  const user = await ensureUser();
  try {
    await prisma.list.update({
      where: { id: listId, AND: editableListWhere(user.id) },
      data: { name: trimmedName },
    });
  } catch (error) {
    console.error("updateList failed:", error);
    revalidateAppLayout();
    return { error: "Failed to rename list" };
  }
  revalidateAppLayout();
}

export async function getLists() {
  const user = await ensureUser();
  const listSelect = {
    id: true,
    name: true,
    themeColor: true,
    backgroundImage: true,
    sortOrder: true,
    ownerId: true,
    kind: true,
    createdAt: true,
    updatedAt: true,
    owner: { select: { displayName: true, email: true } },
    _count: { select: { members: true } },
  } as const;
  const [owned, joined] = await Promise.all([
    prisma.list.findMany({ where: { ownerId: user.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: listSelect }),
    prisma.list.findMany({ where: { kind: "CUSTOM", members: { some: { userId: user.id } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: listSelect }),
  ]);
  return [...owned.map((list) => ({ list, section: "owned" as const })), ...joined.map((list) => ({ list, section: "joined" as const }))]
    .map(({ list, section }) => ({
      id: list.id,
      name: list.name,
      themeColor: list.themeColor,
      backgroundImage: list.backgroundImage,
      sortOrder: list.sortOrder,
      ownerId: list.ownerId,
      kind: list.kind,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      accessLevel: section === "owned" ? "owner" as const : "editor" as const,
      ownerDisplay: section === "owned" ? "You" : list.owner.displayName || list.owner.email || "Shared list owner",
      shared: list._count.members > 0,
      memberCount: list._count.members,
      section,
    }));
}

export async function updateTheme(color: string, listId?: string, smartListType?: "my-day" | "important" | "planned" | "tasks") {
  const user = await ensureUser();
  try {
    if (listId) {
      await prisma.list.update({
        where: { id: listId, AND: editableListWhere(user.id) },
        data: { themeColor: color },
      });
    } else if (smartListType) {
      const fieldMap = {
        "my-day": "myDayTheme",
        "important": "importantTheme",
        "planned": "plannedTheme",
        "tasks": "tasksTheme",
      };
      const field = fieldMap[smartListType];
      await prisma.todoProfile.update({
        where: { id: user.id },
        data: { [field]: color },
      });
    } else {
      await prisma.todoProfile.update({
        where: { id: user.id },
        data: { themeColor: color },
      });
    }
  } catch (error) {
    console.error("updateTheme failed:", error);
  }
  revalidateAppLayout();
}

export async function deleteList(listId: string) {
  const user = await ensureUser();
  try {
    await prisma.$transaction(async (tx) => {
      const listCount = await tx.list.count({ where: { ownerId: user.id } });
      if (listCount <= 1) {
        throw new Error("Cannot delete your only list");
      }
      await tx.list.delete({
        where: { id: listId, ownerId: user.id, kind: "CUSTOM" },
      });
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "deleteList failed";
    console.error("deleteList failed:", error);
    return { error: msg };
  }
  revalidateAppLayout();
}

async function updateTaskSchedule(
  taskId: string,
  patch: { dueDate?: Date | null; recurrence?: RepeatRule | null },
  skipDueDate?: string,
) {
  const user = await ensureUser();
  try {
    const task = await updateTaskContent(user.id, taskId, patch, skipDueDate);
    if (!task) return { error: "Task unavailable" };
    revalidateTaskViews();
    return {
      dueDate: task.dueDate, recurrence: parseRepeatRule(task.recurrence),
      reminder: { reminderAt: task.reminderAt, reminderZone: task.reminderZone, reminderTime: task.reminderTime },
    };
  } catch (error) {
    console.error("Task schedule update failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update task schedule" };
  }
}

export async function setTaskReminder(taskId: string, value: { day: string; time: string; zone: string } | null) {
  const user = await ensureUser();
  const zone = parseReminderZone(value?.zone);
  const reminderAt = zone && typeof value?.day === "string" && typeof value.time === "string"
    ? reminderInstant(value.day, value.time, zone)
    : null;
  if (value !== null && (!reminderAt || +reminderAt <= Date.now())) {
    return { error: "Choose a reminder time in the future" };
  }

  try {
    const reminder = await prisma.$transaction(async (tx) => {
      await lockTodoTasks(tx, [taskId]);
      const where = { id: taskId, AND: editableTaskWhere(user.id) };
      const task = await tx.task.findFirst({ where, select: { listId: true, isCompleted: true } });
      if (!task || (task.isCompleted && value !== null)) return null;
      const updated = await tx.task.update({
        where,
        data: {
          reminderAt, reminderZone: zone, reminderTime: value?.time ?? null,
          reminderUserId: value ? user.id : null,
        },
        select: { reminderAt: true, reminderTime: true, reminderZone: true },
      });
      await tx.todoReminderDelivery.deleteMany({
        where: { taskId, status: "retry", ...(reminderAt && { reminderAt: { not: reminderAt } }) },
      });
      await tx.list.update({ where: { id: task.listId }, data: { updatedAt: new Date() } });
      return updated;
    });
    if (!reminder) return { error: "Task unavailable" };
    if (reminderAt) invalidateTodoReminderCache();
    revalidateTaskViews();
    return { reminder };
  } catch {
    return { error: "Failed to update task reminder" };
  }
}

export async function setDueDate(taskId: string, date: Date | null) {
  if (date !== null && (!(date instanceof Date) || !Number.isFinite(date.getTime()))) {
    return { error: "Choose a valid due date" };
  }
  return updateTaskSchedule(taskId, { dueDate: date });
}

export async function setTaskRepeat(taskId: string, value: unknown) {
  const recurrence = parseRepeatRule(value);
  if (value !== null && !recurrence) return { error: "Choose a valid repeat schedule" };
  return updateTaskSchedule(taskId, { recurrence });
}

export async function skipTaskOccurrence(taskId: string, dueDate: string) {
  if (typeof dueDate !== "string") return { error: "Task occurrence unavailable" };
  return updateTaskSchedule(taskId, {}, dueDate);
}

export async function toggleMyDay(taskId: string, isMyDay: boolean) {
  return updateMyDayPlan(taskId, isMyDay ? "today" : "remove");
}

export async function updateMyDayPlan(taskId: string, plan: "today" | "tomorrow" | "dismiss" | "remove") {
  const user = await ensureUser();
  if (plan !== "today" && plan !== "tomorrow" && plan !== "dismiss" && plan !== "remove") {
    return { error: "Invalid My Day plan" };
  }
  const { today, tomorrow } = getMyDayDates(user.timeZone);
  const myDayDate = plan === "today" ? today : plan === "tomorrow" ? tomorrow : null;
  const constraint = plan === "dismiss"
    ? { ...personalMyDayWhere(user.id, { lt: today }), isCompleted: false }
    : plan === "remove"
      ? personalMyDayWhere(user.id, today)
      : undefined;
  try {
    await setPersonalFlags(user.id, taskId, { myDayDate, isMyDay: myDayDate !== null }, constraint);
  } catch (error) {
    console.error("updateMyDayPlan failed:", error);
    return { error: "Failed to update My Day" };
  }
  revalidateTaskViews();
}

export async function updateBackground(bg: string, listId?: string, smartListType?: "my-day" | "important" | "planned" | "tasks") {
  const user = await ensureUser();
  try {
    if (listId) {
      await prisma.list.update({
        where: { id: listId, AND: editableListWhere(user.id) },
        data: { backgroundImage: bg || null },
      });
    } else if (smartListType) {
      const fieldMap = {
        "my-day": "myDayBg",
        "important": "importantBg",
        "planned": "plannedBg",
        "tasks": "tasksBg",
      };
      const field = fieldMap[smartListType];
      await prisma.todoProfile.update({
        where: { id: user.id },
        data: { [field]: bg || null },
      });
    }
  } catch (error) {
    console.error("updateBackground failed:", error);
  }
  revalidateAppLayout();
}

async function getDefaultListIdForUser(userId: string) {
  const defaultList = await prisma.list.findFirst({
    where: { ownerId: userId, kind: "DEFAULT" },
    select: { id: true },
  });
  if (defaultList) return defaultList.id;

  const created = await prisma.list.create({
    data: { name: "Tasks", ownerId: userId, kind: "DEFAULT" },
    select: { id: true },
  });
  return created.id;
}

export const getDefaultListId = cache(async () => {
  const user = await ensureUser();
  return getDefaultListIdForUser(user.id);
});

async function loadTaskPage(
  userId: string,
  input: TaskPageRequest,
  defaultListId?: string,
  timeZone?: string,
  now = new Date(),
): Promise<TaskPageResult<Task>> {
  const pageSize = normalizeTaskPageSize(input.limit);
  const cursorId = decodeTaskCursor(input.cursor);
  const { sort, direction } = normalizeTaskSort(input.sort, input.direction);
  const completed = input.completed === true;
  if ((input.scope.kind === "all" && completed) || (input.scope.kind === "completed" && !completed)) {
    return emptyTaskPage<Task>();
  }
  const today = getMyDayDates(timeZone, now).today;
  const where = buildTaskPageWhere(userId, input.scope, completed, defaultListId, today);
  const orderBy = buildTaskPageOrderBy(sort, direction, completed, input.scope);
  const readRows = (db: Prisma.TransactionClient, filter: Prisma.TaskWhereInput, take: number, after?: string | null) =>
    db.task.findMany({
      where: filter,
      include: {
        subtasks: {
          select: { id: true, title: true, isCompleted: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        list: { select: { name: true } },
        ...taskPersonalState(userId),
      },
      orderBy,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      take,
    });

  const take = pageSize + 1;
  const [totalCount, rows] = !completed && input.scope.kind !== "planned" && sort === "importance"
    ? await prisma.$transaction(async (tx) => {
        // Use the smart-list filter, including its legacy creator fallback.
        // Read both buckets from the same snapshot if the page crosses them.
        const important = personalFlagWhere(userId, "isImportant");
        const starred = { AND: [where, important] };
        const unstarred = { AND: [where, { NOT: important }] };
        const [first, second] = direction === "desc" ? [starred, unstarred] : [unstarred, starred];
        const count = await tx.task.count({ where });
        if (cursorId) {
          const anchorInFirst = await tx.task.findFirst({ where: { ...first, id: cursorId }, select: { id: true } });
          if (!anchorInFirst) return [count, await readRows(tx, second, take, cursorId)] as const;
        }
        const firstRows = await readRows(tx, first, take, cursorId);
        if (firstRows.length === take) return [count, firstRows] as const;
        const secondRows = await readRows(tx, second, take - firstRows.length);
        return [count, [...firstRows, ...secondRows]] as const;
      }, { isolationLevel: "RepeatableRead" })
    : await Promise.all([
        prisma.task.count({ where }),
        readRows(prisma, where, take, cursorId),
      ]);
  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  const items = page.map((task) => projectPersonalTaskFlags(task, userId, today));
  const plannedCounts = input.scope.kind === "planned" && !completed
    ? Object.fromEntries(await Promise.all(
        Object.entries(plannedDueFilters(timeZone, now)).map(async ([group, dueDate]) =>
          [group, await prisma.task.count({ where: { ...where, dueDate } })] as const),
      )) as Record<PlannedGroup, number>
    : undefined;

  return {
    items,
    totalCount,
    ...(plannedCounts ? { plannedCounts } : {}),
    nextCursor: hasMore ? encodeTaskCursor(items.at(-1)!.id) : null,
  };
}

export async function getTaskPage(input: TaskPageRequest): Promise<TaskPageResult<Task>> {
  const user = await ensureUser();
  const defaultListId = input.scope.kind === "tasks" ? await getDefaultListIdForUser(user.id) : undefined;
  return loadTaskPage(user.id, input, defaultListId, user.timeZone);
}

export async function getTaskView(input: TaskViewRequest): Promise<TaskViewResult<Task>> {
  const user = await ensureUser();
  const defaultListId = input.scope.kind === "tasks" ? await getDefaultListIdForUser(user.id) : undefined;
  const common = {
    scope: input.scope,
    sort: input.sort,
    direction: input.direction,
    limit: input.limit,
  };
  const now = new Date();
  const [active, completed] = await Promise.all([
    loadTaskPage(user.id, { ...common, completed: false, cursor: input.activeCursor }, defaultListId, user.timeZone, now),
    loadTaskPage(user.id, { ...common, completed: true, cursor: input.completedCursor }, defaultListId, user.timeZone, now),
  ]);
  return { active, completed };
}

export async function searchTasks(
  query: string,
  scope: "all" | "today" | "upcoming" | "important" = "all",
  limit = 20,
  cursor?: string | null,
  timeZone?: string,
) {
  const normalizedQuery = query.trim();
  if (!normalizedQuery && scope === "all") {
    return { items: [], totalCount: 0, nextCursor: null };
  }
  const user = await ensureUser();
  const pageSize = normalizeTaskPageSize(limit);
  const cursorId = decodeTaskCursor(cursor);

  const zone = timeZone ?? user.timeZone;
  const constraints: Prisma.TaskWhereInput[] = [];
  if (scope === "important") constraints.push(personalFlagWhere(user.id, "isImportant"));
  if (scope === "today" || scope === "upcoming") {
    const { todayStart, tomorrowStart } = getTodoDay(zone);
    constraints.push({
      dueDate: scope === "today" ? { gte: todayStart, lt: tomorrowStart } : { gte: tomorrowStart },
    });
  }

  const where: Prisma.TaskWhereInput = {
    ...readableTaskWhere(user.id),
    title: { not: "" },
    AND: constraints,
    ...(normalizedQuery
      ? {
          OR: [
            { title: { contains: normalizedQuery, mode: "insensitive" as const } },
            { notes: { contains: normalizedQuery, mode: "insensitive" as const } },
            { subtasks: { some: { title: { contains: normalizedQuery, mode: "insensitive" as const } } } },
          ],
        }
      : {}),
  };
  const orderBy: Prisma.TaskOrderByWithRelationInput[] =
    scope === "today" || scope === "upcoming"
      ? [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }]
      : [{ createdAt: "desc" }, { id: "desc" }];

  const [totalCount, rows] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({
      where,
      orderBy,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      take: pageSize + 1,
      select: {
        id: true,
        title: true,
        isCompleted: true,
        isImportant: true,
        myDayDate: true,
        createdById: true,
        ...taskPersonalState(user.id),
      },
    }),
  ]);
  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  const today = getMyDayDates(zone).today;
  const items = page.map((task) => projectPersonalTaskFlags(task, user.id, today));

  return {
    items,
    totalCount,
    nextCursor: hasMore ? encodeTaskCursor(items.at(-1)!.id) : null,
  };
}

export async function moveTaskToList(taskId: string, listId: string) {
  const user = await ensureUser();
  try {
    const moved = await prisma.$transaction(async (tx) => {
      const [task, targetList] = await Promise.all([
        tx.task.findFirst({ where: { id: taskId, ...editableTaskWhere(user.id) }, select: { id: true, listId: true, reminderAt: true } }),
        tx.list.findFirst({ where: { id: listId, ...editableListWhere(user.id) }, select: { id: true } }),
      ]);
      if (!task || !targetList) return false;
      await tx.task.update({ where: { id: task.id }, data: { listId: targetList.id } });
      await tx.list.updateMany({ where: { id: { in: [task.listId, targetList.id] } }, data: { updatedAt: new Date() } });
      return task;
    });
    if (!moved) return;
    if (moved.reminderAt && moved.listId !== listId) invalidateTodoReminderCache();
  } catch (error) {
    console.error("moveTaskToList failed:", error);
    revalidateTaskViews();
    return { error: "Failed to move task" };
  }
  revalidateTaskViews();
}

function normalizeTaskIds(taskIds: string[]) {
  return Array.from(new Set(taskIds.filter(Boolean)));
}

export async function bulkAddTasksToMyDay(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await setBulkPersonalFlag(user.id, ids, { isMyDay: true, myDayDate: getMyDayDates(user.timeZone).today });
  } catch (error) {
    console.error("bulkAddTasksToMyDay failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkRemoveTasksFromMyDay(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await setBulkPersonalFlag(user.id, ids, { isMyDay: false, myDayDate: null }, personalMyDayWhere(user.id, getMyDayDates(user.timeZone).today));
  } catch (error) {
    console.error("bulkRemoveTasksFromMyDay failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkCompleteTasks(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await updateBulkTaskContent(user.id, ids, { isCompleted: true });
  } catch (error) {
    console.error("bulkCompleteTasks failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkUncompleteTasks(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await updateBulkTaskContent(user.id, ids, { isCompleted: false });
  } catch (error) {
    console.error("bulkUncompleteTasks failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkMarkTasksImportant(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await setBulkPersonalFlag(user.id, ids, { isImportant: true });
  } catch (error) {
    console.error("bulkMarkTasksImportant failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkUnmarkTasksImportant(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await setBulkPersonalFlag(user.id, ids, { isImportant: false });
  } catch (error) {
    console.error("bulkUnmarkTasksImportant failed:", error);
    revalidateTaskViews();
    return { error: "Failed to update tasks" };
  }
  revalidateTaskViews();
}

export async function bulkMoveTasksToList(taskIds: string[], listId: string) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    const remindersChanged = await prisma.$transaction(async (tx) => {
      const [targetList, tasks] = await Promise.all([
        tx.list.findFirst({ where: { id: listId, ...editableListWhere(user.id) }, select: { id: true } }),
        tx.task.findMany({ where: { id: { in: ids }, ...editableTaskWhere(user.id) }, select: { id: true, listId: true, reminderAt: true } }),
      ]);
      if (!targetList || tasks.length !== ids.length) throw new Error("One or more tasks are unavailable");
      await tx.task.updateMany({ where: { id: { in: ids } }, data: { listId } });
      await tx.list.updateMany({
        where: { id: { in: Array.from(new Set([...tasks.map((task) => task.listId), listId])) } },
        data: { updatedAt: new Date() },
      });
      return tasks.some((task) => task.reminderAt && task.listId !== listId);
    });
    if (remindersChanged) invalidateTodoReminderCache();
  } catch (error) {
    console.error("bulkMoveTasksToList failed:", error);
    revalidateTaskViews();
    return { error: "Failed to move tasks" };
  }
  revalidateTaskViews();
}

export async function bulkCopyTasksToList(taskIds: string[], listId: string) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds).slice(0, 50);
  if (ids.length === 0) return;

  try {
    await prisma.$transaction(async (tx) => {
      const targetList = await tx.list.findFirst({
        where: { id: listId, ...editableListWhere(user.id) },
        select: { id: true },
      });
      if (!targetList) throw new Error("Target list is unavailable");

      const tasksToCopy = await tx.task.findMany({
        where: { id: { in: ids }, title: { not: "" }, ...readableTaskWhere(user.id) },
        include: {
          subtasks: { select: { title: true, isCompleted: true, sortOrder: true } },
          ...taskPersonalState(user.id),
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      if (tasksToCopy.length !== ids.length) throw new Error("One or more tasks are unavailable");

      const maxSort = await tx.task.aggregate({
        where: { listId, title: { not: "" } },
        _max: { sortOrder: true },
      });
      const baseSortOrder = maxSort._max?.sortOrder ?? -1;

      for (const [index, sourceTask] of tasksToCopy.entries()) {
        const task = projectPersonalTaskFlags(sourceTask, user.id, getMyDayDates(user.timeZone).today);
        const myDayDate = task.myDayDate ? new Date(task.myDayDate) : null;
        await tx.task.create({
          data: {
            title: task.title,
            notes: task.notes,
            isCompleted: task.isCompleted,
            completedAt: task.completedAt,
            isImportant: task.isImportant,
            isMyDay: myDayDate !== null,
            myDayDate,
            dueDate: task.dueDate,
            recurrence: parseRepeatRule(task.recurrence) ?? Prisma.DbNull,
            listId,
            createdById: user.id,
            sortOrder: Math.min(baseSortOrder + index + 1, MAX_TODO_SORT_ORDER),
            personalStates: {
              create: { userId: user.id, isImportant: task.isImportant, isMyDay: myDayDate !== null, myDayDate },
            },
            subtasks: task.subtasks.length
              ? {
                  createMany: {
                    data: task.subtasks.map((subtask) => ({
                      title: subtask.title,
                      isCompleted: subtask.isCompleted,
                      sortOrder: subtask.sortOrder,
                    })),
                  },
                }
              : undefined,
          },
        });
      }
      await tx.list.update({ where: { id: listId }, data: { updatedAt: new Date() } });
    });
  } catch (error) {
    console.error("bulkCopyTasksToList failed:", error);
    revalidateTaskViews();
    return { error: "Failed to copy tasks" };
  }
  revalidateTaskViews();
}

export async function bulkDeleteTasks(taskIds: string[]) {
  const user = await ensureUser();
  const ids = normalizeTaskIds(taskIds);
  if (ids.length === 0) return;

  try {
    await prisma.$transaction(async (tx) => {
      const tasks = await tx.task.findMany({
        where: { id: { in: ids }, ...editableTaskWhere(user.id) },
        select: { id: true, listId: true },
      });
      if (tasks.length !== ids.length) throw new Error("One or more tasks are unavailable");
      for (const task of tasks) await moveTaskToTrash(tx, user.id, task.id);
      await tx.list.updateMany({
        where: { id: { in: Array.from(new Set(tasks.map((task) => task.listId))) } },
        data: { updatedAt: new Date() },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    console.error("bulkDeleteTasks failed:", error);
    revalidateTaskViews();
    return { error: "Failed to delete tasks" };
  }
  revalidateTaskViews();
}

export async function reorderTasks(taskIds: string[]) {
  const user = await ensureUser();
  if (taskIds.length === 0) return;
  try {
    await prisma.$transaction(async (tx) => {
      const tasks = await tx.task.findMany({
        where: { id: { in: taskIds }, ...editableTaskWhere(user.id) },
        select: { id: true, listId: true },
      });
      if (tasks.length !== new Set(taskIds).size) throw new Error("One or more tasks are unavailable");
      for (const [index, id] of taskIds.entries()) {
        await tx.task.updateMany({
          where: { id },
          data: { sortOrder: index },
        });
      }
      await tx.list.updateMany({
        where: { id: { in: Array.from(new Set(tasks.map((task) => task.listId))) } },
        data: { updatedAt: new Date() },
      });
    });
  } catch (error) {
    console.error("reorderTasks failed:", error);
    revalidateTaskViews();
    return { error: "Failed to reorder tasks" };
  }
  revalidateTaskViews();
}

export async function createBlankTask(listId: string, isMyDay?: boolean, isImportant?: boolean, isPlanned?: boolean) {
  const user = await ensureUser();
  const myDayDate = isMyDay ? getMyDayDates(user.timeZone).today : null;
  const [targetListId] = await Promise.all([
    resolveEditableListId(user.id, listId),
    cleanupGhostTasks(user.id),
  ]);
  if (!targetListId) return;

  let dueDate: Date | undefined;
  if (isPlanned) {
    dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 1);
    dueDate.setHours(13, 0, 0, 0);
  }

  const task = await prisma.$transaction(async (tx) => {
    const target = await tx.list.findFirst({
      where: { id: targetListId, ...editableListWhere(user.id) },
      select: { id: true },
    });
    if (!target) return null;
    const created = await tx.task.create({
      data: {
        title: "",
        createdById: user.id,
        listId: target.id,
        isMyDay: isMyDay || false,
        myDayDate,
        isImportant: isImportant || false,
        sortOrder: 2147483647,
        personalStates: {
          create: { userId: user.id, isMyDay: isMyDay || false, myDayDate, isImportant: isImportant || false },
        },
        ...(dueDate ? { dueDate } : {}),
      },
    });
    await tx.list.update({ where: { id: target.id }, data: { updatedAt: new Date() } });
    return created;
  });

  return task?.id;
}

export async function getSidebarData() {
  const user = await ensureUser();
  const visible = { title: { not: "" }, ...readableTaskWhere(user.id) } satisfies Prisma.TaskWhereInput;
  const incomplete = { ...visible, isCompleted: false } satisfies Prisma.TaskWhereInput;
  // One parallel batch. The default list's count comes from the grouped counts,
  // so no query waits for the default list id.
  const [lists, defaultListId, myDay, important, importantAny, planned, plannedAny, completed, groupedListCounts] = await Promise.all([
    getLists(),
    getDefaultListId(),
    prisma.task.count({ where: { ...incomplete, ...personalMyDayWhere(user.id, getMyDayDates(user.timeZone).today) } }),
    prisma.task.count({ where: { ...incomplete, ...personalFlagWhere(user.id, "isImportant") } }),
    prisma.task.count({ where: { ...visible, ...personalFlagWhere(user.id, "isImportant") } }),
    prisma.task.count({ where: { ...incomplete, dueDate: { not: null } } }),
    prisma.task.count({ where: { ...visible, dueDate: { not: null } } }),
    prisma.task.count({ where: { ...visible, isCompleted: true } }),
    prisma.task.groupBy({
      by: ["listId"],
      where: incomplete,
      _count: { _all: true },
    }),
  ]);

  const listCounts = Object.fromEntries(lists.map((list) => [list.id, 0]));
  for (const group of groupedListCounts) listCounts[group.listId] = group._count._all;
  const all = listCounts[defaultListId] ?? 0;

  return {
    lists,
    counts: {
      myDay,
      important,
      importantAny,
      planned,
      plannedAny,
      all,
      allIncomplete: groupedListCounts.reduce((sum, group) => sum + group._count._all, 0),
      completed,
      lists: listCounts,
    },
    defaultListId,
  };
}

export async function reorderLists(listIds: string[]) {
  const user = await ensureUser();
  if (listIds.length === 0) return;
  try {
    await prisma.$transaction(
      listIds.map((id, index) =>
        prisma.list.updateMany({
          where: { id, ownerId: user.id },
          data: { sortOrder: index },
        })
      )
    );
  } catch (error) {
    console.error("reorderLists failed:", error);
    revalidateAppLayout();
    return { error: "Failed to reorder lists" };
  }
  revalidateAppLayout();
}

export async function getUserSettings() {
  const user = await ensureUser();
  return user;
}

export async function loadDeletedTasks(cursor?: string) {
  const user = await ensureUser();
  const rows = await prisma.taskTrash.findMany({
    where: { list: editableListWhere(user.id) },
    orderBy: [{ deletedAt: "desc" }, { id: "desc" }],
    take: 51, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, title: true, deletedAt: true, list: { select: { name: true, ownerId: true } } },
  });
  return { items: rows.slice(0, 50).map((row) => ({ id: row.id, title: row.title || "Untitled task", detail: row.list.name, deletedAt: row.deletedAt.toISOString(), canPurge: row.list.ownerId === user.id })), nextCursor: rows.length > 50 ? rows[49].id : null };
}

export async function restoreDeletedTask(trashId: string) {
  const user = await ensureUser();
  try {
    const task = await prisma.$transaction((tx) => restoreTrashedTask(tx, user.id, trashId), { isolationLevel: "Serializable" });
    if (task.reminderAt && !task.isCompleted) invalidateTodoReminderCache();
    revalidateTaskViews();
    return {};
  } catch { return { error: "Could not restore this task. Check your access and try again." }; }
}

export async function purgeDeletedTask(trashId: string) {
  const user = await ensureUser();
  const result = await prisma.taskTrash.deleteMany({ where: { id: trashId, list: { ownerId: user.id } } });
  if (!result.count) return { error: "Only the list owner can permanently delete a task." };
  return {};
}

export async function saveTodoTimeZone(value: string) {
  const user = await ensureUser();
  const timeZone = normalizeTodoTimeZone(value);
  await prisma.todoProfile.updateMany({ where: { id: user.id, timeZone: { not: timeZone } }, data: { timeZone } });
}

export async function setSmartListVisibility(list: "all" | "completed", visible: boolean) {
  const user = await ensureUser();
  if ((list !== "all" && list !== "completed") || typeof visible !== "boolean") {
    return { error: "Invalid smart list setting" };
  }
  await prisma.todoProfile.update({
    where: { id: user.id },
    data: list === "all" ? { showAllTasks: visible } : { showCompletedTasks: visible },
  });
  revalidateAppLayout();
}

export async function getMyDaySection(section: MyDaySection, cursor?: string) {
  const user = await ensureUser();
  if (section !== "earlier" && section !== "tomorrow" && section !== "suggestions") {
    throw new Error("Invalid My Day section");
  }
  return readMyDaySection(user.id, user.timeZone, section, cursor);
}
