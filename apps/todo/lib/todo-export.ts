import type { Prisma } from "../generated/prisma/client";
import { prisma } from "./prisma";
import { projectPersonalTaskFlags, readableListWhere } from "./todo-access";
import { TODO_ARCHIVE_FORMAT, TODO_ARCHIVE_LIMIT_MESSAGE, TODO_ARCHIVE_VERSION } from "./todo-archive";
import { getMyDayDates } from "./todo-day";
import { MAX_IMPORT_LISTS, MAX_IMPORT_STEPS_PER_TASK, MAX_IMPORT_TASKS } from "./todo-import";
import { MAX_IMPORT_BYTES } from "./todo-validation";

type ExportViewer = {
  id: string;
  timeZone: string;
  tasksTheme?: string | null;
  tasksBg?: string | null;
};

const PAGE_SIZE = 32;
const orderBy = [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] as const;
const listFields = {
  id: true,
  name: true,
  kind: true,
  themeColor: true,
  backgroundImage: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true } },
} satisfies Prisma.ListSelect;

export class TodoExportLimitError extends Error {
  constructor() {
    super(TODO_ARCHIVE_LIMIT_MESSAGE);
  }
}

async function* readTasks(tx: Prisma.TransactionClient, viewer: ExportViewer, listId: string) {
  const { today } = getMyDayDates(viewer.timeZone);
  let cursor: string | undefined;
  while (true) {
    const tasks = await tx.task.findMany({
      where: { listId, title: { not: "" } },
      orderBy: [...orderBy],
      take: PAGE_SIZE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: {
        id: true, title: true, notes: true, dueDate: true, recurrence: true, repeatAdvanced: true,
        reminderAt: true, reminderZone: true, reminderTime: true, reminderUserId: true,
        isCompleted: true, completedAt: true, isImportant: true, myDayDate: true, createdById: true,
        sortOrder: true, createdAt: true, updatedAt: true,
        personalStates: { where: { userId: viewer.id }, select: { isImportant: true, myDayDate: true }, take: 1 },
        subtasks: {
          orderBy: [...orderBy],
          take: MAX_IMPORT_STEPS_PER_TASK + 1,
          select: { id: true, title: true, isCompleted: true, sortOrder: true, createdAt: true, updatedAt: true },
        },
      },
    });
    for (const task of tasks) {
      if (task.subtasks.length > MAX_IMPORT_STEPS_PER_TASK) throw new TodoExportLimitError();
      const { createdById, reminderUserId, reminderAt, reminderZone, reminderTime, ...portable } = projectPersonalTaskFlags(task, viewer.id, today);
      void createdById;
      yield {
        ...portable,
        reminder: reminderUserId === viewer.id && reminderAt && reminderZone && reminderTime
          ? { at: reminderAt, timeZone: reminderZone, time: reminderTime }
          : null,
      };
    }
    if (tasks.length < PAGE_SIZE) return;
    cursor = tasks[tasks.length - 1].id;
  }
}

export type ExportTask = ReturnType<typeof readTasks> extends AsyncGenerator<infer Task> ? Task : never;

class ExportBuffer {
  private chunks: string[] = [];
  private bytes = 0;

  append(chunk: string) {
    this.bytes += Buffer.byteLength(chunk);
    if (this.bytes > MAX_IMPORT_BYTES) throw new TodoExportLimitError();
    this.chunks.push(chunk);
  }

  toString() {
    return this.chunks.join("");
  }
}

async function appendSharedPersonalStates(tx: Prisma.TransactionClient, viewer: ExportViewer, body: ExportBuffer) {
  body.append('],"sharedPersonalStates":[');
  let cursor: string | undefined;
  let first = true;
  while (true) {
    const states = await tx.taskPersonalState.findMany({
      where: {
        userId: viewer.id,
        task: { list: { ownerId: { not: viewer.id }, kind: "CUSTOM", members: { some: { userId: viewer.id } } } },
      },
      orderBy: { taskId: "asc" },
      take: PAGE_SIZE,
      ...(cursor && { cursor: { taskId_userId: { taskId: cursor, userId: viewer.id } }, skip: 1 }),
      select: {
        taskId: true, isImportant: true, myDayDate: true, updatedAt: true,
        task: { select: { listId: true } },
      },
    });
    for (const { task, myDayDate, ...state } of states) {
      if (!first) body.append(",");
      body.append(JSON.stringify({ ...state, listId: task.listId, myDayDate: myDayDate?.toISOString().slice(0, 10) ?? null }));
      first = false;
    }
    if (states.length < PAGE_SIZE) return;
    cursor = states[states.length - 1].taskId;
  }
}

// Read a consistent snapshot in pages. Cap the serialized response at the
// restore limit so a successful download can always fit through import.
export function createTodoExport(viewer: ExportViewer, exportedAt = new Date()) {
  return prisma.$transaction(async (tx) => {
    const body = new ExportBuffer();
    const header = JSON.stringify({ format: TODO_ARCHIVE_FORMAT, version: TODO_ARCHIVE_VERSION, exportedAt });
    body.append(header.slice(0, -1) + ',"lists":[');
    let listCount = 0;
    let taskCount = 0;
    let cursor: string | undefined;
    while (true) {
      const lists = await tx.list.findMany({
        where: { ownerId: viewer.id },
        orderBy: [...orderBy],
        take: PAGE_SIZE,
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
        select: listFields,
      });
      for (const { _count, ...list } of lists) {
        if (listCount++ > 0) body.append(",");
        if (listCount > MAX_IMPORT_LISTS) throw new TodoExportLimitError();
        const metadata = JSON.stringify({
          ...list,
          ...(list.kind === "DEFAULT" && {
            themeColor: viewer.tasksTheme ?? list.themeColor,
            backgroundImage: viewer.tasksBg ?? list.backgroundImage,
          }),
          membership: { editorCount: _count.members },
        });
        body.append(metadata.slice(0, -1) + ',"tasks":[');
        let first = true;
        for await (const task of readTasks(tx, viewer, list.id)) {
          if (++taskCount > MAX_IMPORT_TASKS) throw new TodoExportLimitError();
          if (!first) body.append(",");
          body.append(JSON.stringify(task));
          first = false;
        }
        body.append("]}");
      }
      if (lists.length < PAGE_SIZE) break;
      cursor = lists[lists.length - 1].id;
    }
    await appendSharedPersonalStates(tx, viewer, body);
    body.append("]}");
    return body.toString();
  }, { isolationLevel: "RepeatableRead", timeout: 60_000 });
}

export function readTodoListExport(viewer: ExportViewer, listId: string) {
  return prisma.$transaction(async (tx) => {
    const list = await tx.list.findFirst({
      where: { id: listId, ...readableListWhere(viewer.id) },
      select: { id: true, name: true },
    });
    if (!list) return null;
    const tasks: ExportTask[] = [];
    let bytes = 0;
    for await (const task of readTasks(tx, viewer, list.id)) {
      bytes += Buffer.byteLength(JSON.stringify(task));
      if (bytes > MAX_IMPORT_BYTES || tasks.length >= MAX_IMPORT_TASKS) throw new TodoExportLimitError();
      tasks.push(task);
    }
    return { name: list.name, tasks };
  }, { isolationLevel: "RepeatableRead", timeout: 60_000 });
}
