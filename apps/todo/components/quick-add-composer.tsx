"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { notify } from "@openoak/shared/chrome/toaster";
import { addTask } from "@/app/actions";
import { Button } from "@openoak/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@openoak/shared/ui/dialog";
import { Input } from "@openoak/shared/ui/input";
import { parseQuickAdd, quickAddParams, type QuickAddDraft } from "@/lib/quick-add";
import { cleanTaskTitle, MAX_TASK_TITLE_LENGTH } from "@/lib/todo-validation";
import { useAppStore } from "@/store/app-store";

export default function QuickAddComposer() {
  const searchParams = useSearchParams();
  const defaultListId = useAppStore((state) => state.defaultListId);
  const [draft, setDraft] = useState<QuickAddDraft | null>(null);

  useEffect(() => {
    if (!defaultListId || !parseQuickAdd(searchParams)) return;
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.pathname !== "/") return;
      const incoming = parseQuickAdd(url.searchParams);
      if (!incoming) return;
      for (const param of quickAddParams) url.searchParams.delete(param);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      setDraft(incoming);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [defaultListId, searchParams]);

  return draft && (
    <QuickAddDialog
      key={JSON.stringify(draft)}
      draft={draft}
      defaultListId={defaultListId}
      onClose={() => setDraft(null)}
    />
  );
}

function QuickAddDialog({ draft, defaultListId, onClose }: {
  draft: QuickAddDraft;
  defaultListId: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const lists = useAppStore((state) => state.lists);
  const requestedList = lists.find((list) => list.id === draft.listId);
  const listId = requestedList?.id ?? defaultListId;
  const listName = requestedList?.name ?? "Tasks";
  const listUnavailable = draft.listId !== undefined && draft.listId !== defaultListId && !requestedList;
  const [title, setTitle] = useState(draft.title);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  async function save(formData: FormData) {
    const taskTitle = cleanTaskTitle(title);
    if (!taskTitle || saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    formData.set("title", taskTitle);
    formData.set("listId", listId);
    try {
      const task = await addTask(formData);
      if (!task || "error" in task) {
        setError("Could not add the task. Check list access and try again.");
        return;
      }
      notify.success(`Task added to ${listName}`);
      router.push(listId === defaultListId ? "/tasks" : `/lists/${encodeURIComponent(listId)}`);
      onClose();
    } catch {
      setError("Could not add the task. Try again.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving.current) onClose(); }}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>
            {listUnavailable ? "List unavailable. Add this task to Tasks." : `Add this task to ${listName}.`}
          </DialogDescription>
        </DialogHeader>
        <form action={save} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="quick-add-title">Task title</label>
            <Input
              id="quick-add-title"
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={MAX_TASK_TITLE_LENGTH}
              required
              disabled={pending}
            />
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" disabled={pending || !title.trim()}>Add task</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
