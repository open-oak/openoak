import { dispatchTodoReminders, matchesDispatchSecret } from "@/lib/todo-reminder-dispatch";
import { reminderVapid } from "@/lib/todo-web-push";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!matchesDispatchSecret(process.env.REMINDER_DISPATCH_SECRET, request.headers.get("authorization"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!reminderVapid()) return Response.json({ error: "Notifications are unavailable" }, { status: 503 });
  return Response.json(await dispatchTodoReminders(), { headers: { "Cache-Control": "no-store" } });
}
