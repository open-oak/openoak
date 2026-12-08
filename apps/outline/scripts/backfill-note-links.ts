import { Prisma } from "../generated/prisma/client";
import { replaceNoteLinks } from "../lib/note-links";
import { qualifiedPostgresTable } from "../lib/postgres-connection";
import { prisma } from "../lib/prisma";

const table = Prisma.raw(qualifiedPostgresTable("Note"));

try {
  let after = process.argv[2] ?? "";
  let count = 0;
  for (;;) {
    const batch = await prisma.note.findMany({
      where: { id: { gt: after } },
      orderBy: { id: "asc" },
      select: { id: true },
      take: 100,
    });
    if (!batch.length) break;

    for (const { id } of batch) {
      await prisma.$transaction(async (tx) => {
        // Read under the same row lock used by saves and Trash. A concurrent
        // write either precedes this read or replaces the index after it.
        const [note] = await tx.$queryRaw<{ id: string; ownerId: string; body: string }[]>(
          Prisma.sql`SELECT "id", "ownerId", "body" FROM ${table} WHERE "id" = ${id} FOR UPDATE`,
        );
        if (note) await replaceNoteLinks(tx, note);
      });
      after = id;
      count++;
    }
    console.log(`Processed ${count} notes. Resume after ${after}.`);
  }
} finally {
  await prisma.$disconnect();
}
