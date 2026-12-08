import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";

const activeUser = vi.hoisted(() => ({ id: "owner" }));

vi.mock("@/lib/auth", () => ({
  ensureTodoProfile: async () => ({ id: activeUser.id }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let prisma: (typeof import("@/lib/prisma"))["prisma"];
let getTaskPage: (typeof import("@/app/actions"))["getTaskPage"];
let searchTasks: (typeof import("@/app/actions"))["searchTasks"];
let bulkCompleteTasks: (typeof import("@/app/actions"))["bulkCompleteTasks"];
let bulkUncompleteTasks: (typeof import("@/app/actions"))["bulkUncompleteTasks"];
let todoCreateTask: (typeof import("@/lib/mcp"))["todoCreateTask"];
let todoUpdateTask: (typeof import("@/lib/mcp"))["todoUpdateTask"];
let moveTaskToTrash: (typeof import("@/lib/task-recovery"))["moveTaskToTrash"];
let restoreTrashedTask: (typeof import("@/lib/task-recovery"))["restoreTrashedTask"];
let bulkCopyTasksToList: (typeof import("@/app/actions"))["bulkCopyTasksToList"];
let bulkMoveTasksToList: (typeof import("@/app/actions"))["bulkMoveTasksToList"];
let moveTaskToList: (typeof import("@/app/actions"))["moveTaskToList"];
let setDueDate: (typeof import("@/app/actions"))["setDueDate"];
let toggleImportant: (typeof import("@/app/actions"))["toggleImportant"];
let toggleMyDay: (typeof import("@/app/actions"))["toggleMyDay"];
let toggleTask: (typeof import("@/app/actions"))["toggleTask"];
let acceptTodoInviteClaimsForUser: (typeof import("@/lib/todo-sharing-service"))["acceptTodoInviteClaimsForUser"];
let configureListInviteForOwner: (typeof import("@/lib/todo-sharing-service"))["configureListInviteForOwner"];
let leaveTodoList: (typeof import("@/lib/todo-sharing-service"))["leaveTodoList"];
let removeListMemberForOwner: (typeof import("@/lib/todo-sharing-service"))["removeListMemberForOwner"];
let editableListWhere: (typeof import("@/lib/todo-access"))["editableListWhere"];
let projectPersonalTaskFlags: (typeof import("@/lib/todo-access"))["projectPersonalTaskFlags"];
let readableListWhere: (typeof import("@/lib/todo-access"))["readableListWhere"];
let readableTaskWhere: (typeof import("@/lib/todo-access"))["readableTaskWhere"];

const integration = describe.runIf(Boolean(process.env.TODO_INTEGRATION_DATABASE_URL));

async function seed() {
  await prisma.todoProfile.createMany({
    data: [
      { id: "owner", displayName: "Owner", email: "owner@example.test" },
      { id: "editor", displayName: "Editor", email: "editor@example.test" },
      { id: "outsider", displayName: "Outsider", email: "outsider@example.test" },
    ],
  });
  const defaultList = await prisma.list.create({ data: { id: "default", name: "Tasks", ownerId: "owner", kind: "DEFAULT" } });
  const customList = await prisma.list.create({ data: { id: "custom", name: "Project", ownerId: "owner", kind: "CUSTOM" } });
  return { defaultList, customList };
}

integration("Todo sharing service against migrated Postgres", () => {
  beforeAll(async () => {
    ({ prisma } = await import("@/lib/prisma"));
    const actions = await import("@/app/actions");
    ({ getTaskPage, searchTasks, bulkCompleteTasks, bulkUncompleteTasks } = actions);
    ({ todoCreateTask, todoUpdateTask } = await import("@/lib/mcp"));
    ({ moveTaskToTrash, restoreTrashedTask } = await import("@/lib/task-recovery"));
    bulkCopyTasksToList = actions.bulkCopyTasksToList;
    bulkMoveTasksToList = actions.bulkMoveTasksToList;
    moveTaskToList = actions.moveTaskToList;
    setDueDate = actions.setDueDate;
    toggleImportant = actions.toggleImportant;
    toggleMyDay = actions.toggleMyDay;
    toggleTask = actions.toggleTask;
    const sharing = await import("@/lib/todo-sharing-service");
    acceptTodoInviteClaimsForUser = sharing.acceptTodoInviteClaimsForUser;
    configureListInviteForOwner = sharing.configureListInviteForOwner;
    leaveTodoList = sharing.leaveTodoList;
    removeListMemberForOwner = sharing.removeListMemberForOwner;
    const access = await import("@/lib/todo-access");
    editableListWhere = access.editableListWhere;
    projectPersonalTaskFlags = access.projectPersonalTaskFlags;
    readableListWhere = access.readableListWhere;
    readableTaskWhere = access.readableTaskWhere;
  });

  beforeEach(async () => {
    activeUser.id = "owner";
    await prisma.todoProfile.deleteMany();
  });

  afterAll(async () => {
    await prisma.todoProfile.deleteMany();
    await prisma.$disconnect();
  });

  it("saves both appearance fields for a shared list editor and rejects edits after revocation", async () => {
    const { customList } = await seed();
    const { updateAppearance } = await import("@/app/appearance-actions");
    await prisma.listMember.create({ data: { listId: customList.id, userId: "editor" } });
    activeUser.id = "editor";
    const target = { listId: customList.id };
    const appearance = {
      themeColor: "purple",
      backgroundImage: "url('/1.webp') center/cover no-repeat",
    };

    await expect(updateAppearance(appearance, target)).resolves.toBeUndefined();
    await expect(prisma.list.findUnique({ where: { id: customList.id } })).resolves.toMatchObject(appearance);

    await removeListMemberForOwner(customList.id, "owner", "editor");
    await expect(updateAppearance({ themeColor: "gold", backgroundImage: null }, target))
      .resolves.toEqual({ error: "Could not save appearance" });
    await expect(prisma.list.findUnique({ where: { id: customList.id } })).resolves.toMatchObject(appearance);
  });

  it("advances a shared repeat once across concurrent completion, reopen, and retries", async () => {
    await seed();
    await prisma.listMember.create({ data: { listId: "custom", userId: "editor" } });
    const actions = await import("@/app/actions");
    const { todoGetTask } = await import("@/lib/mcp");
    const source = await todoCreateTask("owner", {
      title: "Pay invoice", listId: "custom", notes: "Use the shared reference",
      dueDate: "2026-01-31T12:00:00Z", isImportant: true, isMyDay: true,
    });
    await prisma.subtask.create({
      data: { taskId: source.id, title: "Check amount", sortOrder: 4, isCompleted: true },
    });
    const rule = { frequency: "monthly", interval: 1, timeZone: "Europe/Amsterdam" };
    activeUser.id = "editor";
    expect(await actions.setTaskRepeat(source.id, rule)).toMatchObject({
      recurrence: { ...rule, dayOfMonth: 31 },
    });

    await Promise.all([actions.toggleTask(source.id, true), actions.bulkCompleteTasks([source.id])]);
    const tasks = await prisma.task.findMany({ where: { listId: "custom" }, include: { subtasks: true } });
    expect(tasks).toHaveLength(2);
    const completed = tasks.find((task) => task.isCompleted)!;
    const next = tasks.find((task) => !task.isCompleted)!;
    expect(completed).toMatchObject({ id: source.id, repeatAdvanced: true, completedAt: expect.any(Date) });
    expect(next).toMatchObject({
      title: source.title, notes: source.notes, listId: source.listId,
      dueDate: new Date("2026-02-28T11:00:00Z"), recurrence: { ...rule, dayOfMonth: 31 },
      isMyDay: false, subtasks: [{ title: "Check amount", sortOrder: 4, isCompleted: false }],
    });
    expect((await todoGetTask("owner", next.id)).isImportant).toBe(true);
    expect((await todoGetTask("editor", next.id)).isImportant).toBe(false);
    expect(await actions.toggleTask(source.id, false)).toMatchObject({ repeatAdvanced: true });
    await actions.toggleTask(source.id, true);
    expect(await prisma.task.count({ where: { listId: "custom" } })).toBe(2);

    const editorRead = await todoGetTask("editor", next.id);
    expect(editorRead.recurrence).toMatchObject(rule);
    const skipped = await actions.skipTaskOccurrence(next.id, editorRead.dueDate!);
    expect(skipped).toMatchObject({ dueDate: new Date("2026-03-31T10:00:00Z") });
    expect(await actions.skipTaskOccurrence(next.id, editorRead.dueDate!)).toEqual(skipped);

    await removeListMemberForOwner("custom", "owner", "editor");
    await expect(todoGetTask("editor", next.id)).rejects.toMatchObject({ code: "not_found" });
    expect(await actions.setTaskRepeat(next.id, null)).toEqual({ error: "Task unavailable" });
    activeUser.id = "owner";
    expect(await actions.setTaskRepeat(next.id, null)).toMatchObject({ recurrence: null });
  });

  it("sets a due date for a new MCP repeat and advances it on MCP completion", async () => {
    await seed();
    const recurrence = { frequency: "weekly" as const, interval: 1, weekdays: [1, 3] };
    const source = await todoCreateTask("owner", { title: "Review schedule", recurrence });
    expect(source).toMatchObject({ recurrence: { ...recurrence, timeZone: "UTC" }, dueDate: expect.any(String) });
    await todoUpdateTask("owner", { id: source.id, expectedUpdatedAt: source.updatedAt, isCompleted: true });
    const next = await prisma.task.findFirstOrThrow({ where: { listId: source.listId, isCompleted: false } });
    const read = await todoUpdateTask("owner", { id: next.id, expectedUpdatedAt: next.updatedAt.toISOString(), dueDate: null });
    expect(read.dueDate).toBeNull();
    expect(read.recurrence).toBeUndefined();
  });

  it("creates stable custom-list invites, rotates them, disables them, and rejects default lists", async () => {
    await seed();
    const enabled = await configureListInviteForOwner("custom", "owner", "enable");
    expect(enabled?.inviteEnabled).toBe(true);
    expect(enabled?.inviteNonce).toBeTruthy();
    const repeated = await configureListInviteForOwner("custom", "owner", "enable");
    expect(repeated?.inviteNonce).toBe(enabled?.inviteNonce);
    const rotated = await configureListInviteForOwner("custom", "owner", "rotate");
    expect(rotated?.inviteNonce).not.toBe(enabled?.inviteNonce);
    const disabled = await configureListInviteForOwner("custom", "owner", "disable");
    expect(disabled).toMatchObject({ inviteEnabled: false, inviteNonce: null });
    expect(await configureListInviteForOwner("default", "owner", "enable")).toBeNull();
    expect(await configureListInviteForOwner("custom", "editor", "enable")).toBeNull();
  });

  it("accepts only a current enabled nonce and is idempotent for owner and editor", async () => {
    await seed();
    const enabled = await configureListInviteForOwner("custom", "owner", "enable");
    const claims = { nonce: enabled!.inviteNonce! };
    await expect(acceptTodoInviteClaimsForUser(claims, "owner")).resolves.toEqual({ listId: "custom", accessLevel: "owner" });
    const results = await Promise.all(Array.from({ length: 8 }, () => acceptTodoInviteClaimsForUser(claims, "editor")));
    expect(results.every((result) => result?.accessLevel === "editor")).toBe(true);
    expect(await prisma.listMember.count({ where: { listId: "custom", userId: "editor" } })).toBe(1);
    expect(await prisma.listMember.count({ where: { listId: "custom", userId: "owner" } })).toBe(0);

    const rotated = await configureListInviteForOwner("custom", "owner", "rotate");
    await expect(acceptTodoInviteClaimsForUser(claims, "outsider")).resolves.toBeNull();
    await expect(acceptTodoInviteClaimsForUser({ nonce: rotated!.inviteNonce! }, "outsider"))
      .resolves.toEqual({ listId: "custom", accessLevel: "editor" });
    await configureListInviteForOwner("custom", "owner", "disable");
    await expect(acceptTodoInviteClaimsForUser({ nonce: rotated!.inviteNonce! }, "editor"))
      .resolves.toBeNull();
  });

  it("enforces owner-only removal and editor-only leave without owner transfer", async () => {
    await seed();
    const enabled = await configureListInviteForOwner("custom", "owner", "enable");
    const claims = { nonce: enabled!.inviteNonce! };
    await acceptTodoInviteClaimsForUser(claims, "editor");
    await acceptTodoInviteClaimsForUser(claims, "outsider");

    await expect(removeListMemberForOwner("custom", "editor", "outsider")).resolves.toBe(false);
    await expect(removeListMemberForOwner("custom", "owner", "owner")).resolves.toBe(false);
    await expect(removeListMemberForOwner("custom", "owner", "outsider")).resolves.toBe(true);
    expect(await prisma.listMember.count({ where: { listId: "custom", userId: "outsider" } })).toBe(0);
    await expect(leaveTodoList("custom", "owner")).resolves.toBe(false);
    await expect(leaveTodoList("custom", "editor")).resolves.toBe(true);
    await expect(leaveTodoList("custom", "editor")).resolves.toBe(false);
    expect(await prisma.list.findUnique({ where: { id: "custom" }, select: { ownerId: true } })).toEqual({ ownerId: "owner" });
  });

  it("keeps default lists private at both query and database layers", async () => {
    await seed();
    await expect(prisma.listMember.create({ data: { listId: "default", userId: "editor" } })).rejects.toThrow();
    await prisma.listMember.create({ data: { listId: "custom", userId: "editor" } });
    expect((await prisma.list.findMany({ where: readableListWhere("editor"), orderBy: { id: "asc" }, select: { id: true } })).map((row) => row.id))
      .toEqual(["custom"]);
    expect((await prisma.list.findMany({ where: editableListWhere("outsider"), select: { id: true } }))).toEqual([]);
  });

  it("projects creator and collaborator personal flags independently", async () => {
    await seed();
    await prisma.listMember.create({ data: { listId: "custom", userId: "editor" } });
    const task = await prisma.task.create({
      data: {
        id: "task",
        title: "Shared task",
        listId: "custom",
        createdById: "owner",
        isImportant: true,
        isMyDay: true,
        personalStates: { create: { userId: "owner", isImportant: true, isMyDay: true } },
      },
    });
    expect(projectPersonalTaskFlags({ ...task, personalStates: [] }, "editor")).toMatchObject({ isImportant: false, isMyDay: false });
    await prisma.taskPersonalState.create({ data: { taskId: task.id, userId: "editor", isImportant: true, isMyDay: false } });
    const editorRow = await prisma.task.findUniqueOrThrow({
      where: { id: task.id },
      include: { personalStates: { where: { userId: "editor" } } },
    });
    expect(projectPersonalTaskFlags(editorRow, "editor")).toMatchObject({ isImportant: true, isMyDay: false });
  });

  it("applies shared fields and personal flags through the editor action boundary", async () => {
    const { customList } = await seed();
    await prisma.listMember.create({ data: { listId: customList.id, userId: "editor" } });
    const task = await prisma.task.create({
      data: {
        id: "shared-action-task",
        title: "Shared action task",
        listId: customList.id,
        createdById: "owner",
        isImportant: false,
        isMyDay: false,
        personalStates: { create: { userId: "owner", isImportant: false, isMyDay: false } },
      },
    });

    activeUser.id = "editor";
    await toggleTask(task.id, true);
    await setDueDate(task.id, new Date("2026-09-10T00:00:00.000Z"));
    await toggleImportant(task.id, true);
    await toggleMyDay(task.id, true);

    const updated = await prisma.task.findUniqueOrThrow({
      where: { id: task.id },
      include: { personalStates: { orderBy: { userId: "asc" } } },
    });
    expect(updated).toMatchObject({
      isCompleted: true,
      isImportant: false,
      isMyDay: false,
      createdById: "owner",
    });
    expect(updated.dueDate?.toISOString()).toBe("2026-09-10T00:00:00.000Z");
    expect(updated.completedAt).toBeInstanceOf(Date);
    expect(updated.personalStates).toEqual([
      expect.objectContaining({ userId: "editor", isImportant: true, isMyDay: true }),
      expect.objectContaining({ userId: "owner", isImportant: false, isMyDay: false }),
    ]);
  });

  it("pages shared tasks by each viewer's projected stars in either direction", async () => {
    await seed();
    await prisma.listMember.create({ data: { listId: "custom", userId: "editor" } });
    await prisma.task.createMany({
      data: [
        { id: "owner-star", sortOrder: 1, isImportant: true },
        { id: "editor-star", sortOrder: 2 },
        { id: "unstarred", sortOrder: 3, isImportant: true },
      ].map((task) => ({ ...task, title: task.id, listId: "custom", createdById: "owner" })),
    });
    await prisma.taskPersonalState.createMany({
      data: [
        { taskId: "editor-star", userId: "editor", isImportant: true },
        { taskId: "unstarred", userId: "owner", isImportant: false },
      ],
    });

    for (const [user, direction, expected] of [
      ["owner", "desc", [["owner-star", true], ["editor-star", false], ["unstarred", false]]],
      ["editor", "desc", [["editor-star", true], ["owner-star", false], ["unstarred", false]]],
      ["editor", "asc", [["owner-star", false], ["unstarred", false], ["editor-star", true]]],
    ] as const) {
      activeUser.id = user;
      let cursor: string | null = null;
      const observed: Array<[string, boolean]> = [];
      do {
        const page = await getTaskPage({
          scope: { kind: "list", listId: "custom" }, completed: false, sort: "importance", direction, cursor, limit: 1,
        });
        expect(page.totalCount).toBe(3);
        expect(page.items).toHaveLength(1);
        observed.push(...page.items.map(({ id, isImportant }): [string, boolean] => [id, isImportant]));
        expect(observed.length).toBeLessThanOrEqual(3);
        cursor = page.nextCursor;
      } while (cursor);
      expect(observed).toEqual(expected);
    }

    activeUser.id = "outsider";
    await expect(getTaskPage({
      scope: { kind: "list", listId: "custom" }, completed: false, sort: "importance", direction: "desc",
    })).resolves.toEqual({ items: [], totalCount: 0, nextCursor: null });
  });

  it("filters search by local midnight across the spring DST change", async () => {
    await seed();
    await prisma.task.createMany({
      data: [
        { id: "overdue", dueDate: "2026-03-08T04:59:59.999Z" },
        { id: "today-start", dueDate: "2026-03-08T05:00:00.000Z" },
        { id: "today-end", dueDate: "2026-03-09T03:59:59.999Z" },
        { id: "tomorrow", dueDate: "2026-03-09T04:00:00.000Z" },
      ].map((task) => ({ ...task, title: task.id, listId: "custom", createdById: "owner" })),
    });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-09T03:30:00Z"));
    try {
      const today = await searchTasks("", "today", 1, null, "America/New_York");
      expect(today.totalCount).toBe(2);
      expect(today.items.map(({ id }) => id)).toEqual(["today-start"]);
      const next = await searchTasks("", "today", 1, today.nextCursor, "America/New_York");
      expect(next.items.map(({ id }) => id)).toEqual(["today-end"]);
      const upcoming = await searchTasks("", "upcoming", 20, null, "America/New_York");
      expect(upcoming.items.map(({ id }) => id)).toEqual(["tomorrow"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the first completion time on retries and clears it on reopen", async () => {
    await seed();
    const task = await todoCreateTask("owner", { title: "Complete through MCP", listId: "custom", isCompleted: true });
    const read = () => prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    const completed = await read();
    expect(completed.completedAt).toBeInstanceOf(Date);
    await todoUpdateTask("owner", { id: task.id, expectedUpdatedAt: task.updatedAt, isCompleted: true });
    await bulkCompleteTasks([task.id]);
    expect((await read()).completedAt).toEqual(completed.completedAt);
    await bulkUncompleteTasks([task.id]);
    expect(await read()).toMatchObject({ isCompleted: false, completedAt: null });

    const reopened = await read();
    await todoUpdateTask("owner", { id: task.id, expectedUpdatedAt: reopened.updatedAt.toISOString(), isCompleted: true });
    expect((await read()).completedAt!.getTime()).toBeGreaterThan(completed.completedAt!.getTime());
  });

  it("restores the recorded completion time and estimates it for older Trash entries", async () => {
    await seed();
    const updatedAt = new Date("2026-10-12T10:00:00Z");
    const completedAt = new Date("2026-10-10T10:00:00Z");
    const task = await prisma.task.create({
      data: { updatedAt, completedAt, isCompleted: true, title: "Recover me", listId: "custom", createdById: "owner" },
    });
    await prisma.$transaction((tx) => moveTaskToTrash(tx, "owner", task.id));
    const trash = await prisma.taskTrash.findUniqueOrThrow({ where: { taskId: task.id } });
    const restored = await prisma.$transaction((tx) => restoreTrashedTask(tx, "owner", trash.id));
    expect(restored.completedAt).toEqual(completedAt);

    await prisma.$transaction((tx) => moveTaskToTrash(tx, "owner", task.id));
    const legacy = await prisma.taskTrash.findUniqueOrThrow({ where: { taskId: task.id } });
    const snapshot: Record<string, Prisma.InputJsonValue | null> = {
      ...(legacy.snapshot as Prisma.InputJsonObject),
      updatedAt: updatedAt.toISOString(),
    };
    delete snapshot.completedAt;
    await prisma.taskTrash.update({ where: { id: legacy.id }, data: { snapshot } });
    const restoredLegacy = await prisma.$transaction((tx) => restoreTrashedTask(tx, "owner", legacy.id));
    expect(restoredLegacy.completedAt).toEqual(updatedAt);
  });

  it("moves and copies across owned/shared audiences without copying memberships or another user's flags", async () => {
    const { customList } = await seed();
    const editorDefault = await prisma.list.create({
      data: { id: "editor-default", name: "Tasks", ownerId: "editor", kind: "DEFAULT" },
    });
    await prisma.listMember.create({ data: { listId: customList.id, userId: "editor" } });
    const source = await prisma.task.create({
      data: {
        id: "copy-source",
        title: "Copy source",
        notes: "Shared notes",
        listId: customList.id,
        createdById: "owner",
        isCompleted: true,
        completedAt: new Date("2026-10-12T10:00:00Z"),
        isImportant: false,
        isMyDay: true,
        personalStates: {
          create: [
            { userId: "owner", isImportant: false, isMyDay: true },
            { userId: "editor", isImportant: true, isMyDay: false },
          ],
        },
        subtasks: { create: { title: "Shared subtask", sortOrder: 3 } },
      },
    });
    await prisma.task.createMany({
      data: [
        { id: "bulk-one", title: "Bulk one", listId: customList.id, createdById: "owner" },
        { id: "bulk-two", title: "Bulk two", listId: customList.id, createdById: "owner" },
      ],
    });

    activeUser.id = "editor";
    await bulkCopyTasksToList([source.id], editorDefault.id);
    const copied = await prisma.task.findFirstOrThrow({
      where: { listId: editorDefault.id, title: source.title },
      include: { personalStates: true, subtasks: true },
    });
    expect(copied).toMatchObject({
      createdById: "editor",
      isImportant: true,
      isMyDay: false,
      notes: "Shared notes",
      isCompleted: true,
      completedAt: source.completedAt,
    });
    expect(copied.personalStates).toEqual([
      expect.objectContaining({ userId: "editor", isImportant: true, isMyDay: false }),
    ]);
    expect(copied.subtasks).toEqual([
      expect.objectContaining({ title: "Shared subtask", sortOrder: 3 }),
    ]);
    expect(await prisma.listMember.count({ where: { listId: editorDefault.id } })).toBe(0);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: source.id }, select: { listId: true } }))
      .toEqual({ listId: customList.id });

    activeUser.id = "outsider";
    await moveTaskToList(source.id, editorDefault.id);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: source.id }, select: { listId: true } }))
      .toEqual({ listId: customList.id });

    activeUser.id = "editor";
    await moveTaskToList(source.id, editorDefault.id);
    await bulkMoveTasksToList(["bulk-one", "bulk-two"], editorDefault.id);
    expect(await prisma.task.findMany({
      where: { id: { in: [source.id, "bulk-one", "bulk-two"] } },
      orderBy: { id: "asc" },
      select: { id: true, listId: true, createdById: true },
    })).toEqual([
      { id: "bulk-one", listId: editorDefault.id, createdById: "owner" },
      { id: "bulk-two", listId: editorDefault.id, createdById: "owner" },
      { id: source.id, listId: editorDefault.id, createdById: "owner" },
    ]);
    expect(await prisma.task.count({ where: { id: source.id, ...readableTaskWhere("owner") } })).toBe(0);
  });
});
