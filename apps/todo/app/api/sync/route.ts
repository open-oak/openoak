import { NextRequest, NextResponse } from "next/server";
import { getSidebarData, getTaskView } from "@/app/actions";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/lib/auth-server";
import { prisma } from "@/lib/prisma";
import { loadTodoSidebar, loadTodoTaskView } from "@/lib/todo-view-data";
import { getTodoSyncVersion } from "@/lib/todo-sync-version";
import type { SortDirection, SortOption, TaskPageScope } from "@/lib/types";
import { createTodoSyncEtag } from "@/lib/todo-sync-server";

export const dynamic = "force-dynamic";

function parseRequest(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const scopeValue = params.get("scope");
  let scope: TaskPageScope;
  if (scopeValue === "list") {
    const listId = params.get("listId");
    if (!listId || listId.length > 128) return null;
    scope = { kind: "list", listId };
  } else if (scopeValue === "my-day" || scopeValue === "important" || scopeValue === "planned" || scopeValue === "tasks" || scopeValue === "all" || scopeValue === "completed") {
    scope = { kind: scopeValue };
  } else return null;

  const sortValue = params.get("sort");
  const directionValue = params.get("direction");
  if (!(["created", "alpha", "importance", "due", "custom"] as const).includes(sortValue as SortOption)) return null;
  if (directionValue !== "asc" && directionValue !== "desc") return null;
  const calendarKey = params.get("calendarKey") ?? undefined;
  if (calendarKey && calendarKey.length > 128) return null;
  const activeCursor = params.get("activeCursor");
  const completedCursor = params.get("completedCursor");
  if ((activeCursor?.length || 0) > 256 || (completedCursor?.length || 0) > 256) return null;

  return {
    scope,
    sort: sortValue as SortOption,
    direction: directionValue as SortDirection,
    calendarKey,
    activeCursor,
    completedCursor,
  };
}

const responseHeaders = {
  "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
  "Vary": "Cookie",
};

export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: responseHeaders });
  const input = parseRequest(request);
  if (!input) return NextResponse.json({ error: "Invalid sync request" }, { status: 400, headers: responseHeaders });

  const ifNoneMatch = request.headers.get("if-none-match");
  const now = new Date();
  try {
    if (ifNoneMatch && (await getTodoSyncVersion(prisma, session.user, input, now))?.etag === ifNoneMatch) {
      return syncResponse(ifNoneMatch);
    }

    // Build the payload and its validator from the same database snapshot.
    const snapshot = await prisma.$transaction(async (tx) => {
      const version = await getTodoSyncVersion(tx, session.user, input, now);
      if (!version) return null;
      if (version.etag === ifNoneMatch) return { etag: version.etag };
      const [sidebar, taskView] = await Promise.all([
        loadTodoSidebar(tx, session.user.id, version.defaultListId, version.timeZone, now),
        loadTodoTaskView(tx, session.user.id, input, version.defaultListId, version.timeZone, now),
      ]);
      return { etag: version.etag, payload: { ...sidebar, ...taskView } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    if (snapshot) return syncResponse(snapshot.etag, snapshot.payload);
  } catch (error) {
    // Previews can run before migrations. Keep serving the original validator
    // until the new columns are available there.
    if (!isMissingSyncRevision(error)) throw error;
  }

  const [sidebar, taskView] = await Promise.all([getSidebarData(), getTaskView(input)]);
  const payload = { ...sidebar, ...taskView };
  const etag = createTodoSyncEtag(payload);
  return syncResponse(etag, etag === ifNoneMatch ? undefined : payload);
}

function isMissingSyncRevision(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2010") return false;
  const adapterError = error.meta?.driverAdapterError;
  if (!(adapterError instanceof Error)) return false;
  const cause = adapterError.cause as { originalCode?: string; column?: string } | undefined;
  return cause?.originalCode === "42703" && cause.column?.split(".").at(-1) === "syncRevision";
}

function syncResponse(etag: string, payload?: object) {
  const headers = { ...responseHeaders, ETag: etag };
  if (!payload) return new NextResponse(null, { status: 304, headers });

  return NextResponse.json({ ...payload, syncedAt: new Date().toISOString() }, { headers });
}
