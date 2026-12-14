"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getMyDaySection, updateMyDayPlan } from "@/app/actions";
import { Button } from "@openoak/shared/ui/button";
import type { MyDaySection } from "@/lib/my-day-plans";
import { useAppStore } from "@/store/app-store";
import { toast } from "sonner";

type Page = Awaited<ReturnType<typeof getMyDaySection>>;

const sections = [
  { kind: "earlier", label: "From earlier", empty: "No unfinished tasks from earlier days." },
  { kind: "suggestions", label: "Suggestions", empty: "No suggestions right now." },
  { kind: "tomorrow", label: "Tomorrow", empty: "Nothing planned for tomorrow." },
] as const;

function PlanSection({ kind, label, empty }: typeof sections[number]) {
  const router = useRouter();
  const selectTask = useAppStore((state) => state.setSelectedTaskId);
  const refreshVersion = useAppStore((state) => state.refreshVersion);
  const calendarKey = useAppStore((state) => state.calendarKey);
  const syncRevision = useAppStore((state) => state.lastSyncPage?.revision);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const request = useRef(0);

  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    getMyDaySection(kind)
      .then((result) => {
        if (request.current !== id) return;
        setPage(result);
        setError(false);
      })
      .catch(() => {
        if (request.current === id) setError(true);
      });
    return () => { request.current += 1; };
  }, [kind, open, refreshVersion, calendarKey, syncRevision]);

  const loadMore = (cursor: string) => {
    const id = ++request.current;
    startTransition(async () => {
      try {
        const result = await getMyDaySection(kind, cursor);
        if (id !== request.current) return;
        setPage((current) => ({ ...result, items: [...(current?.items ?? []), ...result.items] }));
      } catch {
        toast.error("Couldn’t load more tasks.");
      }
    });
  };

  const update = (taskId: string, plan: "today" | "dismiss") => {
    startTransition(async () => {
      try {
        const result = await updateMyDayPlan(taskId, plan);
        if (result?.error) { toast.error(result.error); return; }
        setPage((current) => current && ({ ...current, items: current.items.filter((item) => item.id !== taskId) }));
        router.refresh();
      } catch {
        toast.error("Couldn’t update My Day.");
      }
    });
  };

  return (
    <details className="rounded-xl border bg-card text-card-foreground" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{label}</summary>
      <div className="border-t px-3 py-2">
        {error ? <p role="alert" className="p-2 text-sm">Couldn’t load tasks. Close and reopen this section to try again.</p>
          : !page ? <p role="status" className="openoak-delayed-status p-2 text-sm">Loading tasks…</p>
            : page.items.length === 0 && <p className="p-2 text-sm text-muted-foreground">{empty}</p>}
        {page && (
          <ul className="divide-y">
            {page.items.map(({ id, title, list, reason }) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <button type="button" className="min-w-32 flex-1 rounded px-2 py-1 text-left text-sm hover:bg-accent" onClick={() => selectTask(id)}>
                  <span className="block break-words">{title}</span>
                  <span className="block text-xs text-muted-foreground">{[list.name, reason].filter(Boolean).join(" · ")}</span>
                </button>
                <div className="flex flex-wrap items-center">
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => update(id, "today")}>
                    {kind === "suggestions" ? "Add to My Day" : "Add to today"}
                  </Button>
                  {kind === "earlier" && <Button size="sm" variant="ghost" disabled={pending} onClick={() => update(id, "dismiss")}>Dismiss</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {page?.nextCursor && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => loadMore(page.nextCursor!)}>Show more</Button>
        )}
      </div>
    </details>
  );
}

export default function MyDaySections() {
  return (
    <div className="mb-4 space-y-2" aria-label="My Day planning">
      {sections.map((section) => <PlanSection key={section.kind satisfies MyDaySection} {...section} />)}
    </div>
  );
}
