import type { Prisma } from "@/generated/prisma/client";
import {
  TASK_PAGE_SIZE,
  type SortDirection,
  type SortOption,
  type TaskPageScope,
} from "@/lib/types";
import { personalMyDayWhere, personalFlagWhere, readableTaskWhere } from "@/lib/todo-access";

import { getMyDayDates, getPlannedBoundaries, type PlannedGroup } from "./todo-day";

export const MAX_TASK_PAGE_SIZE = 100;

export function shouldShowTaskEmptyState(serverActiveTotal: number, visibleActiveCount: number) {
  return serverActiveTotal === 0 && visibleActiveCount === 0;
}

export function normalizeTaskPageSize(limit?: number) {
  if (!Number.isFinite(limit)) return TASK_PAGE_SIZE;
  return Math.min(MAX_TASK_PAGE_SIZE, Math.max(1, Math.trunc(limit!)));
}

export function normalizeTaskSort(sort: unknown, direction: unknown) {
  const normalizedSort: SortOption =
    sort === "alpha" || sort === "importance" || sort === "created" || sort === "due" || sort === "custom"
      ? sort
      : "created";
  const normalizedDirection: SortDirection = direction === "asc" || direction === "desc" ? direction : "desc";
  return { sort: normalizedSort, direction: normalizedDirection };
}

export function encodeTaskCursor(id: string) {
  return Buffer.from(JSON.stringify({ version: 1, id }), "utf8").toString("base64url");
}

export function decodeTaskCursor(cursor?: string | null) {
  if (!cursor) return null;
  if (cursor.length > 1_024) throw new Error("Invalid task cursor");

  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      version?: unknown;
      id?: unknown;
    };
    if (value.version !== 1 || typeof value.id !== "string" || !value.id) {
      throw new Error("Invalid task cursor");
    }
    return value.id;
  } catch {
    throw new Error("Invalid task cursor");
  }
}

export function buildTaskPageWhere(
  userId: string,
  scope: TaskPageScope,
  completed: boolean,
  defaultListId?: string,
  today = getMyDayDates("UTC").today,
): Prisma.TaskWhereInput {
  let viewWhere: Prisma.TaskWhereInput;
  switch (scope.kind) {
    case "my-day": viewWhere = personalMyDayWhere(userId, today); break;
    case "important": viewWhere = personalFlagWhere(userId, "isImportant"); break;
    case "planned": viewWhere = { dueDate: { not: null } }; break;
    case "list": viewWhere = { listId: scope.listId }; break;
    case "tasks": viewWhere = { listId: defaultListId ?? "__missing_default_list__" }; break;
    case "all":
    case "completed": viewWhere = {}; break;
    default: throw new Error("Invalid task scope");
  }

  return {
    ...readableTaskWhere(userId),
    title: { not: "" },
    isCompleted: completed,
    ...viewWhere,
  };
}

export function buildTaskPageOrderBy(
  sort: SortOption,
  direction: SortDirection,
  completed: boolean,
  scope?: TaskPageScope,
): Prisma.TaskOrderByWithRelationInput[] {
  if (scope?.kind === "completed") {
    return [{ completedAt: { sort: "desc", nulls: "last" } }, { id: "desc" }];
  }
  if (scope?.kind === "planned" && !completed) {
    return [{ dueDate: "asc" }, { id: "asc" }];
  }
  // Importance pages apply viewer-specific buckets before this tie-break order.
  if (completed || sort === "custom" || sort === "importance") {
    return [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }];
  }

  switch (sort) {
    case "alpha":
      return [{ title: direction }, { id: direction }];
    case "due":
      return [
        { dueDate: { sort: direction, nulls: "last" } },
        { createdAt: "asc" },
        { id: "asc" },
      ];
    case "created":
    default:
      return [{ createdAt: direction }, { id: direction }];
  }
}

export function plannedDueFilters(zone: unknown, now?: Date): Record<PlannedGroup, Prisma.DateTimeNullableFilter> {
  const { todayStart, tomorrowStart, afterTomorrow, nextWeek } = getPlannedBoundaries(zone, now);
  return {
    Overdue: { lt: todayStart },
    Today: { gte: todayStart, lt: tomorrowStart },
    Tomorrow: { gte: tomorrowStart, lt: afterTomorrow },
    "This week": { gte: afterTomorrow, lt: nextWeek },
    Later: { gte: afterTomorrow > nextWeek ? afterTomorrow : nextWeek },
  };
}

export function emptyTaskPage<T>() {
  return { items: [] as T[], totalCount: 0, nextCursor: null };
}
