import type { ColorMode, ThemeId, WallpaperImageId } from "../../../shared/appearance/catalogue";
import type { NoteSnippet } from "./note-snippet";

export type { ColorMode };

export type AccentColor = ThemeId;
export type WallpaperId = "none" | `wp${WallpaperImageId}`;

export interface FolderItem {
  id: string;
  name: string;
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoteItem {
  id: string;
  revision: number;
  title: string;
  /** Null in list metadata; populated only for the active editor note. */
  body: string | null;
  /** Short plain-text preview available in list metadata. */
  excerpt: string;
  snippet?: NoteSnippet;
  color: AccentColor;
  sortOrder: number;
  folderId: string | null;
  folderName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteBacklink {
  id: string;
  title: string;
  excerpt: string;
}

export interface NotesPage {
  items: NoteItem[];
  totalCount: number;
  nextCursor: string | null;
  folders: FolderItem[];
  unfiledCount: number;
  allNotesCount: number;
}

export interface NotesSettings {
  id: string;
  colorMode: ColorMode;
  accentColor: AccentColor;
  wallpaper: WallpaperId;
  wallpaperBlur: boolean;
  glassEnabled: boolean;
  sidebarTransparent: boolean;
  dailyNoteTemplate: string;
}

export interface NotesAppData {
  name: string | null;
  email: string | null;
  settings: NotesSettings;
  folders: FolderItem[];
  unfiledCount: number;
  notes: NoteItem[];
  selectedNote: NoteItem | null;
  totalCount: number;
  nextCursor: string | null;
}

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type NoteConflict = {
  ok: false;
  conflict: true;
  current: { revision: number; title: string; body: string; updatedAt: string };
};

export type NoteWriteFailure = NoteConflict | { ok: false; conflict?: false; error: string };
export type NoteWriteResult<T> = { ok: true; data: T } | NoteWriteFailure;

export type NoteSwitchOption = Pick<NoteItem, "id" | "title" | "folderId" | "folderName">;
