ALTER TABLE "NotesProfile" ADD COLUMN "dailyNoteTemplate" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Note" ADD COLUMN "dailyDate" DATE;
ALTER TABLE "NoteTrash" ADD COLUMN "dailyDate" DATE;

CREATE UNIQUE INDEX "Note_ownerId_dailyDate_key" ON "Note"("ownerId", "dailyDate");
CREATE UNIQUE INDEX "NoteTrash_ownerId_dailyDate_key" ON "NoteTrash"("ownerId", "dailyDate");
