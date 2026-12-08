import { ensureTodoProfile } from "@/lib/auth";
import { readTodoListExport, TodoExportLimitError } from "@/lib/todo-export";
import { listAsCsv, listAsMarkdown } from "@/lib/todo-list-formats";
import { MAX_IMPORT_BYTES } from "@/lib/todo-validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request, { params }: { params: Promise<{ listId: string }> }) {
  const headers = { "Cache-Control": "private, no-store, max-age=0" };
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "markdown" && format !== "csv") {
    return Response.json({ error: "Choose Markdown or CSV." }, { status: 400, headers });
  }
  const [viewer, { listId }] = await Promise.all([ensureTodoProfile(), params]);
  try {
    const list = await readTodoListExport(viewer, listId);
    if (!list) return Response.json({ error: "This list is unavailable." }, { status: 404, headers });
    const csv = format === "csv";
    const body = csv ? listAsCsv(list.tasks) : listAsMarkdown(list.name, list.tasks, viewer.timeZone);
    if (Buffer.byteLength(body) > MAX_IMPORT_BYTES) throw new TodoExportLimitError();
    const filename = list.name.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "opentodo-list";
    return new Response(body, {
      headers: {
        ...headers,
        "Content-Disposition": `attachment; filename="${filename}.${csv ? "csv" : "md"}"`,
        "Content-Type": csv ? "text/csv; charset=utf-8" : "text/markdown; charset=utf-8",
      },
    });
  } catch (error) {
    if (!(error instanceof TodoExportLimitError)) throw error;
    return Response.json({ error: error.message }, { status: 413, headers });
  }
}
