import { Prisma } from "../generated/prisma/client";
import { dailyNoteTitle } from "./daily-date";
import { folderNameKey } from "./folder-validation";
import { MAX_NOTE_SORT_ORDER } from "./note-validation";
import { prepareNoteBody } from "./note-write";
import { prisma } from "./prisma";

const FOLDER_NAME = "Daily notes";
const include = { folder: { select: { id: true, name: true } } } as const;

export async function openDailyNote(ownerId: string, dailyDate: Date, create = false) {
  const where = { ownerId_dailyDate: { ownerId, dailyDate } };

  // Read active notes and Trash in the same snapshot. Moving a note between
  // tables must never make the date appear free during a concurrent request.
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const note = await tx.note.findUnique({ where, include });
        if (note) return { status: "found", note } as const;
        const trashed = await tx.noteTrash.findUnique({ where, select: { id: true } });
        if (trashed) return { status: "trashed" } as const;
        if (!create) return { status: "not_found" } as const;

        const profile = await tx.notesProfile.upsert({
          where: { id: ownerId }, create: { id: ownerId }, update: {},
          select: { dailyNoteTemplate: true, accentColor: true },
        });
        const nameKey = folderNameKey(FOLDER_NAME);
        const folder = await tx.folder.upsert({
          where: { ownerId_nameKey: { ownerId, nameKey } },
          create: { name: FOLDER_NAME, nameKey, ownerId },
          update: {},
          select: { id: true },
        });
        const maximum = await tx.note.aggregate({ where: { ownerId }, _max: { sortOrder: true } });
        const created = await tx.note.create({
          data: {
            ownerId,
            dailyDate,
            folderId: folder.id,
            title: dailyNoteTitle(dailyDate),
            body: await prepareNoteBody(profile.dailyNoteTemplate),
            color: profile.accentColor,
            sortOrder: Math.min((maximum._max.sortOrder ?? -1) + 1, MAX_NOTE_SORT_ORDER),
          },
          include,
        });
        return { status: "found", note: created } as const;
      }, { isolationLevel: "RepeatableRead" });
    } catch (error) {
      // A concurrent request can win the note, folder, or profile insert.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)
        || !["P2002", "P2034"].includes(error.code) || attempt >= 4) throw error;
    }
  }
}
