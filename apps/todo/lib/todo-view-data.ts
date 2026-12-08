import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { personalFlagWhere, personalMyDayWhere, projectPersonalTaskFlags, readableTaskWhere } from "@/lib/todo-access";
import { getMyDayDates, type PlannedGroup } from "@/lib/todo-day";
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
import type { Task, TaskPageRequest, TaskPageResult, TaskViewRequest, TaskViewResult } from "@/lib/types";

export function taskPersonalState(userId: string) {
  return {
    personalStates: {
      where: { userId },
      select: { isImportant: true, myDayDate: true },
      take: 1,
    },
  } as const;
}

export async function loadTodoLists(db: Prisma.TransactionClient, userId: string) {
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
    db.list.findMany({ where: { ownerId: userId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: listSelect }),
    db.list.findMany({ where: { kind: "CUSTOM", members: { some: { userId } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: listSelect }),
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

export async function loadTaskPage(
  db: Prisma.TransactionClient | PrismaClient,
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
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        },
        list: { select: { name: true } },
        ...taskPersonalState(userId),
      },
      orderBy,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      take,
    });

  const take = pageSize + 1;
  const readByImportance = async (tx: Prisma.TransactionClient) => {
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
  };

  const [totalCount, rows] = !completed && input.scope.kind !== "planned" && sort === "importance"
    ? await ("$transaction" in db
      ? db.$transaction(readByImportance, { isolationLevel: "RepeatableRead" })
      : readByImportance(db))
    : await Promise.all([db.task.count({ where }), readRows(db, where, take, cursorId)]);
  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  const items = page.map((task) => projectPersonalTaskFlags(task, userId, today));
  const plannedCounts = input.scope.kind === "planned" && !completed
    ? Object.fromEntries(await Promise.all(
        Object.entries(plannedDueFilters(timeZone, now)).map(async ([group, dueDate]) =>
          [group, await db.task.count({ where: { ...where, dueDate } })] as const),
      )) as Record<PlannedGroup, number>
    : undefined;

  return {
    items,
    totalCount,
    ...(plannedCounts ? { plannedCounts } : {}),
    nextCursor: hasMore ? encodeTaskCursor(items.at(-1)!.id) : null,
  };
}

export async function loadTodoTaskView(
  db: Prisma.TransactionClient | PrismaClient,
  userId: string,
  input: TaskViewRequest,
  defaultListId?: string,
  timeZone?: string,
  now = new Date(),
): Promise<TaskViewResult<Task>> {
  const common = {
    scope: input.scope,
    sort: input.sort,
    direction: input.direction,
    limit: input.limit,
  };
  const [active, completed] = await Promise.all([
    loadTaskPage(db, userId, { ...common, completed: false, cursor: input.activeCursor }, defaultListId, timeZone, now),
    loadTaskPage(db, userId, { ...common, completed: true, cursor: input.completedCursor }, defaultListId, timeZone, now),
  ]);
  return { active, completed };
}

export async function loadTodoSidebar(
  db: Prisma.TransactionClient,
  userId: string,
  defaultList: string | Promise<string>,
  timeZone: string,
  now = new Date(),
) {
  const visible = { title: { not: "" }, ...readableTaskWhere(userId) } satisfies Prisma.TaskWhereInput;
  const incomplete = { ...visible, isCompleted: false } satisfies Prisma.TaskWhereInput;
  // One parallel batch. The default list's count comes from the grouped counts,
  // so no query waits for the default list id.
  const [lists, defaultListId, myDay, important, importantAny, planned, plannedAny, completed, groupedListCounts] = await Promise.all([
    loadTodoLists(db, userId),
    defaultList,
    db.task.count({ where: { ...incomplete, ...personalMyDayWhere(userId, getMyDayDates(timeZone, now).today) } }),
    db.task.count({ where: { ...incomplete, ...personalFlagWhere(userId, "isImportant") } }),
    db.task.count({ where: { ...visible, ...personalFlagWhere(userId, "isImportant") } }),
    db.task.count({ where: { ...incomplete, dueDate: { not: null } } }),
    db.task.count({ where: { ...visible, dueDate: { not: null } } }),
    db.task.count({ where: { ...visible, isCompleted: true } }),
    db.task.groupBy({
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
