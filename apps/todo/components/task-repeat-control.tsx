"use client";

import { useState } from "react";
import { Repeat } from "lucide-react";
import { Button } from "@openoak/shared/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@openoak/shared/ui/popover";
import { MAX_REPEAT_INTERVAL, WEEKDAYS, type RepeatRule } from "@/lib/todo-recurrence";

const presets: { label: string; rule: RepeatRule }[] = [
  { label: "Daily", rule: { frequency: "daily", interval: 1 } },
  { label: "Weekdays", rule: { frequency: "weekly", interval: 1, weekdays: WEEKDAYS } },
  { label: "Weekly", rule: { frequency: "weekly", interval: 1 } },
  { label: "Monthly", rule: { frequency: "monthly", interval: 1 } },
  { label: "Yearly", rule: { frequency: "yearly", interval: 1 } },
];
const units = { daily: "days", weekly: "weeks", monthly: "months", yearly: "years" } as const;
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function describeRepeat(rule: RepeatRule) {
  const match = presets.find((preset) => (
    rule.frequency === preset.rule.frequency && rule.interval === 1
    && String(rule.weekdays) === String(preset.rule.weekdays)
  ));
  if (match) return match.label;
  const unit = units[rule.frequency];
  return `Every ${rule.interval} ${rule.interval === 1 ? unit.slice(0, -1) : unit}`;
}

export function TaskRepeatControl({ rule, canSkip, disabled, onSave, onSkip }: {
  rule: RepeatRule | null;
  canSkip: boolean;
  disabled: boolean;
  onSave: (rule: RepeatRule | null) => void;
  onSkip: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [frequency, setFrequency] = useState<RepeatRule["frequency"]>("daily");
  const [interval, setInterval] = useState("1");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const validInterval = /^\d+$/.test(interval) && Number(interval) >= 1 && Number(interval) <= MAX_REPEAT_INTERVAL;

  function save(nextRule: RepeatRule | null) {
    onSave(nextRule);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={(next) => {
      setOpen(next);
      if (next) setCustom(false);
    }}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} className="flex w-full items-center gap-3 rounded-lg border p-3 text-left text-sm hover:bg-accent/50 disabled:opacity-50">
          <Repeat aria-hidden="true" className="size-5 text-muted-foreground" />
          <span>Repeat{rule ? `: ${describeRepeat(rule)}` : ""}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid gap-1 p-2">
        {custom ? (
          <form className="grid gap-3 p-1" onSubmit={(event) => {
            event.preventDefault();
            if (!validInterval) return;
            save({
              frequency,
              interval: Number(interval),
              ...(frequency === "weekly" && weekdays.length > 0 && { weekdays }),
              ...(frequency === "weekly" && rule?.weekStartsOn !== undefined && { weekStartsOn: rule.weekStartsOn }),
              ...((frequency === "monthly" || frequency === "yearly") && rule?.dayOfMonth !== undefined && { dayOfMonth: rule.dayOfMonth }),
            });
          }}>
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="repeat-interval">Every</label>
              <input id="repeat-interval" type="number" min="1" max={MAX_REPEAT_INTERVAL} required value={interval}
                onChange={(event) => setInterval(event.target.value)} className="w-16 rounded border bg-background p-2" />
              <select aria-label="Repeat unit" value={frequency} onChange={(event) => setFrequency(event.target.value as RepeatRule["frequency"])}
                className="min-w-0 flex-1 rounded border bg-background p-2">
                {Object.entries(units).map(([value, unit]) => <option key={value} value={value}>{unit}</option>)}
              </select>
            </div>
            {frequency === "weekly" && (
              <fieldset className="grid grid-cols-2 gap-2 text-sm">
                <legend className="mb-2">Repeat on</legend>
                {[...WEEKDAYS, 6, 0].map((day) => (
                  <label key={day} className="flex items-center gap-2">
                    <input type="checkbox" checked={weekdays.includes(day)} onChange={(event) => {
                      const checked = event.target.checked;
                      setWeekdays((current) => checked ? [...current, day] : current.filter((value) => value !== day));
                    }} />
                    {days[day]}
                  </label>
                ))}
                {!weekdays.length && <p className="col-span-2 text-xs text-muted-foreground">Uses the due date’s weekday.</p>}
              </fieldset>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCustom(false)}>Back</Button>
              <Button type="submit" disabled={!validInterval}>Save repeat</Button>
            </div>
          </form>
        ) : (
          <>
            {presets.map(({ label, rule: preset }) => (
              <Button key={label} type="button" variant="ghost" className="justify-start" onClick={() => save(preset)}>{label}</Button>
            ))}
            <Button type="button" variant="ghost" className="justify-start" onClick={() => {
              setFrequency(rule?.frequency ?? "daily");
              setInterval(String(rule?.interval ?? 1));
              setWeekdays(rule?.weekdays ?? []);
              setCustom(true);
            }}>Custom</Button>
            {rule && (
              <div className="grid gap-1 border-t pt-1">
                {canSkip && <Button type="button" variant="ghost" className="justify-start" onClick={() => {
                  onSkip();
                  setOpen(false);
                }}>Skip this occurrence</Button>}
                <Button type="button" variant="ghost" className="justify-start" onClick={() => save(null)}>Stop repeating</Button>
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
