import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { postgresConnectionConfig } from "@/lib/postgres-connection";
import { qualifiedTableName } from "@/lib/postgres-identifiers";
import { encodeTaskCursor } from "@/lib/task-pagination";

const { session, requestZone } = vi.hoisted(() => ({
  session: { user: { id: "owner", name: "Owner", email: "owner@example.test" } },
  requestZone: { value: undefined as string | undefined },
}));
vi.mock("@/lib/auth-server", () => ({ auth: { api: { getSession: async () => session } } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => requestZone.value ? { value: requestZone.value } : undefined }),
}));

let prisma: typeof import("@/lib/prisma").prisma;
let GET: typeof import("@/app/api/sync/route").GET;
let actions: typeof import("@/app/actions");
let sharing: typeof import("@/lib/todo-sharing-service");
let loadSidebar: typeof import("@/lib/todo-view-data").loadTodoSidebar;
let sidebar: MockInstance<typeof loadSidebar>;
let taskView: MockInstance<typeof import("@/lib/todo-view-data").loadTodoTaskView>;

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;
const integration = describe.runIf(Boolean(databaseUrl));
const owner = { id: "owner", name: "Owner", email: "owner@example.test" };
const editor = { id: "editor", name: "Editor", email: "editor@example.test" };

function poll(etag?: string, params = "scope=list&listId=shared&sort=created&direction=desc") {
  return GET(new NextRequest(`http://localhost/api/sync?${params}`, {
    headers: etag ? { "If-None-Match": etag } : {},
  }));
}

async function validator(previous?: string) {
  const response = await poll(previous);
  expect(response.status).toBe(200);
  const etag = response.headers.get("etag")!;
  expect(etag).toBeTruthy();
  expect(etag).not.toBe(previous);
  return etag;
}

integration("Conditional Todo sync against migrated PostgreSQL", () => {
  beforeAll(async () => {
    ({ prisma } = await import("@/lib/prisma"));
    const view = await import("@/lib/todo-view-data");
    loadSidebar = view.loadTodoSidebar;
    sidebar = vi.spyOn(view, "loadTodoSidebar");
    taskView = vi.spyOn(view, "loadTodoTaskView");
    ({ GET } = await import("@/app/api/sync/route"));
    actions = await import("@/app/actions");
    sharing = await import("@/lib/todo-sharing-service");
  });

  beforeEach(async () => {
    session.user = owner;
    requestZone.value = undefined;
    sidebar.mockClear();
    taskView.mockClear();
    await prisma.todoProfile.deleteMany();
    await prisma.todoProfile.createMany({
      data: [owner, editor].map(({ id, name, email }) => ({ id, displayName: name, email })),
    });
    await prisma.list.createMany({ data: [
      { id: "owner-default", name: "Tasks", kind: "DEFAULT", ownerId: owner.id },
      { id: "editor-default", name: "Tasks", kind: "DEFAULT", ownerId: editor.id },
      { id: "shared", name: "Project", kind: "CUSTOM", ownerId: owner.id },
    ] });
  });

  afterEach(() => vi.useRealTimers());

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.todoProfile.deleteMany();
    await prisma.$disconnect();
  });

  it("returns 304 without either payload builder and binds validators to the request", async () => {
    const etag = await validator();
    expect(sidebar).toHaveBeenCalledTimes(1);
    expect(taskView).toHaveBeenCalledTimes(1);
    const unchanged = await poll(etag);
    expect(unchanged.status).toBe(304);
    expect(unchanged.headers.get("etag")).toBe(etag);
    expect(await unchanged.text()).toBe("");
    expect(sidebar).toHaveBeenCalledTimes(1);
    expect(taskView).toHaveBeenCalledTimes(1);

    expect((await poll(etag, "scope=list&listId=shared&sort=alpha&direction=desc")).status).toBe(200);
    expect((await poll(etag, "scope=list&listId=shared&sort=created&direction=desc&calendarKey=UTC%3A2026-12-08")).status).toBe(200);
    session.user = editor;
    expect((await poll(etag)).status).toBe(200);
  });

  it("invalidates after task, step, list, trash, restore and settings changes", async () => {
    let etag = await validator();
    const changes = [
      () => prisma.task.create({ data: { id: "task", title: "First", listId: "shared", createdById: owner.id } }),
      // Explicitly preserve the timestamp. A same-millisecond edit must still invalidate.
      async () => {
        const { updatedAt } = await prisma.task.findUniqueOrThrow({ where: { id: "task" } });
        await prisma.task.update({ where: { id: "task" }, data: { title: "Edited", updatedAt } });
      },
      () => actions.toggleTask("task", true),
      () => prisma.subtask.create({ data: { id: "step", taskId: "task", title: "Checklist step" } }),
      () => prisma.subtask.update({ where: { id: "step" }, data: { isCompleted: true } }),
      () => prisma.subtask.delete({ where: { id: "step" } }),
      () => actions.moveTaskToList("task", "owner-default"),
      () => actions.moveTaskToList("task", "shared"),
      () => actions.deleteTask("task"),
      async () => {
        const trash = await prisma.taskTrash.findUniqueOrThrow({ where: { taskId: "task" } });
        await actions.restoreDeletedTask(trash.id);
      },
      () => prisma.list.update({ where: { id: "shared" }, data: { name: "Renamed" } }),
      () => actions.updateTheme("#e53e3e", undefined, "my-day"),
      () => prisma.list.delete({ where: { id: "shared" } }),
    ];
    for (const change of changes) {
      await change();
      etag = await validator(etag);
    }
  });

  it("uses the current profile and default list after first-visit bootstrap", async () => {
    await prisma.todoProfile.delete({ where: { id: owner.id } });
    const first = await poll();
    expect(first.status).toBe(200);
    const { defaultListId, lists } = await first.json();
    expect(lists.map(({ id }: { id: string }) => id)).toEqual([defaultListId]);

    const migrated = await poll(first.headers.get("etag")!);
    expect(migrated.status).toBe(200);
    expect((await poll(migrated.headers.get("etag")!)).status).toBe(304);
  });

  it("invalidates after a My Day date change, a reminder change, a repeat advance and a smart-list setting", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    await prisma.task.create({
      data: {
        id: "repeat",
        title: "Daily task",
        listId: "shared",
        createdById: owner.id,
        dueDate: new Date("2026-12-08T12:00:00Z"),
        recurrence: { frequency: "daily", interval: 1, timeZone: "UTC" },
      },
    });
    const initial = await validator();
    expect(await actions.updateMyDayPlan("repeat", "today")).toBeUndefined();
    const plannedToday = await validator(initial);
    expect(await actions.updateMyDayPlan("repeat", "tomorrow")).toBeUndefined();
    const movedPlan = await poll(plannedToday);
    expect(movedPlan.status).toBe(200);
    expect((await movedPlan.json()).active.items[0].myDayDate).toBe("2026-12-09");

    const reminder = await actions.setTaskReminder("repeat", { day: "2026-12-08", time: "11:00", zone: "UTC" });
    expect(reminder).toMatchObject({ reminder: { reminderAt: new Date("2026-12-08T11:00:00Z") } });
    const reminded = await poll(movedPlan.headers.get("etag")!);
    expect(reminded.status).toBe(200);
    expect((await reminded.json()).active.items[0].reminderAt).toBe("2026-12-08T11:00:00.000Z");

    await actions.toggleTask("repeat", true);
    const advanced = await poll(reminded.headers.get("etag")!);
    expect(advanced.status).toBe(200);
    const { active, completed } = await advanced.json();
    expect(completed.items[0]).toMatchObject({ id: "repeat", repeatAdvanced: true });
    expect(active.items[0]).toMatchObject({
      dueDate: "2026-12-09T12:00:00.000Z",
      reminderAt: "2026-12-09T11:00:00.000Z",
    });

    await actions.setSmartListVisibility("all", true);
    await validator(advanced.headers.get("etag")!);
  });

  it("invalidates at the viewer's midnight and when the device time zone changes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T22:59:00Z"));
    requestZone.value = "Europe%2FAmsterdam";
    await prisma.task.create({
      data: {
        id: "task", title: "Tomorrow", listId: "shared", createdById: owner.id,
        dueDate: new Date("2026-12-09T11:00:00Z"),
        myDayDate: new Date("2026-12-09"),
      },
    });
    const params = "scope=planned&sort=due&direction=asc";
    const before = await poll(undefined, params);
    expect(before.status).toBe(200);
    const beforePayload = await before.json();
    expect(beforePayload.active.plannedCounts.Tomorrow).toBe(1);
    expect(beforePayload.counts.myDay).toBe(0);
    expect((await poll(before.headers.get("etag")!, params)).status).toBe(304);

    vi.setSystemTime(new Date("2026-12-08T23:00:00Z"));
    const after = await poll(before.headers.get("etag")!, params);
    expect(after.status).toBe(200);
    const afterPayload = await after.json();
    expect(afterPayload.active.plannedCounts.Today).toBe(1);
    expect(afterPayload.counts.myDay).toBe(1);

    requestZone.value = "UTC";
    const inUtc = await poll(after.headers.get("etag")!, params);
    expect(inUtc.status).toBe(200);
    expect((await inUtc.json()).counts.myDay).toBe(0);
  });

  it("tracks shares, owner display and the reader's flags without exposing private edits", async () => {
    await prisma.task.create({ data: { id: "task", title: "First", listId: "shared", createdById: owner.id } });
    let ownerEtag = await validator();
    session.user = editor;
    let editorEtag = await validator();

    const enabled = await sharing.configureListInviteForOwner("shared", owner.id, "enable");
    session.user = owner;
    ownerEtag = await validator(ownerEtag);
    await sharing.acceptTodoInviteClaimsForUser({ nonce: enabled!.inviteNonce! }, editor.id);
    ownerEtag = await validator(ownerEtag);
    session.user = editor;
    editorEtag = await validator(editorEtag);

    await prisma.taskPersonalState.create({ data: { taskId: "task", userId: editor.id, isImportant: true } });
    editorEtag = await validator(editorEtag);
    await prisma.taskPersonalState.update({
      where: { taskId_userId: { taskId: "task", userId: editor.id } },
      data: { isMyDay: true },
    });
    editorEtag = await validator(editorEtag);
    session.user = owner;
    expect((await poll(ownerEtag)).status).toBe(304);
    await sharing.configureListInviteForOwner("shared", owner.id, "disable");
    await validator(ownerEtag);
    session.user = editor;
    editorEtag = await validator(editorEtag);
    await prisma.todoProfile.update({ where: { id: owner.id }, data: { displayName: "New name" } });
    editorEtag = await validator(editorEtag);

    await sharing.removeListMemberForOwner("shared", owner.id, editor.id);
    const afterRemoval = await poll(editorEtag);
    expect(afterRemoval.status).toBe(200);
    const payload = await afterRemoval.json();
    expect(payload.lists.map(({ id }: { id: string }) => id)).toEqual(["editor-default"]);
    expect(payload.active.items).toEqual([]);

    await prisma.task.update({ where: { id: "task" }, data: { title: "Now private" } });
    expect((await poll(afterRemoval.headers.get("etag")!)).status).toBe(304);
  });

  it("pairs the changed response with the fingerprint from the same snapshot", async () => {
    await prisma.task.create({ data: { id: "task", title: "Before", listId: "shared", createdById: owner.id } });
    sidebar.mockImplementationOnce(async (...args) => {
      await prisma.task.update({ where: { id: "task" }, data: { title: "After" } });
      return loadSidebar(...args);
    });
    const before = await poll();
    expect((await before.json()).active.items[0].title).toBe("Before");

    const after = await poll(before.headers.get("etag")!);
    expect(after.status).toBe(200);
    expect((await after.json()).active.items[0].title).toBe("After");
  });

  it("uses the payload validator for a cursor outside the readable task set", async () => {
    await prisma.task.create({ data: { id: "private", title: "Private", listId: "editor-default", createdById: editor.id } });
    const params = `scope=list&listId=shared&sort=created&direction=desc&activeCursor=${encodeTaskCursor("private")}`;
    const initial = await poll(undefined, params);
    expect(initial.status).toBe(200);
    expect((await poll(initial.headers.get("etag")!, params)).status).toBe(304);
    expect(sidebar).toHaveBeenCalledTimes(2);
  });

  it("uses the payload validator before the version migration is applied", async () => {
    const { Prisma } = await import("@/generated/prisma/client");
    const schema = process.env.TODO_DATABASE_SCHEMA || process.env.DATABASE_SCHEMA || "public";
    const task = Prisma.raw(qualifiedTableName(schema, "Task"));
    const etag = await validator();
    await prisma.$executeRaw`ALTER TABLE ${task} RENAME COLUMN "syncRevision" TO "syncRevisionProbe"`;
    try {
      // The first request tests a missing column inside the snapshot
      // transaction. The second tests the same error on the conditional path.
      const initial = await poll();
      expect(initial.status).toBe(200);
      const fallbackEtag = initial.headers.get("etag")!;
      expect(fallbackEtag).not.toBe(etag);
      expect((await poll(fallbackEtag)).status).toBe(304);
    } finally {
      await prisma.$executeRaw`ALTER TABLE ${task} RENAME COLUMN "syncRevisionProbe" TO "syncRevision"`;
    }
  });
});

it.runIf(Boolean(databaseUrl))("leaves existing rows intact and assigns new revision tokens on writes", async () => {
  const client = new pg.Client(postgresConnectionConfig(databaseUrl!));
  const schema = `todo_sync_migration_${randomUUID().replaceAll("-", "")}`;
  const tables = ["TodoProfile", "List", "Task", "Subtask", "TaskPersonalState"];
  const migration = await readFile(new URL(
    "../prisma/migrations/20261208150000_todo_sync_revision/migration.sql", import.meta.url,
  ), "utf8");

  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";`);
    for (const table of tables) {
      await client.query(`CREATE TABLE "${table}" (id TEXT PRIMARY KEY); INSERT INTO "${table}" VALUES ('existing');`);
    }
    await client.query(migration);

    for (const table of tables) {
      const existing = await client.query(`SELECT "syncRevision" FROM "${table}" WHERE id = 'existing'`);
      expect(existing.rows).toEqual([{ syncRevision: null }]);
      const updated = await client.query(`UPDATE "${table}" SET id = id WHERE id = 'existing' RETURNING "syncRevision"`);
      const inserted = await client.query(`INSERT INTO "${table}" VALUES ('new') RETURNING "syncRevision"`);
      const updatedAgain = await client.query(`UPDATE "${table}" SET id = id WHERE id = 'existing' RETURNING "syncRevision"`);
      const tokens = [updated, inserted, updatedAgain].map((result) => result.rows[0].syncRevision);
      expect(tokens.every(Boolean)).toBe(true);
      expect(new Set(tokens).size).toBe(3);
    }
  } finally {
    try {
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.end();
    }
  }
});
