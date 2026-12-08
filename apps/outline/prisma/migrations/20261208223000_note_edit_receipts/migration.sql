CREATE TABLE "NoteEditReceipt" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "previousRevision" INTEGER,
    "revision" INTEGER NOT NULL,
    "noteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "noteUrl" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL,
    "summary" TEXT NOT NULL,
    "previousBody" TEXT,

    CONSTRAINT "NoteEditReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NoteEditReceipt_ownerId_clientId_operationId_key" ON "NoteEditReceipt"("ownerId", "clientId", "operationId");
CREATE INDEX "NoteEditReceipt_ownerId_noteId_revision_idx" ON "NoteEditReceipt"("ownerId", "noteId", "revision");

ALTER TABLE "NoteEditReceipt" ADD CONSTRAINT "NoteEditReceipt_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "NotesProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Both moves insert the replacement row before deleting the old row.
CREATE FUNCTION "purge_outline_note_receipts"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    note_id TEXT;
    other_table TEXT;
    other_id TEXT;
BEGIN
    IF TG_TABLE_NAME = 'Note' THEN
        note_id := OLD."id";
        other_table := 'NoteTrash';
        other_id := 'noteId';
    ELSE
        note_id := OLD."noteId";
        other_table := 'Note';
        other_id := 'id';
    END IF;

    EXECUTE format(
        'DELETE FROM %1$I."NoteEditReceipt" WHERE "ownerId" = $1 AND "noteId" = $2
         AND NOT EXISTS (SELECT 1 FROM %1$I.%2$I WHERE "ownerId" = $1 AND %3$I = $2)',
        TG_TABLE_SCHEMA, other_table, other_id
    ) USING OLD."ownerId", note_id;

    RETURN NULL;
END;
$$;

CREATE TRIGGER "Note_purge_receipts" AFTER DELETE ON "Note"
FOR EACH ROW EXECUTE FUNCTION "purge_outline_note_receipts"();

CREATE TRIGGER "NoteTrash_purge_receipts" AFTER DELETE ON "NoteTrash"
FOR EACH ROW EXECUTE FUNCTION "purge_outline_note_receipts"();
