import { invalidateTodoReminderCache, todoRemindersAreDue } from "@/lib/todo-reminder-cache";
import { dispatchTodoReminders, matchesDispatchSecret } from "@/lib/todo-reminder-dispatch";
import { reminderVapid } from "@/lib/todo-web-push";

// POST and PUT run per request. Leave the Data Cache enabled for the due-time lookup.
export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!matchesDispatchSecret(process.env.REMINDER_DISPATCH_SECRET, request.headers.get("authorization"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!reminderVapid()) return Response.json({ error: "Notifications are unavailable" }, { status: 503 });
  if (!await todoRemindersAreDue()) return Response.json({ skipped: "not-due" }, { headers });
  try {
    return Response.json(await dispatchTodoReminders(), { headers });
  } finally {
    invalidateTodoReminderCache();
  }
}

export function PUT(request: Request) {
  if (!matchesDispatchSecret(process.env.REMINDER_INVALIDATION_SECRET, request.headers.get("authorization"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  invalidateTodoReminderCache();
  return new Response(null, { status: 204, headers });
}
