import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { folderNameKey } from "@/lib/folder-validation";
import { MAX_NOTE_SORT_ORDER } from "@/lib/note-validation";
import type { OutlineBackup } from "@/lib/notes-backup";
import { prisma } from "@/lib/prisma";
import type { BackupRestoreSummary } from "@/lib/backup-restore-types";
import { serializeSettings } from "@/lib/notes-data";

function* batches<T>(items: T[], size: number) {
  for (let index = 0; index < items.length; index += size) yield items.slice(index, index + size);
}

async function planRestore(tx: Prisma.TransactionClient, ownerId: string, backup: OutlineBackup) {
  const idOwners = new Map<string, Set<string>>();
  function addOwner(id: string, owner: string) {
    const owners = idOwners.get(id) ?? new Set<string>();
    owners.add(owner);
    idOwners.set(id, owners);
  }
  for (const ids of batches([...backup.noteIds], 5000)) {
    const active = await tx.note.findMany({ where: { id: { in: ids } }, select: { id: true, ownerId: true } });
    const trashed = await tx.noteTrash.findMany({ where: { noteId: { in: ids } }, select: { noteId: true, ownerId: true } });
    for (const note of active) addOwner(note.id, note.ownerId);
    for (const note of trashed) addOwner(note.noteId, note.ownerId);
  }
  const alreadyOwned = (note: { id: string }) => idOwners.get(note.id)?.has(ownerId);
  const folders = await tx.folder.findMany({ where: { ownerId }, select: { id: true, nameKey: true } });
  const folderByName = new Map(folders.map((folder) => [folder.nameKey, folder.id]));
  const folderIds = new Map<string, string>();
  const newFolders: Prisma.FolderCreateManyInput[] = [];
  for (const { id, ...folder } of backup.folders) {
    const nameKey = folderNameKey(folder.name);
    let targetId = folderByName.get(nameKey);
    if (!targetId) {
      targetId = randomUUID();
      folderByName.set(nameKey, targetId);
      newFolders.push({ ...folder, ownerId, id: targetId, nameKey });
    }
    folderIds.set(id, targetId);
  }

  const notes = backup.notes.filter((note) => !alreadyOwned(note));
  const trash = backup.deletedNotes.filter((note) => !alreadyOwned(note));
  const summary: BackupRestoreSummary = {
    folders: { added: newFolders.length, existing: backup.folders.length - newFolders.length },
    notes: { added: notes.length, existing: backup.notes.length - notes.length },
    trash: { added: trash.length, existing: backup.deletedNotes.length - trash.length },
    missingFolders: [...notes, ...trash].filter(({ folderId }) => folderId !== null && !folderIds.has(folderId)).length,
  };
  return { summary, newFolders, folderIds, notes, trash, idOwners };
}

export async function previewBackup(ownerId: string, backup: OutlineBackup) {
  return prisma.$transaction(async (tx) => (await planRestore(tx, ownerId, backup)).summary,
    { isolationLevel: "RepeatableRead", timeout: 45_000 });
}

export async function restoreBackup(ownerId: string, backup: OutlineBackup, operationId: string, restoreAppearance: boolean) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const key = { ownerId, operationId };
        const receipt = await tx.backupRestore.findUnique({ where: { ownerId_operationId: key } });
        if (receipt) {
          const profile = await tx.notesProfile.findUniqueOrThrow({ where: { id: ownerId } });
          return { summary: receipt.summary, settings: serializeSettings(profile) };
        }

        const plan = await planRestore(tx, ownerId, backup);
        const profile = await tx.notesProfile.upsert({
          where: { id: ownerId },
          create: { id: ownerId, ...(restoreAppearance ? backup.appearance : {}) },
          update: restoreAppearance ? backup.appearance : {},
        });
        // The receipt commits with the data. A retry returns it even if the notes were later removed.
        await tx.backupRestore.create({ data: { ...key, summary: plan.summary } });
        for (const data of batches(plan.newFolders, 100)) await tx.folder.createMany({ data });

        const targetId = (id: string) => backup.ownerId === ownerId && !plan.idOwners.has(id) ? id : randomUUID();
        const targetFolder = (id: string | null) => id ? (plan.folderIds.get(id) ?? null) : null;
        const { _max } = await tx.note.aggregate({ where: { ownerId }, _max: { sortOrder: true } });
        const ordered = plan.notes.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime());
        const active = ordered.map(({ id, folderId, ...note }, index) => ({
          ...note, ownerId, id: targetId(id), folderId: targetFolder(folderId),
          sortOrder: Math.min((_max.sortOrder ?? -1) + index + 1, MAX_NOTE_SORT_ORDER),
        }));
        for (const data of batches(active, 100)) await tx.note.createMany({ data });

        const trash = plan.trash.map(({ id, folderId, ...note }) => ({
          ...note, ownerId, noteId: targetId(id), folderId: targetFolder(folderId),
        }));
        for (const data of batches(trash, 100)) await tx.noteTrash.createMany({ data });

        return { summary: plan.summary, settings: serializeSettings(profile) };
      }, { isolationLevel: "Serializable", timeout: 45_000 });
    } catch (error) {
      // A concurrent restore or folder creation can change the plan. Read it again.
      if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2034" || error.code === "P2002")) continue;
      throw error;
    }
  }
}
