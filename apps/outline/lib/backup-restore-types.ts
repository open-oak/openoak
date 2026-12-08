export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const BACKUP_TOO_LARGE = "The OpenOutline backup is too large. The limit is 32 MiB.";

export type BackupRestoreSummary = {
  folders: { added: number; existing: number };
  notes: { added: number; existing: number };
  trash: { added: number; existing: number };
  missingFolders: number;
};
