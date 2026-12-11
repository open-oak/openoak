"use client";

import { GripVertical, Layers3, Plus } from "lucide-react";
import { EmptyState } from "@openoak/shared/chrome/empty-state";
import { Button } from "@openoak/shared/ui/button";
import { Input } from "@openoak/shared/ui/input";
import type { DropPosition } from "@/lib/kanban-board";
import type { KanbanList, Task } from "@/lib/kanban-data";
import { cn } from "@openoak/shared/lib/utils";
import { Popover, PopoverTrigger } from "@openoak/shared/ui/popover";
import { ListStyleMenu } from "./list-style-menu";
import { ListIcon } from "./primitives";
import { TaskCard, type TaskDragHandlers } from "./task-card";

export type ColumnDropTarget = {
  listId: string;
  taskId: string | null;
  position: DropPosition;
};

export function BoardColumn({
  list,
  tasks,
  done,
  onToggleDone,
  index,
  glass,
  canDeleteList,
  styleMenuOpen,
  dragOver,
  listDragging,
  draggingTaskId,
  dropTarget,
  newTaskTitle,
  drag,
  onToggleStyleMenu,
  onUpdateList,
  onDeleteList,
  onNewTaskTitleChange,
  onAddTask,
  onCreateDetailedTask,
  onOpenTask,
  onReorderTask,
  onMoveTaskAcrossLists,
  onListDragStart,
  onListDragOver,
  onListDragLeave,
  onListDrop,
  onDropAtEnd,
}: {
  list: KanbanList;
  tasks: Task[];
  done: boolean;
  onToggleDone?: () => void;
  index: number;
  glass: boolean;
  canDeleteList: boolean;
  styleMenuOpen: boolean;
  dragOver: boolean;
  listDragging: boolean;
  draggingTaskId: string | null;
  dropTarget: ColumnDropTarget | null;
  newTaskTitle: string;
  drag: TaskDragHandlers;
  onToggleStyleMenu: (listId: string) => void;
  onUpdateList: (listId: string, updates: Partial<KanbanList>) => void;
  onDeleteList: (listId: string) => void;
  onNewTaskTitleChange: (listId: string, value: string) => void;
  onAddTask: (listId: string, event: React.FormEvent) => void;
  onCreateDetailedTask: (listId: string) => void;
  onOpenTask: (taskId: string) => void;
  onReorderTask: (event: React.KeyboardEvent, taskId: string) => void;
  onMoveTaskAcrossLists: (taskId: string, offset: number) => void;
  onListDragStart: (event: React.DragEvent<HTMLElement>, listId: string) => void;
  onListDragOver: (event: React.DragEvent<HTMLElement>, listId: string) => void;
  onListDragLeave: (event: React.DragEvent<HTMLElement>) => void;
  onListDrop: (event: React.DragEvent<HTMLElement>, listId: string) => void;
  onDropAtEnd: (event: React.DragEvent<HTMLElement>, listId: string) => void;
}) {
  const dropAtEnd = dropTarget?.listId === list.id && dropTarget.taskId === null;

  return (
    <section
      id={`list-${list.id}`}
      data-list-id={list.id}
      data-list-color={list.color}
      className={cn("column-panel openoak-drag-item", dragOver && "column-drag-over", glass ? "app-panel-glass" : "app-panel-solid")}
      data-dragging={listDragging || undefined}
      style={{ animationDelay: `${index * 55}ms` }}
      aria-labelledby={`${list.id}-title`}
      draggable
      onDragStart={(event) => onListDragStart(event, list.id)}
      onDragEnd={drag.onDragEnd}
      onDragOver={(event) => onListDragOver(event, list.id)}
      onDragLeave={onListDragLeave}
      onDrop={(event) => onListDrop(event, list.id)}
    >
      <div className="column-header">
        <div className="list-icon-wrap">
          <Popover open={styleMenuOpen} onOpenChange={(open) => { if (open !== styleMenuOpen) onToggleStyleMenu(list.id); }}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="icon-touch"
                variant="ghost"
                className="list-icon-button"
                aria-label={`Style ${list.name}`}
                title="Style list"
              >
                <ListIcon icon={list.icon} />
              </Button>
            </PopoverTrigger>
          {styleMenuOpen && (
            <ListStyleMenu
              list={list}
              canDelete={canDeleteList}
              done={done}
              onToggleDone={onToggleDone}
              onUpdate={(updates) => onUpdateList(list.id, updates)}
              onDelete={() => onDeleteList(list.id)}
            />
          )}
          </Popover>
        </div>
        <div className="list-header-main">
          <label className="sr-only" htmlFor={`${list.id}-title`}>
            List name
          </label>
          <Input id={`${list.id}-title`} value={list.name} onChange={(event) => onUpdateList(list.id, { name: event.target.value })} className="list-name-input" />
        </div>
        <span className="count-badge">{tasks.length}</span>
        <GripVertical className="size-4 list-drag-handle" aria-hidden="true" />
      </div>

      <div
        className="card-list"
        role={tasks.length ? "list" : "group"}
        aria-label={`${list.name} tasks`}
        onDragOver={(event) => onDropAtEnd(event, list.id)}
      >
        {tasks.length === 0 ? (
          <EmptyState
            className="border border-border/80 bg-card/70"
            icon={<Layers3 />}
            title="No tasks yet"
            description="Add a task or move one here."
            action={{ label: "Add a task", onClick: () => onCreateDetailedTask(list.id) }}
          />
        ) : (
          tasks.map((task, taskIndex) => (
            <TaskCard
              key={task.id}
              task={task}
              done={done}
              index={taskIndex}
              total={tasks.length}
              listName={list.name}
              dragging={draggingTaskId === task.id}
              dropIndicator={dropTarget?.taskId === task.id ? dropTarget.position : dropAtEnd && taskIndex === tasks.length - 1 ? "after" : null}
              drag={drag}
              onOpen={onOpenTask}
              onReorder={onReorderTask}
              onMoveAcrossLists={onMoveTaskAcrossLists}
            />
          ))
        )}
      </div>

      <form className="column-add-form" onSubmit={(event) => onAddTask(list.id, event)}>
        <label className="sr-only" htmlFor={`new-task-${list.id}`}>
          Add task to {list.name}
        </label>
        <Button className="task-add-button" variant="ghost" size="icon-touch" type="submit" aria-label={`Add task to ${list.name}`}>
          <Plus className="size-4" aria-hidden="true" />
        </Button>
        <Input
          id={`new-task-${list.id}`}
          value={newTaskTitle}
          onChange={(event) => onNewTaskTitleChange(list.id, event.target.value)}
          placeholder="Add a task"
          className="flex-1 border-0 bg-transparent px-1 dark:bg-transparent"
          maxLength={255}
        />
      </form>
    </section>
  );
}
