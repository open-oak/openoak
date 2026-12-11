"use client";

import { Check, Trash2 } from "lucide-react";
import type { KanbanList } from "@/lib/kanban-data";
import { cn } from "@openoak/shared/lib/utils";
import { Button } from "@openoak/shared/ui/button";
import { PopoverContent } from "@openoak/shared/ui/popover";
import { listColors, listIcons } from "./constants";
import { ListIcon } from "./primitives";

export function ListStyleMenu({
  list,
  canDelete,
  done,
  onToggleDone,
  onUpdate,
  onDelete,
}: {
  list: KanbanList;
  canDelete: boolean;
  done: boolean;
  onToggleDone?: () => void;
  onUpdate: (updates: Partial<KanbanList>) => void;
  onDelete: () => void;
}) {
  return (
    <PopoverContent align="start" className="w-[min(17rem,calc(100vw-1rem))]" aria-label={`${list.name} style`} onMouseDown={(event) => event.stopPropagation()}>
      <div className="style-menu-section">
        <p className="popover-label">Icon</p>
        <div className="icon-choice-grid">
          {listIcons.map((option) => (
            <button
              key={option.id}
              type="button"
              className={cn("icon-choice", list.icon === option.id && "selected")}
              onClick={() => onUpdate({ icon: option.id })}
              aria-label={`${option.label} icon`}
              aria-pressed={list.icon === option.id}
              title={option.label}
            >
              <ListIcon icon={option.id} />
            </button>
          ))}
        </div>
      </div>

      <div className="style-menu-section">
        <p className="popover-label">Color</p>
        <div className="color-choice-grid">
          {listColors.map((color) => (
            <button
              key={color.id}
              type="button"
              className={cn("color-choice", list.color === color.id && "selected")}
              data-list-color={color.id}
              onClick={() => onUpdate({ color: color.id })}
              aria-label={`${color.label} color`}
              aria-pressed={list.color === color.id}
              title={color.label}
            />
          ))}
        </div>
      </div>

      {onToggleDone && <Button type="button" variant="ghost" className="w-full justify-start" onClick={onToggleDone}>
        <Check className="size-4" aria-hidden="true" />
        <span>{done ? "Unmark as done list" : "Mark as done list"}</span>
      </Button>}

      <Button type="button" variant="destructive" className="w-full justify-start" onClick={onDelete} disabled={!canDelete}>
        <Trash2 className="size-4" aria-hidden="true" />
        <span>{canDelete ? "Delete list" : "One list required"}</span>
      </Button>
    </PopoverContent>
  );
}
