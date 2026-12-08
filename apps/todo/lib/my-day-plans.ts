import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { personalMyDayWhere, readableTaskWhere } from "@/lib/todo-access";
import { getMyDayDates, getPlannedBoundaries } from "@/lib/todo-day";
import { decodeTaskCursor, encodeTaskCursor, plannedDueFilters } from "@/lib/task-pagination";

export type MyDaySection = "earlier" | "tomorrow" | "suggestions";

interface MyDayPage {
  items: Array<{ id: string; title: string; list: { name: string }; reason: string | null }>;
  nextCursor: string | null;
}

const planItem = { id: true, title: true, list: { select: { name: true } } } as const;

export async function readMyDaySection(userId: string, zone: string, section: MyDaySection, cursor?: string, now = new Date()): Promise<MyDayPage> {
  const { today, tomorrow } = getMyDayDates(zone, now);
  const visible = { ...readableTaskWhere(userId), title: { not: "" }, isCompleted: false } satisfies Prisma.TaskWhereInput;
  if (section === "suggestions") {
    const due = plannedDueFilters(zone, now);
    const { afterTomorrow, recentStart } = getPlannedBoundaries(zone, now);
    const groups = [
      { reason: "Overdue", filter: { dueDate: due.Overdue } },
      { reason: "Due today", filter: { dueDate: due.Today } },
      { reason: "Due tomorrow", filter: { dueDate: due.Tomorrow } },
      { reason: "Recently added", filter: {
        createdAt: { gte: recentStart },
        OR: [{ dueDate: null }, { dueDate: { gte: afterTomorrow } }],
      } },
    ] satisfies Array<{ reason: string; filter: Prisma.TaskWhereInput }>;
    const candidates = { ...visible, NOT: personalMyDayWhere(userId, { not: null }) };
    const results = await Promise.all(groups.map(async ({ reason, filter }) => {
      const rows = await prisma.task.findMany({
        where: { AND: [candidates, filter] },
        orderBy: reason === "Recently added"
          ? [{ createdAt: "desc" }, { id: "desc" }]
          : [{ dueDate: "asc" }, { id: "asc" }],
        take: 5,
        select: planItem,
      });
      return rows.map((row) => ({ ...row, reason }));
    }));
    return { items: results.flat(), nextCursor: null };
  }

  const cursorId = decodeTaskCursor(cursor);
  const pageSize = 20;
  const rows = await prisma.task.findMany({
    where: { ...visible, ...personalMyDayWhere(userId, section === "earlier" ? { lt: today } : tomorrow) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    take: pageSize + 1,
    select: planItem,
  });
  const items = rows.slice(0, pageSize);
  return {
    items: items.map((item) => ({ ...item, reason: null })),
    nextCursor: rows.length > pageSize ? encodeTaskCursor(items.at(-1)!.id) : null,
  };
}
