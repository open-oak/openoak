CREATE TABLE "BackupRestore" (
  "ownerId" TEXT NOT NULL REFERENCES "NotesProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "operationId" TEXT NOT NULL,
  "summary" JSONB NOT NULL,
  PRIMARY KEY ("ownerId", "operationId")
);
