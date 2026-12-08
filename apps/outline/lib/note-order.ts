import { Prisma } from "../generated/prisma/client.ts";
import { NOTE_RANK_STEP, rankBetween, rebalanceRankStep } from "./note-ranks.ts";
import { postgresSchemaName, qualifiedPostgresTable } from "./postgres-connection.ts";

export type NoteMove = {
  id: string;
  anchorId: string;
  edge: "before" | "after";
};

// Take this lock before reading ranks, in a read-committed transaction. All
// rank writers for this owner share it, including imports and Trash restore.
export async function lockNoteOrder(tx: Prisma.TransactionClient, ownerId: string) {
  const key = JSON.stringify(["outline-note-order", postgresSchemaName(), ownerId]);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

async function rebalanceNoteOrder(tx: Prisma.TransactionClient, ownerId: string, appendSpace?: number) {
  const table = Prisma.raw(qualifiedPostgresTable("Note"));
  const count = await tx.note.count({ where: { ownerId } });
  const step = rebalanceRankStep(count, appendSpace);
  if (!step) throw new Error("No space for note ranks.");
  // Rank changes leave content timestamps (and any content revisions) alone.
  await tx.$executeRaw`
    WITH ranks AS (
      SELECT id, (row_number() OVER (ORDER BY "sortOrder", "createdAt", id) - 1) * ${step} AS rank
      FROM ${table}
      WHERE "ownerId" = ${ownerId}
    )
    UPDATE ${table} AS note SET "sortOrder" = ranks.rank
    FROM ranks WHERE note.id = ranks.id AND note."ownerId" = ${ownerId}
      AND note."sortOrder" <> ranks.rank
  `;
}

/** Reserve an append range. The caller must hold the owner lock. */
export async function firstAppendRank(tx: Prisma.TransactionClient, ownerId: string, count = 1) {
  const readMax = async () => (await tx.note.aggregate({
    where: { ownerId },
    _max: { sortOrder: true },
  }))._max.sortOrder;

  let maximum = await readMax();
  const space = count * NOTE_RANK_STEP;
  if (rankBetween(maximum, null, space) === null) {
    await rebalanceNoteOrder(tx, ownerId, space);
    maximum = await readMax();
    if (rankBetween(maximum, null, space) === null) {
      throw new Error("No space for note ranks.");
    }
  }
  return maximum === null ? 0 : maximum + NOTE_RANK_STEP;
}

/** Place a note immediately next to an owned anchor in the global order. */
export async function moveNoteInOrder(tx: Prisma.TransactionClient, ownerId: string, move: NoteMove) {
  if (!move || typeof move.id !== "string" || typeof move.anchorId !== "string" ||
      !move.id || !move.anchorId || move.id === move.anchorId ||
      (move.edge !== "before" && move.edge !== "after")) return false;

  await lockNoteOrder(tx, ownerId);
  const table = Prisma.raw(qualifiedPostgresTable("Note"));
  const before = move.edge === "before";
  const comparison = before ? Prisma.sql`<` : Prisma.sql`>`;
  const order = before
    ? Prisma.sql`"sortOrder" DESC, "createdAt" DESC, id DESC`
    : Prisma.sql`"sortOrder", "createdAt", id`;
  const readBounds = async () => {
    const [bounds] = await tx.$queryRaw<{ anchor: number; neighbour: number | null }[]>`
      SELECT anchor."sortOrder" AS anchor, neighbour."sortOrder" AS neighbour
      FROM ${table} AS anchor
      JOIN ${table} AS moving ON moving."ownerId" = anchor."ownerId" AND moving.id = ${move.id}
      LEFT JOIN LATERAL (
        SELECT "sortOrder" FROM ${table}
        WHERE "ownerId" = anchor."ownerId" AND id <> moving.id
          AND ("sortOrder", "createdAt", id) ${comparison} (anchor."sortOrder", anchor."createdAt", anchor.id)
        ORDER BY ${order}
        LIMIT 1
      ) AS neighbour ON true
      WHERE anchor."ownerId" = ${ownerId} AND anchor.id = ${move.anchorId}
    `;
    return bounds;
  };
  const getRank = ({ anchor, neighbour }: NonNullable<Awaited<ReturnType<typeof readBounds>>>) =>
    before ? rankBetween(neighbour, anchor) : rankBetween(anchor, neighbour);

  let bounds = await readBounds();
  if (!bounds) return false;
  let rank = getRank(bounds);
  if (rank === null) {
    await rebalanceNoteOrder(tx, ownerId);
    bounds = await readBounds();
    if (!bounds) return false;
    rank = getRank(bounds);
    if (rank === null) throw new Error("No space between note ranks.");
  }

  return (await tx.$executeRaw`
    UPDATE ${table} SET "sortOrder" = ${rank}
    WHERE "ownerId" = ${ownerId} AND id = ${move.id}
  `) === 1;
}
