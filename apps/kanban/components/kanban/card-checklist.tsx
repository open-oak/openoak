"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@openoak/shared/ui/button";
import { Input } from "@openoak/shared/ui/input";
import { MAX_CHECKLIST_ITEMS, MAX_CHECKLIST_TEXT_LENGTH, checklistSchema, type ChecklistItem } from "@/lib/kanban-checklist";

export function CardChecklist({ items, done, onChange }: {
  items: ChecklistItem[];
  done: boolean;
  onChange?: (items: ChecklistItem[]) => boolean;
}) {
  const titleId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<ChecklistItem>();
  const [message, setMessage] = useState("");
  const checked = items.filter((item) => item.checked).length;
  const atLimit = items.length >= MAX_CHECKLIST_ITEMS;
  const editingChanged = editing && !items.some((item) => item.id === editing.id && item.text === editing.text);

  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);

  function save(nextItems: ChecklistItem[]) {
    const parsed = checklistSchema.safeParse(nextItems);
    if (!parsed.success) {
      setMessage("Enter valid checklist text.");
      return false;
    }
    const saved = onChange?.(parsed.data) ?? false;
    setMessage(saved ? "" : "Could not save your checklist edit. Try again.");
    return saved;
  }

  return (
    <section aria-labelledby={titleId} className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <h3 id={titleId}>Checklist</h3>
        <span aria-live="polite">{done ? items.length : checked}/{items.length}{done && " · Done list"}</span>
      </div>
      {onChange && <form className="space-y-2" onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || editingChanged || (!editing && atLimit)) return;
        const next = editing
          ? items.map((item) => item.id === editing.id ? { ...item, text } : item)
          : [...items, { id: crypto.randomUUID(), text, checked: false }];
        if (save(next)) { setText(""); setEditing(undefined); }
      }}>
        <label className="grid gap-1 text-sm">
          {editing ? "Edit checklist item" : "New checklist item"}
          <Input ref={field} value={text} onChange={(event) => setText(event.target.value)} maxLength={MAX_CHECKLIST_TEXT_LENGTH} disabled={!editing && atLimit} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" size="sm" disabled={!text.trim() || Boolean(editingChanged) || (!editing && atLimit)}>{editing ? "Save item" : "Add item"}</Button>
          {editing && <Button type="button" variant="ghost" size="sm" onClick={() => { setText(""); setEditing(undefined); setMessage(""); }}>Cancel edit</Button>}
        </div>
        {editingChanged && <p className="text-sm">This item changed. Cancel and open it again to edit it.</p>}
        {atLimit && !editing && <p className="text-sm">A checklist can contain up to {MAX_CHECKLIST_ITEMS} items.</p>}
      </form>}
      {items.length > 0 && (
        <ol className="space-y-2">
          {items.map((item, index) => {
            const position = index + 1;
            const move = (offset: number) => {
              const target = index + offset;
              if (target < 0 || target >= items.length) return;
              const next = [...items];
              next.splice(index, 1);
              next.splice(target, 0, item);
              if (save(next)) setMessage(`Item moved to position ${target + 1}.`);
            };
            return (
              <li key={item.id} className="space-y-1 rounded-lg border p-2">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    disabled={!onChange}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                    onChange={(event) => {
                      const checked = event.target.checked;
                      save(items.map((entry) => entry.id === item.id ? { ...entry, checked } : entry));
                    }}
                  />
                  <span className="min-w-0 break-words">{item.text}</span>
                </label>
                {onChange && <div className="flex flex-wrap gap-1">
                  <Button type="button" variant="ghost" size="sm" aria-label={`Edit checklist item ${position}`} onClick={() => { setEditing(item); setText(item.text); setMessage(""); }}>Edit</Button>
                  <Button type="button" variant="ghost" size="sm" className="aria-disabled:opacity-50" aria-label={`Move checklist item ${position} earlier`} aria-disabled={index === 0} onClick={() => move(-1)}>Move earlier</Button>
                  <Button type="button" variant="ghost" size="sm" className="aria-disabled:opacity-50" aria-label={`Move checklist item ${position} later`} aria-disabled={index === items.length - 1} onClick={() => move(1)}>Move later</Button>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Delete checklist item ${position}`} onClick={() => save(items.filter((entry) => entry.id !== item.id))}>Delete</Button>
                </div>}
              </li>
            );
          })}
        </ol>
      )}
      <p className={message ? "text-sm" : "sr-only"} role="status">{message}</p>
    </section>
  );
}
