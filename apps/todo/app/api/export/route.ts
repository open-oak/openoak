import { ensureTodoProfile } from "@/lib/auth";
import { createTodoExport, TodoExportLimitError } from "@/lib/todo-export";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const user = await ensureTodoProfile();
  const exportedAt = new Date();
  const cacheControl = "private, no-store, max-age=0";
  try {
    return new Response(await createTodoExport(user, exportedAt), {
      headers: {
        "Cache-Control": cacheControl,
        "Content-Disposition": `attachment; filename="opentodo-export-${exportedAt.toISOString().slice(0, 10)}.json"`,
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  } catch (error) {
    if (!(error instanceof TodoExportLimitError)) throw error;
    return Response.json({ error: error.message }, { status: 413, headers: { "Cache-Control": cacheControl } });
  }
}
