"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { Task } from "@/lib/types";
import { reorderTasks } from "@/app/actions";
import { toast } from "sonner";

import { useTouchHold } from "@openoak/shared/hooks/use-touch-hold";
import type { ReorderDirection } from "@openoak/shared/hooks/use-keyboard-reorder";

/**
 * Returns insertion index (0..n) from a clientY coordinate.
 * Scans task elements top-to-bottom; returns the index of the first element
 * whose midpoint is below the cursor (meaning "insert before it").
 * Returns n if cursor is below all midpoints (insert at end).
 */
function calcInsertIndex(list: HTMLDivElement | null, clientY: number, n: number): number {
  const elements = list?.querySelectorAll("[data-task-index]") ?? [];
  for (const el of elements) {
    const rect = el.getBoundingClientRect();
    const elIndex = parseInt(el.getAttribute("data-task-index") ?? "-1");
    if (elIndex < 0) continue;
    if (clientY < rect.top + rect.height / 2) return elIndex;
  }
  return n;
}

export function useTaskDrag(tasks: Task[], onReorder?: (newOrder: Task[]) => void) {
  const router = useRouter();
  const taskIdsKey = tasks.map((task) => task.id).join(",");
  const [orderedState, setOrderedState] = useState(() => ({ sourceKey: taskIdsKey, tasks }));
  const orderedTasks = orderedState.sourceKey === taskIdsKey ? orderedState.tasks : tasks;
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const draggingIndexRef = useRef<number | null>(null);
  const dragOverIndexRef = useRef<number | null>(null);
  const orderedTasksRef = useRef<Task[]>(orderedTasks);
  const listRef = useRef<HTMLDivElement>(null);
  // Keep onReorder in a ref so performReorder (stable callback) always sees the latest value
  const onReorderRef = useRef(onReorder);
  useEffect(() => { onReorderRef.current = onReorder; }, [onReorder]);

  useEffect(() => {
    orderedTasksRef.current = orderedTasks;
  }, [orderedTasks]);

  const startDrag = useCallback((index: number) => {
    draggingIndexRef.current = index;
    setDraggingIndex(index);
  }, []);

  const setDropIndex = useCallback((index: number | null) => {
    dragOverIndexRef.current = index;
    setDragOverIndex(index);
  }, []);

  const clearDragState = useCallback(() => {
    setDraggingIndex(null);
    setDragOverIndex(null);
    draggingIndexRef.current = null;
    dragOverIndexRef.current = null;
  }, []);

  const performReorder = useCallback((fromIndex: number, toIndex: number) => {
    const n = orderedTasksRef.current.length;
    if (fromIndex === toIndex) return;
    if (fromIndex === n - 1 && toIndex >= n) return; // dragging last item to after-last is a no-op
    const current = [...orderedTasksRef.current];
    const [moved] = current.splice(fromIndex, 1);
    // When moving DOWN, splice(fromIndex,1) shifts everything after fromIndex left by 1.
    // toIndex was calculated against the original positions, so subtract 1 to compensate.
    const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
    current.splice(insertAt, 0, moved);
    setOrderedState({ sourceKey: taskIdsKey, tasks: current });
    orderedTasksRef.current = current;
    reorderTasks(current.map((t) => t.id))
      .then((result) => {
        if (result?.error) toast.error(result.error);
      })
      .catch(() => toast.error("Failed to reorder tasks"))
      .finally(() => router.refresh());
    onReorderRef.current?.(current);
  }, [router, taskIdsKey]);

  // Global dragover + drop listeners cover the entire page:
  // header, gaps, add-task-bar area — anywhere outside the sidebar.
  // This replaces per-element onDragOver/onDrop on the task list container
  // and eliminates the "tiny top zone" problem.
  useEffect(() => {
    if (typeof document === "undefined") return;

    const handleDragOver = (e: DragEvent) => {
      if (draggingIndexRef.current === null) return;
      if (e.dataTransfer?.types.includes("application/list-reorder")) return;

      // When over a sidebar drop target, clear the position indicator
      // and let the sidebar handle the cross-list drop.
      if ((e.target as Element | null)?.closest("[data-task-drop-target]")) {
        setDropIndex(null);
        return;
      }

      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";

      const newIndex = calcInsertIndex(listRef.current, e.clientY, orderedTasksRef.current.length);
      if (dragOverIndexRef.current !== newIndex) {
        setDropIndex(newIndex);
      }
    };

    const handleDrop = (e: DragEvent) => {
      if (draggingIndexRef.current === null) return;
      if (e.dataTransfer?.types.includes("application/list-reorder")) return;
      // Let the sidebar handle cross-list drops
      if ((e.target as Element | null)?.closest("[data-task-drop-target]")) return;

      const to = dragOverIndexRef.current;
      if (to === null) return;

      const taskId = e.dataTransfer?.getData("text/plain");
      const from = draggingIndexRef.current;
      if (from === null || !taskId) return;

      const taskAtFrom = orderedTasksRef.current[from];
      if (!taskAtFrom || taskAtFrom.id !== taskId) {
        clearDragState();
        return;
      }

      e.preventDefault();
      performReorder(from, to);
      clearDragState();
    };

    document.addEventListener("dragover", handleDragOver);
    document.addEventListener("drop", handleDrop);
    return () => {
      document.removeEventListener("dragover", handleDragOver);
      document.removeEventListener("drop", handleDrop);
    };
  }, [performReorder, clearDragState, setDropIndex]);

  // Desktop: item is only a drag source; all drop logic is in the global listeners above
  const getItemDragProps = useCallback(
    (index: number) => ({
      draggable: true as const,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.setData("text/plain", orderedTasksRef.current[index]?.id ?? "");
        e.dataTransfer.effectAllowed = "move";
        startDrag(index);
      },
      onDragEnd: clearDragState,
    }),
    [clearDragState, startDrag]
  );

  const getHoldProps = useTouchHold<string>({
    onActivate(taskId) {
      const index = orderedTasksRef.current.findIndex((task) => task.id === taskId);
      if (index < 0) return;
      startDrag(index);
      setDropIndex(index);
    },
    onMove(_taskId, { clientY }) {
      if (draggingIndexRef.current === null) return;
      setDropIndex(calcInsertIndex(listRef.current, clientY, orderedTasksRef.current.length));
    },
    onDrop(taskId) {
      const from = draggingIndexRef.current;
      const to = dragOverIndexRef.current;
      if (from !== null && to !== null && orderedTasksRef.current[from]?.id === taskId) {
        performReorder(from, to);
      }
      clearDragState();
    },
    onCancel: clearDragState,
  });

  function moveTask(taskId: string, direction: ReorderDirection) {
    if (draggingIndexRef.current !== null) return;
    const current = orderedTasksRef.current;
    const from = current.findIndex((task) => task.id === taskId);
    const destination = from + direction;
    if (from < 0 || destination < 0 || destination >= current.length) return;
    performReorder(from, direction === 1 ? destination + 1 : destination);
    return { position: destination + 1, total: current.length };
  }

  return { listRef, orderedTasks, draggingIndex, dragOverIndex, getItemDragProps, getHoldProps, moveTask };
}
