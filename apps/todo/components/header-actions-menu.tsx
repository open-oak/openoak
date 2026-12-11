"use client";

import {
  MoreVertical, ArrowUpDown, Paintbrush, Trash2, CheckSquare, Share2,
  ArrowDown, ArrowUp,
} from "lucide-react";
import { useState, useTransition, useRef } from "react";
import { downloadTodoExport } from "@/lib/download-export";
import { deleteList } from "@/app/actions";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useAppStore } from "@/store/app-store";
import type { SmartListType, SortOption, SortDirection } from "@/lib/types";
import { ActionsMenu, type ActionsMenuGroup } from "@openoak/shared/chrome/actions-menu";
import { notify } from "@openoak/shared/chrome/toaster";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ListSharingDialog } from "@/components/list-sharing-dialog";

const DEFAULT_DIR: Record<SortOption, SortDirection> = {
  created: "desc",
  alpha: "asc",
  importance: "desc",
  due: "asc",
  custom: "desc",
};

export default function HeaderActionsMenu({
  listId,
  allowSort = true,
  allowAppearance = true,
  showDelete = false,
  triggerClassName,
  currentBg,
  currentTheme,
  smartListType,
}: {
  allowSort?: boolean;
  allowAppearance?: boolean;
  currentBg?: string | null;
  currentTheme?: string | null;
  listId?: string;
  smartListType?: SmartListType;
  showDelete?: boolean;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();
  const setLists = useAppStore((s) => s.setLists);
  const lists = useAppStore((s) => s.lists);
  const setSortPreference = useAppStore((s) => s.setSortPreference);
  const storedSortPreference = useAppStore((s) => s.sortPreferences[pathname]);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showSharing, setShowSharing] = useState(false);
  void currentBg;
  void currentTheme;
  void smartListType;

  const sortParam = searchParams.get("sort");
  const dirParam = searchParams.get("dir");
  const currentSort: SortOption =
    sortParam === "alpha" || sortParam === "importance" || sortParam === "created" || sortParam === "due" || sortParam === "custom"
      ? sortParam
      : (storedSortPreference?.sort ?? "created");
  const sortFromParam =
    sortParam === "alpha" || sortParam === "importance" || sortParam === "created" || sortParam === "due" || sortParam === "custom";
  const currentDir: SortDirection =
    dirParam === "asc" || dirParam === "desc"
      ? dirParam
      : (sortFromParam ? DEFAULT_DIR[currentSort] : (storedSortPreference?.dir ?? DEFAULT_DIR[currentSort]));

  const setSort = (sort: SortOption) => {
    const nextDir = sort === "custom"
      ? "desc"
      : (sort === currentSort
          ? currentDir === "desc" ? "asc" : "desc"
          : DEFAULT_DIR[sort] ?? "asc");
    setSortPreference(pathname, { sort, dir: nextDir });

    const params = new URLSearchParams(searchParams.toString());
    if (sort === "custom") {
      params.set("sort", "custom");
      params.delete("dir");
    } else {
      if (sort === "created") {
        params.delete("sort");
      } else {
        params.set("sort", sort);
      }
      const newDir = nextDir;
      if (newDir === "desc") {
        params.delete("dir");
      } else {
        params.set("dir", newDir);
      }
    }
    const query = params.toString();
    router.push(query ? `?${query}` : window.location.pathname);
  };

  const toggleDirection = () => {
    const params = new URLSearchParams(searchParams.toString());
    const newDir = currentDir === "desc" ? "asc" : "desc";
    setSortPreference(pathname, { sort: currentSort, dir: newDir });
    if (newDir === "desc") {
      params.delete("dir");
    } else {
      params.set("dir", newDir);
    }
    const query = params.toString();
    router.push(query ? `?${query}` : window.location.pathname);
  };

  const handleDelete = () => {
    if (!listId) return;
    const previousLists = lists;
    setShowDeleteConfirm(false);
    setLists(lists.filter((l) => l.id !== listId));
    router.push("/tasks");
    startTransition(async () => {
      const result = await deleteList(listId);
      if (result?.error) {
        setLists(previousLists);
        notify.error(result.error);
      }
      router.refresh();
    });
  };

  const sortOptions = [
    { value: "custom", label: "Custom order" },
    { value: "created", label: "Date created" },
    { value: "due", label: "Due date" },
    { value: "alpha", label: "Alphabetically" },
    { value: "importance", label: "Importance" },
  ] satisfies { value: SortOption; label: string }[];

  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeList = listId ? lists.find((list) => list.id === listId) : null;

  async function downloadList(format: "markdown" | "csv") {
    if (!listId) return;
    try {
      await downloadTodoExport(`/api/export/list/${encodeURIComponent(listId)}?format=${format}`, format === "csv" ? "list.csv" : "list.md");
      notify.success("List exported.");
    } catch (error) {
      notify.error(error instanceof Error ? error.message : "Could not export the list.");
    }
  }

  const openAppearancePicker = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    window.dispatchEvent(new CustomEvent("open-appearance-picker", {
      detail: rect ? { top: rect.bottom, right: window.innerWidth - rect.right } : null,
    }));
  };

  const sortGroups: ActionsMenuGroup[] = [
    {
      id: "sort-by",
      label: "Sort by",
      items: sortOptions.map(({ value, label }) => ({
        label,
        active: currentSort === value,
        onSelect: () => setSort(value),
      })),
    },
  ];
  if (currentSort !== "custom") {
    sortGroups.push({
      id: "direction",
      items: [{
        label: currentDir === "asc" ? "Ascending" : "Descending",
        icon: currentDir === "asc" ? <ArrowUp /> : <ArrowDown />,
        onSelect: toggleDirection,
      }],
    });
  }

  const listGroups: ActionsMenuGroup[] = [];
  if (listId) {
    listGroups.push({
      id: "output",
      items: [
        { label: "Export as Markdown", onSelect: () => void downloadList("markdown") },
        { label: "Export as CSV", onSelect: () => void downloadList("csv") },
        { label: "Print list", onSelect: () => window.open(`/print/list/${encodeURIComponent(listId)}`, "_blank", "noopener") },
      ],
    });
    if (activeList?.kind === "CUSTOM") {
      listGroups.push({
        id: "sharing",
        label: "Sharing",
        items: [{
          label: activeList.accessLevel === "owner" ? "Share & members" : "Sharing & owner",
          icon: <Share2 />,
          onSelect: () => setShowSharing(true),
        }],
      });
    }
    if (showDelete && activeList?.accessLevel === "owner") {
      listGroups.push({
        id: "delete",
        items: [{ label: "Delete list", icon: <Trash2 />, destructive: true, onSelect: () => setShowDeleteConfirm(true) }],
      });
    }
  }

  const appearanceGroup: ActionsMenuGroup = {
    id: "appearance",
    label: "Appearance",
    items: [{ label: "Theme & background", icon: <Paintbrush />, onSelect: openAppearancePicker }],
  };
  const groups: ActionsMenuGroup[] = [
    {
      id: "view",
      label: "View",
      items: [
        ...(allowSort ? [{ label: "Sort", icon: <ArrowUpDown />, groups: sortGroups }] : []),
        {
          label: "Multi-select",
          icon: <CheckSquare />,
          onSelect: () => window.dispatchEvent(new Event("open-multi-select-mode")),
        },
      ],
    },
    ...(allowAppearance ? [appearanceGroup] : []),
    ...listGroups,
  ];

  return (
    <>
      <ActionsMenu
        label="List options"
        groups={groups}
        trigger={
          <Button ref={triggerRef} type="button" variant="ghost" size="icon-touch" className={cn(triggerClassName, "size-10")} aria-label="List options">
            <MoreVertical className="size-5" aria-hidden="true" />
          </Button>
        }
      />

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete list?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all tasks in the list. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {listId && (
        <ListSharingDialog
          listId={listId}
          open={showSharing}
          onOpenChange={setShowSharing}
          onClosedFocus={() => triggerRef.current?.focus()}
        />
      )}
    </>
  );
}
