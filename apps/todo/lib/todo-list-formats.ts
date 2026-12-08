import type { ExportTask } from "./todo-export";

function markdownText(value: string) {
  return value
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/[\\`*_{}\[\]()#+.!|~]/g, "\\$&");
}

function singleLine(value: string) {
  return value.replace(/[\r\n]+/g, " ");
}

export function dueDateFormatter(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone }).format;
}

export function listAsMarkdown(name: string, tasks: ExportTask[], timeZone: string) {
  const formatDueDate = dueDateFormatter(timeZone);
  const lines = [`# ${markdownText(singleLine(name))}`, ""];
  for (const task of tasks) {
    lines.push(`- [${task.isCompleted ? "x" : " "}] ${markdownText(singleLine(task.title))}`);
    if (task.dueDate) lines.push(`  - Due ${formatDueDate(task.dueDate)}`);
    if (task.reminder) {
      const { at, timeZone } = task.reminder;
      const label = new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeStyle: "short", timeZone }).format(at);
      lines.push(`  - Reminder ${markdownText(`${label} (${timeZone})`)}`);
    }
    if (task.notes) {
      // A hard line break keeps multi-line notes in the same list item.
      const notes = task.notes.split(/\r\n|\n|\r/).map((line) => markdownText(line) || "&nbsp;").join("  \n    ");
      lines.push(`  - Notes  \n    ${notes}`);
    }
    for (const step of task.subtasks) {
      lines.push(`  - [${step.isCompleted ? "x" : " "}] ${markdownText(singleLine(step.title))}`);
    }
  }
  return lines.join("\n") + "\n";
}

function csvCell(value: string | boolean) {
  if (typeof value === "boolean") return String(value);
  // Spreadsheet apps can evaluate formulas even in quoted CSV fields.
  const text = /^(?:\s*[=+\-@]|[\t\r\n])/.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

export function listAsCsv(tasks: ExportTask[]) {
  const lines = ["type,id,parent_task_id,title,completed,due_at,completed_at,important,my_day_date,notes,reminder_at,reminder_time_zone"];
  for (const task of tasks) {
    lines.push([
      "task", task.id, "", task.title, task.isCompleted, task.dueDate?.toISOString() ?? "",
      task.completedAt?.toISOString() ?? "", task.isImportant, task.myDayDate ?? "", task.notes ?? "",
      task.reminder?.at.toISOString() ?? "", task.reminder?.timeZone ?? "",
    ].map(csvCell).join(","));
    for (const step of task.subtasks) {
      lines.push(["step", step.id, task.id, step.title, step.isCompleted, "", "", "", "", "", "", ""].map(csvCell).join(","));
    }
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
