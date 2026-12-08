CREATE TYPE "NoteEditSource" AS ENUM ('mcp', 'web');

ALTER TABLE "NoteEditReceipt"
ADD COLUMN "source" "NoteEditSource" NOT NULL DEFAULT 'mcp';
