import { notFound } from "next/navigation";
import { ensureTodoProfile } from "@/lib/auth";
import { readTodoListExport, TodoExportLimitError } from "@/lib/todo-export";
import { dueDateFormatter } from "@/lib/todo-list-formats";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function PrintListPage({ params }: { params: Promise<{ listId: string }> }) {
  const [viewer, { listId }] = await Promise.all([ensureTodoProfile(), params]);
  let list;
  try {
    list = await readTodoListExport(viewer, listId);
  } catch (error) {
    if (!(error instanceof TodoExportLimitError)) throw error;
    return <main className="todo-print-list mx-auto max-w-3xl p-6"><p role="alert">{error.message}</p></main>;
  }
  if (!list) notFound();
  const formatDueDate = dueDateFormatter(viewer.timeZone);
  return (
    <main className="todo-print-list mx-auto max-w-3xl break-words bg-white px-6 py-8 text-black print:m-0 print:max-w-none print:p-0">
      <PrintButton />
      <h1 className="mb-4 text-2xl font-bold">{list.name}</h1>
      {list.tasks.length === 0 && <p>No tasks in this list.</p>}
      <ul className="space-y-4">
        {list.tasks.map((task) => (
          <li className="print:break-inside-avoid" key={task.id}>
            <p className="font-semibold">
              <span aria-hidden="true">{task.isCompleted ? "☑ " : "☐ "}</span>
              {task.title}
              <span className="sr-only">{task.isCompleted ? " (completed)" : " (open)"}</span>
            </p>
            <div className="ml-5">
              {task.dueDate && <p>Due {formatDueDate(task.dueDate)}</p>}
              {task.notes && <p className="whitespace-pre-wrap">{task.notes}</p>}
              <ul>
                {task.subtasks.map((step) => (
                  <li key={step.id}>
                    <span aria-hidden="true">{step.isCompleted ? "☑ " : "☐ "}</span>
                    {step.title}
                    <span className="sr-only">{step.isCompleted ? " (completed)" : " (open)"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
