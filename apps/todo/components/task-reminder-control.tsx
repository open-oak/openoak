"use client";

import { Bell } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@openoak/shared/ui/button";
import { Input } from "@openoak/shared/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@openoak/shared/ui/popover";
import { ReminderNotificationHint } from "@/components/reminder-notification-hint";
import { getDeviceTimeZone } from "@/lib/todo-day";
import { reminderLocalDay, type TaskReminder } from "@/lib/todo-reminder-time";

type ReminderInput = { day: string; time: string; zone: string };

export function TaskReminderControl({ reminder, completed, pending, onSave }: {
  reminder: Partial<TaskReminder>;
  completed: boolean;
  pending: boolean;
  onSave: (value: ReminderInput | null) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, startSave] = useTransition();
  const [input, setInput] = useState<ReminderInput>({ day: "", time: "", zone: "" });
  const { reminderAt, reminderZone, reminderTime } = reminder;

  function openEditor(next: boolean) {
    if (next) {
      const zone = reminderZone ?? getDeviceTimeZone();
      setInput({
        day: reminderLocalDay(reminderAt ? new Date(reminderAt) : new Date(), zone),
        time: reminderTime ?? "",
        zone,
      });
    }
    setOpen(next);
  }

  function save(value: ReminderInput | null) {
    startSave(async () => { if (await onSave(value)) setOpen(false); });
  }

  const summary = reminderAt && reminderZone
    ? new Intl.DateTimeFormat("en", {
      dateStyle: "medium", timeStyle: "short", timeZone: reminderZone,
    }).format(new Date(reminderAt))
    : undefined;

  return (
    <Popover open={open} onOpenChange={openEditor}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" className="w-full justify-start gap-3 px-3"
          disabled={completed && !reminderAt}>
          <Bell className="text-muted-foreground" aria-hidden="true" />
          {summary ? `Reminder: ${summary}` : "Set reminder"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Task reminder" className="w-72 space-y-3">
        <fieldset className="space-y-2" disabled={pending || saving || completed}>
          <div className="grid gap-1">
            <label htmlFor="task-reminder-date" className="text-sm">Date</label>
            <Input id="task-reminder-date" type="date" value={input.day}
              onChange={(event) => setInput({ ...input, day: event.target.value })} />
          </div>
          <div className="grid gap-1">
            <label htmlFor="task-reminder-time" className="text-sm">Time</label>
            <Input id="task-reminder-time" type="time" value={input.time}
              onChange={(event) => setInput({ ...input, time: event.target.value })} />
          </div>
          <p className="text-xs text-muted-foreground">{input.zone}</p>
          <Button size="sm" onClick={() => save(input)} disabled={!input.day || !input.time}>Save reminder</Button>
        </fieldset>
        {reminderAt && (
          <Button size="sm" variant="outline" onClick={() => save(null)} disabled={pending || saving}>Clear reminder</Button>
        )}
        {!completed && <ReminderNotificationHint />}
      </PopoverContent>
    </Popover>
  );
}
