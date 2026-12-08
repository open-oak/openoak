import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { MAX_IMPORT_BYTES } from "@/lib/todo-validation";

const current = vi.hoisted(() => ({ userId: "archive-source", db: null as PrismaClient | null }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return current.db; } }));
vi.mock("@/lib/auth", () => ({
  ensureTodoProfile: async () => ({ id: current.userId, timeZone: "UTC", tasksTheme: "green" }),
}));
vi.mock("@/lib/auth-server", () => ({
  auth: { api: { getSession: async () => ({ user: { id: current.userId } }) } },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;
const schema = `todo_restore_${randomUUID().replaceAll("-", "")}`;
const origin = "http://localhost:3000";
const sourceId = "archive-source";
const editorId = "archive-editor";
const recipientId = "archive-recipient";
const plan = new Date("2026-07-18T00:00:00.000Z");
const due = new Date("2026-08-03T12:00:00.000Z");
const finished = new Date("2026-07-17T15:22:11.000Z");
const created = new Date("2026-06-05T13:09:10.000Z");
const reminder = new Date("2026-08-03T07:00:00.000Z");
const birthday = { frequency: "yearly", interval: 1, dayOfMonth: 3, timeZone: "Europe/Amsterdam" };

let source: PrismaClient;
let target: PrismaClient;

describe.runIf(Boolean(databaseUrl))("OpenTodo restore across standalone databases", () => {
  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    url.searchParams.set("schema", schema);
    execFileSync("npm", ["run", "migrate:deploy"], {
      env: { ...process.env, TODO_DIRECT_URL: url.href, TODO_DATABASE_URL: url.href },
      stdio: "pipe",
    });
    source = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }, { schema: process.env.TODO_DATABASE_SCHEMA }) });
    target = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }, { schema }) });
  }, 30_000);

  afterAll(async () => {
    await source?.todoProfile.deleteMany({ where: { id: { in: [sourceId, editorId] } } });
    await source?.$disconnect();
    await target?.$disconnect();
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    try {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  });

  it("round-trips an owned archive, drops memberships and skips concurrent retries", async () => {
    current.db = source;
    current.userId = sourceId;
    await source.todoProfile.createMany({ data: [{ id: sourceId }, { id: editorId, email: "private@example.test" }] });
    await source.list.create({ data: { id: "archive-default", ownerId: sourceId, kind: "DEFAULT", name: "Tasks" } });
    await source.list.create({ data: {
      id: "archive-shared", ownerId: sourceId, name: "Shared plans", sortOrder: 3,
      themeColor: "coral", backgroundImage: "url('/2.webp') center/cover no-repeat::50",
      inviteEnabled: true, inviteNonce: "sensitive-invite", members: { create: { userId: editorId } },
    } });
    await source.list.create({ data: {
      id: "archive-joined", ownerId: editorId, name: "Someone else's list", members: { create: { userId: sourceId } },
    } });
    await source.list.create({ data: { id: "archive-empty", ownerId: sourceId, name: "Empty list", sortOrder: 4 } });
    await source.task.create({ data: {
      id: "archive-recurring", listId: "archive-shared", createdById: editorId, title: "Annual plans",
      notes: "Bring an umbrella.\nMeet at noon.", dueDate: due, recurrence: birthday, repeatAdvanced: true,
      reminderAt: reminder, reminderZone: "Europe/Amsterdam", reminderTime: "09:00", reminderUserId: sourceId,
      completedAt: finished, isCompleted: true, sortOrder: 8, createdAt: created, updatedAt: finished,
      personalStates: { create: [
        { userId: sourceId, isImportant: true, myDayDate: plan },
        { userId: editorId, isImportant: false, myDayDate: new Date("2026-08-20T00:00:00.000Z") },
      ] },
      subtasks: { create: [{ id: "archive-step", title: "Send an invite", isCompleted: true, sortOrder: 2, createdAt: created, updatedAt: finished }] },
    } });
    await source.task.create({ data: {
      id: "archive-foreign", listId: "archive-joined", createdById: editorId, title: "Foreign task",
      personalStates: { create: { userId: sourceId, isImportant: true } },
    } });
    await source.task.createMany({ data: Array.from({ length: 34 }, (_, index) => ({
      id: `archive-page-${index}`, listId: "archive-default", createdById: sourceId, title: "Same title",
      createdAt: created, sortOrder: index,
    })) });

    const { GET } = await import("@/app/api/export/route");
    const { GET: exportList } = await import("@/app/api/export/list/[listId]/route");
    const { POST } = await import("@/app/api/import/route");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="opentodo-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const raw = await response.text();
    const archive = JSON.parse(raw);
    expect(archive).toMatchObject({
      format: "opentodo", version: 1,
      lists: [
        { id: "archive-default", themeColor: "green" },
        { id: "archive-shared", membership: { editorCount: 1 }, tasks: [{ isImportant: true, myDayDate: "2026-07-18" }] },
        { id: "archive-empty", tasks: [] },
      ],
      sharedPersonalStates: [{ taskId: "archive-foreign", listId: "archive-joined", isImportant: true }],
    });
    for (const secret of ["private@example.test", editorId, "sensitive-invite", "2026-08-20", "Foreign task", "Someone else's list"]) {
      expect(raw).not.toContain(secret);
    }
    expect(archive.lists[0].tasks).toHaveLength(34);
    expect(archive.lists[1].tasks[0].reminder).toEqual({ at: reminder.toISOString(), timeZone: "Europe/Amsterdam", time: "09:00" });

    // Per-list exports follow the same live read access as opening a list.
    current.userId = editorId;
    const listRequest = new Request(`${origin}/api/export/list/archive-shared?format=csv`);
    const listParams = { params: Promise.resolve({ listId: "archive-shared" }) };
    expect(await (await exportList(listRequest, listParams)).text()).toContain("Annual plans");
    await source.listMember.delete({ where: { listId_userId: { listId: "archive-shared", userId: editorId } } });
    expect((await exportList(listRequest, listParams)).status).toBe(404);

    current.db = target;
    current.userId = recipientId;
    const request = (preview: boolean, content = raw, site = origin) => new NextRequest(
      `${origin}/api/import?format=opentodo&preview=${preview}`,
      { method: "POST", headers: { origin: site, host: "localhost:3000", "content-type": "application/json" }, body: content },
    );
    expect((await POST(request(false, raw, "https://example.test"))).status).toBe(403);
    expect((await POST(request(false, " ".repeat(MAX_IMPORT_BYTES + 1)))).status).toBe(413);
    const preview = await POST(request(true));
    expect(preview.status).toBe(200);
    const { summary } = await preview.json();
    expect(summary).toMatchObject({ nativeRestore: true, listsCreated: 2, listsUpdated: 1, tasksImported: 35, stepsImported: 1 });
    expect(await target.list.count()).toBe(0);
    await target.todoProfile.create({ data: { id: recipientId, ownedLists: { create: { kind: "DEFAULT", name: "Tasks" } } } });

    const receipts = await Promise.all([POST(request(false)), POST(request(false))]);
    expect(receipts.map(({ status }) => status)).toEqual([200, 200]);
    const summaries = await Promise.all(receipts.map(async (receipt) => (await receipt.json()).summary));
    expect(summaries).toContainEqual(summary);
    expect(summaries).toContainEqual(expect.objectContaining({ listsCreated: 0, tasksImported: 0, tasksSkipped: 35 }));

    expect(await target.list.count()).toBe(3);
    expect(await target.task.count()).toBe(35);
    expect(await target.subtask.count()).toBe(1);
    expect(await target.listMember.count()).toBe(0);
    expect(await target.todoProfile.findUniqueOrThrow({ where: { id: recipientId } })).toMatchObject({ tasksTheme: "green" });
    const restoredList = await target.list.findFirstOrThrow({
      where: { name: "Shared plans" }, include: { tasks: { include: { subtasks: true } } },
    });
    expect(restoredList).toMatchObject({
      ownerId: recipientId, themeColor: "coral", backgroundImage: "url('/2.webp') center/cover no-repeat::50",
      sortOrder: 3, inviteEnabled: false, inviteNonce: null,
      tasks: [{
        createdById: recipientId, title: "Annual plans", notes: "Bring an umbrella.\nMeet at noon.", dueDate: due,
        completedAt: finished, isCompleted: true, isImportant: true, myDayDate: plan, sortOrder: 8,
        recurrence: birthday, repeatAdvanced: true, createdAt: created, updatedAt: finished,
        reminderAt: reminder, reminderZone: "Europe/Amsterdam", reminderTime: "09:00", reminderUserId: recipientId,
        subtasks: [{ title: "Send an invite", isCompleted: true, sortOrder: 2, createdAt: created, updatedAt: finished }],
      }],
    });
    expect(restoredList.id).not.toBe("archive-shared");

    // Retrying leaves the user's edits in place.
    await target.task.update({ where: { id: restoredList.tasks[0].id }, data: { title: "Updated after restore" } });
    await POST(request(false));
    expect(await target.task.count({ where: { title: "Updated after restore" } })).toBe(1);

    current.db = source;
    current.userId = sourceId;
    await source.task.createMany({ data: Array.from({ length: 420 }, (_, index) => ({
      id: `over-limit-${index}`, listId: "archive-default", createdById: sourceId, title: "Large export",
      notes: "a".repeat(10_000),
    })) });
    const oversized = await GET();
    expect(oversized.status).toBe(413);
    expect(oversized.headers.has("content-disposition")).toBe(false);
  }, 30_000);
});
