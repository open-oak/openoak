"use client";

import { Archive, Download, Paintbrush, Settings, Trash2, Users } from "lucide-react";
import { ActionsMenuContent, type ActionsMenuGroup, type ActionsMenuItem } from "@openoak/shared/chrome/actions-menu";

export function BoardMenu({
  boardCount, canDelete = true, onShare, onExport, onArchive,
  onAppearance,
  onDeleteBoard,
  onSettings,
}: {
  boardCount: number; canDelete?: boolean; onShare?: () => void; onExport?: () => void; onArchive?: () => void;
  onAppearance: () => void;
  onDeleteBoard: () => void;
  onSettings: () => void;
}) {
  const boardItems: ActionsMenuItem[] = [];
  if (onShare) boardItems.push({ label: "Share board", icon: <Users />, onSelect: onShare });
  if (onArchive) boardItems.push({ label: "Archive", icon: <Archive />, onSelect: onArchive });
  if (onExport) boardItems.push({ label: "Export this board", icon: <Download />, onSelect: onExport });
  boardItems.push({ label: "Settings", icon: <Settings />, onSelect: onSettings });

  const groups: ActionsMenuGroup[] = [
    {
      id: "appearance",
      label: "Appearance",
      items: [{ label: "Theme & background", icon: <Paintbrush />, onSelect: onAppearance }],
    },
    { id: "board", label: "Board", items: boardItems },
  ];
  if (canDelete) {
    groups.push({
      id: "delete",
      items: [{
        label: boardCount > 1 ? "Delete board" : "Reset board",
        icon: <Trash2 />,
        destructive: true,
        onSelect: onDeleteBoard,
      }],
    });
  }

  return <ActionsMenuContent label="Board actions" groups={groups} />;
}
