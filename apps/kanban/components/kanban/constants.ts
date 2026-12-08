import { THEMES } from "../../../../shared/appearance/catalogue";
import type { ListIconId } from "@/lib/kanban-data";

export type { ColorMode } from "../../../../shared/appearance/catalogue";
export type SyncStatus = "loading" | "saving" | "synced" | "offline" | "conflict";

export const LEGACY_STORAGE_KEY = "open-kanban-cards";
export const BOARDS_KEY = "open-kanban-boards";
export const ACTIVE_BOARD_KEY = "open-kanban-active-board";
export const THEME_KEY = "open-kanban-theme";
export const MODE_KEY = "open-kanban-mode";
export const GLASS_KEY = "open-kanban-glass";
export const WALLPAPER_KEY = "open-kanban-wallpaper";
export const WALLPAPER_BLUR_KEY = "open-kanban-wallpaper-blur";
export const SIDEBAR_KEY = "open-kanban-sidebar";
export const OFFLINE_QUEUE_KEY_PREFIX = "open-kanban-offline-operations";

export const licenses = [
  { name: "Next.js", version: "16.1.6", license: "MIT", author: "Vercel, Inc." },
  { name: "React", version: "19.2.3", license: "MIT", author: "Meta Platforms, Inc." },
  { name: "Tailwind CSS", version: "4.x", license: "MIT", author: "Tailwind Labs, Inc." },
  { name: "Prisma", version: "7.5.0", license: "Apache 2.0", author: "Prisma Data, Inc." },
  { name: "Better Auth", version: "1.5.4", license: "MIT", author: "Better Auth" },
  { name: "lucide-react", version: "0.577.0", license: "ISC", author: "Lucide Contributors" },
  { name: "clsx", version: "2.x", license: "MIT", author: "Luke Edwards" },
  { name: "tailwind-merge", version: "3.5.0", license: "MIT", author: "Dany Castillo" },
];

export const listColors = THEMES;

export const listIcons: { id: ListIconId; label: string }[] = [
  { id: "circle", label: "Circle" },
  { id: "clock", label: "Clock" },
  { id: "check", label: "Check" },
  { id: "flag", label: "Flag" },
  { id: "briefcase", label: "Briefcase" },
  { id: "star", label: "Star" },
  { id: "calendar", label: "Calendar" },
  { id: "todo", label: "Todo" },
];
