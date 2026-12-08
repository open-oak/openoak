import { describe, expect, it } from "vitest";
import { parseTodoArchive } from "@/lib/todo-archive";
import { listAsCsv, listAsMarkdown } from "@/lib/todo-list-formats";
import { MAX_IMPORT_BYTES } from "@/lib/todo-validation";

const now = new Date("2026-08-12T09:30:00.000Z");
const step = { id: "step", title: "Check amount", isCompleted: true, sortOrder: 1, createdAt: now, updatedAt: now };
const task = {
  id: "task", title: '=HYPERLINK("https://example.test")', isCompleted: true, completedAt: now, isImportant: false,
  dueDate: now, notes: "First line\n<Second line>", myDayDate: "2026-08-12", isMyDay: true,
  reminder: { at: now, timeZone: "Europe/Amsterdam", time: "11:30" },
  recurrence: { frequency: "monthly", interval: 1, dayOfMonth: 12, timeZone: "UTC" }, repeatAdvanced: true,
  sortOrder: 0, createdAt: now, updatedAt: now, subtasks: [step],
};
const list = {
  id: "list", kind: "DEFAULT", name: "Tasks", sortOrder: 0, createdAt: now, updatedAt: now,
  themeColor: null, backgroundImage: null, tasks: [task],
};
const document = { format: "opentodo", version: 1, exportedAt: now, lists: [list] };

describe("OpenTodo archive validation", () => {
  it("reads legacy v2 files and fills missing completion and My Day dates", () => {
    const legacy = {
      ...document,
      version: 2,
      settings: { tasksTheme: "green" },
      lists: [{ ...list, tasks: [{ ...task, myDayDate: undefined, completedAt: undefined, recurrence: undefined, repeatAdvanced: undefined }] }],
    };
    expect(parseTodoArchive(JSON.stringify(legacy)).lists[0]).toMatchObject({
      kind: "DEFAULT", themeColor: "green",
      tasks: [{ id: "task", completedAt: now, myDayDate: new Date("2026-08-12"), recurrence: null, repeatAdvanced: false }],
    });
  });

  it("rejects unsupported versions, malformed fields, duplicate IDs and remote wallpaper", () => {
    expect(() => parseTodoArchive(JSON.stringify({ ...document, version: 3 }))).toThrow(/version/);
    const withTasks = (tasks: unknown[]) => JSON.stringify({ ...document, lists: [{ ...list, tasks }] });
    expect(() => parseTodoArchive(withTasks([task, task]))).toThrow(/duplicate source ID/);
    expect(() => parseTodoArchive(withTasks([{ ...task, myDayDate: "2026-02-31" }]))).toThrow(/My Day date/);
    expect(() => parseTodoArchive(JSON.stringify({
      ...document, lists: [{ ...list, backgroundImage: "url('https://example.test/image')" }],
    }))).toThrow(/wallpaper/);
  });

  it("bounds bytes and the number of steps before attempting a restore", () => {
    expect(() => parseTodoArchive("é".repeat(MAX_IMPORT_BYTES / 2 + 1))).toThrow(/4 MiB/);
    expect(() => parseTodoArchive(JSON.stringify({
      ...document, lists: [{ ...list, tasks: [{ ...task, subtasks: Array(201).fill(step) }] }],
    }))).toThrow(/200 steps/);
  });
});

describe("readable list exports", () => {
  it("renders a Markdown checklist with escaped notes and steps", () => {
    const markdown = listAsMarkdown("Tasks", [task], "UTC");
    expect(markdown).toContain("# Tasks\n\n- [x]");
    expect(markdown).toContain("  - Due ");
    expect(markdown).toMatch(/Reminder .*11:30.*Europe\/Amsterdam/);
    expect(markdown).toContain("    First line  \n    &lt;Second line&gt;");
    expect(markdown).toContain("  - [x] Check amount");
  });

  it("includes task and step rows and quotes potentially active spreadsheet cells", () => {
    const csv = listAsCsv([task]);
    expect(csv).toContain("type,id,parent_task_id,title,completed,due_at,completed_at,important,my_day_date,notes");
    expect(csv).toContain('"task","task","","\'=HYPERLINK(""https://example.test"")",true');
    expect(csv).toContain('"step","step","task","Check amount",true');
    expect(csv).toContain('"2026-08-12T09:30:00.000Z","Europe/Amsterdam"');
  });
});
