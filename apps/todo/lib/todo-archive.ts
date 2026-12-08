import { ImportFormatError, MAX_IMPORT_LISTS, MAX_IMPORT_STEPS_PER_TASK, MAX_IMPORT_TASKS } from "./todo-import";
import { isReminderTime, parseReminderZone } from "./todo-reminder-time";
import { parseRepeatRule } from "./todo-recurrence";
import {
  MAX_IMPORT_BYTES,
  MAX_LIST_NAME_LENGTH,
  MAX_SUBTASK_TITLE_LENGTH,
  MAX_TASK_NOTES_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  MAX_TODO_SORT_ORDER,
} from "./todo-validation";

export const TODO_ARCHIVE_FORMAT = "opentodo";
export const TODO_ARCHIVE_VERSION = 1;
export const TODO_ARCHIVE_LIMIT_MESSAGE = "OpenTodo files are limited to 4 MiB, 500 lists, 20,000 tasks and 200 steps per task.";

function invalid(field: string): never {
  throw new ImportFormatError(`The OpenTodo file has an invalid ${field}.`);
}

function record(value: unknown, field: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function array(value: unknown, field: string, limit: number): unknown[] {
  if (!Array.isArray(value)) invalid(field);
  if (value.length > limit) throw new ImportFormatError(TODO_ARCHIVE_LIMIT_MESSAGE);
  return value;
}

function string(value: unknown, field: string, limit: number, allowEmpty = false) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > limit || value.includes("\0")) invalid(field);
  return value;
}

function uniqueId(value: unknown, ids: Set<string>) {
  const id = string(value, "source ID", 255);
  if (ids.has(id)) invalid("duplicate source ID");
  ids.add(id);
  return id;
}

function date(value: unknown, field: string) {
  if (typeof value !== "string") invalid(field);
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()) || result.toISOString() !== value) invalid(field);
  return result;
}

function parseReminder(value: unknown) {
  if (value == null) return null;
  const reminder = record(value, "reminder");
  const reminderZone = parseReminderZone(reminder.timeZone);
  if (!reminderZone || !isReminderTime(reminder.time)) invalid("reminder time or time zone");
  return { reminderAt: date(reminder.at, "reminder date"), reminderZone, reminderTime: reminder.time };
}

function day(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid("My Day date");
  return date(`${value}T00:00:00.000Z`, "My Day date");
}

function flag(value: unknown, field: string) {
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function sortOrder(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < -MAX_TODO_SORT_ORDER - 1 || value > MAX_TODO_SORT_ORDER) invalid("sort order");
  return value;
}

function timestamps(row: Record<string, unknown>) {
  return { createdAt: date(row.createdAt, "creation date"), updatedAt: date(row.updatedAt, "update date") };
}

function theme(value: unknown) {
  if (value == null) return null;
  const color = string(value, "theme colour", 32);
  if (!/^[a-z][a-z0-9-]*$/.test(color)) invalid("theme colour");
  return color;
}

function wallpaper(value: unknown) {
  if (value == null || value === "") return null;
  const background = string(value, "wallpaper", 120);
  // Accept bundled wallpaper URLs and legacy JPEG names. Never import remote URLs.
  if (!/^(?:none|url\((['"]?)\/(?:10|[1-9])\.(?:webp|jpe?g)\1\) center\/cover no-repeat(?:::\d{1,3})?)$/.test(background)) invalid("wallpaper");
  return background;
}

export function parseTodoArchive(input: string) {
  if (new TextEncoder().encode(input).length > MAX_IMPORT_BYTES) throw new ImportFormatError(TODO_ARCHIVE_LIMIT_MESSAGE);
  let value: unknown;
  try {
    value = JSON.parse(input.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportFormatError("The OpenTodo file is not valid JSON.");
  }

  const document = record(value, "document");
  if (document.format !== TODO_ARCHIVE_FORMAT) throw new ImportFormatError("Choose an OpenTodo JSON export.");
  const legacy = document.version === 2;
  if (!legacy && document.version !== TODO_ARCHIVE_VERSION) throw new ImportFormatError("This OpenTodo export version is not supported.");

  const exportedAt = date(document.exportedAt, "export date");
  const listIds = new Set<string>();
  const taskIds = new Set<string>();
  const stepIds = new Set<string>();
  let taskCount = 0;
  let hasDefault = false;
  const lists = array(document.lists, "list collection", MAX_IMPORT_LISTS).map((value) => {
    const list = record(value, "list");
    const id = uniqueId(list.id, listIds);
    const kind: "DEFAULT" | "CUSTOM" = list.kind === "DEFAULT" || list.kind === "CUSTOM" ? list.kind : invalid("list kind");
    if (kind === "DEFAULT") {
      if (hasDefault) invalid("second default list");
      hasDefault = true;
    }
    const sourceTasks = array(list.tasks, "task collection", MAX_IMPORT_TASKS - taskCount);
    taskCount += sourceTasks.length;
    const tasks = sourceTasks.map((value) => {
      const task = record(value, "task");
      const dueDate = task.dueDate == null ? null : date(task.dueDate, "due date");
      const recurrence = task.recurrence == null ? null : parseRepeatRule(task.recurrence);
      if (task.recurrence != null && (!recurrence || !dueDate)) invalid("repeat rule");
      const isCompleted = flag(task.isCompleted, "completion flag");
      const times = timestamps(task);
      const completedAt = legacy && task.completedAt === undefined && isCompleted
        ? times.updatedAt
        : task.completedAt == null ? null : date(task.completedAt, "completion date");
      if (isCompleted !== Boolean(completedAt)) invalid("completion date");
      const myDayDate = legacy && task.myDayDate === undefined && task.isMyDay === true
        ? day(exportedAt.toISOString().slice(0, 10))
        : task.myDayDate == null ? null : day(task.myDayDate);
      return {
        id: uniqueId(task.id, taskIds),
        title: string(task.title, "task title", MAX_TASK_TITLE_LENGTH, legacy),
        notes: task.notes == null ? null : string(task.notes, "task notes", MAX_TASK_NOTES_LENGTH, true),
        dueDate, recurrence, reminder: parseReminder(task.reminder), myDayDate, isCompleted, completedAt,
        isImportant: flag(task.isImportant, "importance flag"),
        repeatAdvanced: legacy && task.repeatAdvanced === undefined ? false : flag(task.repeatAdvanced, "repeat advancement flag"),
        sortOrder: sortOrder(task.sortOrder),
        ...times,
        subtasks: array(task.subtasks, "step collection", MAX_IMPORT_STEPS_PER_TASK).map((value) => {
          const step = record(value, "step");
          return {
            id: uniqueId(step.id, stepIds),
            title: string(step.title, "step title", MAX_SUBTASK_TITLE_LENGTH),
            isCompleted: flag(step.isCompleted, "step completion flag"),
            sortOrder: sortOrder(step.sortOrder),
            ...timestamps(step),
          };
        }),
      };
    });

    const settings = legacy && kind === "DEFAULT" && document.settings ? record(document.settings, "settings") : null;
    return {
      id, kind,
      name: string(list.name, "list name", MAX_LIST_NAME_LENGTH),
      themeColor: theme(settings?.tasksTheme ?? list.themeColor),
      backgroundImage: wallpaper(settings?.tasksBg ?? list.backgroundImage),
      sortOrder: sortOrder(list.sortOrder),
      ...timestamps(list),
      tasks,
    };
  });

  return { lists };
}

export type TodoArchive = ReturnType<typeof parseTodoArchive>;
