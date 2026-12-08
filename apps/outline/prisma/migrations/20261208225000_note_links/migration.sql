CREATE UNIQUE INDEX "Note_ownerId_id_key" ON "Note"("ownerId", "id");

CREATE TABLE "NoteLink" (
    "ownerId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "NoteLink_pkey" PRIMARY KEY ("ownerId", "sourceId", "targetId"),
    CONSTRAINT "NoteLink_ownerId_sourceId_fkey" FOREIGN KEY ("ownerId", "sourceId")
        REFERENCES "Note"("ownerId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "NoteLink_ownerId_targetId_idx" ON "NoteLink"("ownerId", "targetId");
