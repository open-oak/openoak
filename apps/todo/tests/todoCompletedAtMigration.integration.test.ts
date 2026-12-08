import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";
import { postgresConnectionConfig } from "@/lib/postgres-connection";

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;

it.runIf(Boolean(databaseUrl))("backfills completion time from the previous Task schema", async () => {
  const client = new pg.Client(postgresConnectionConfig(databaseUrl!));
  const schema = `todo_completion_${randomUUID().replaceAll("-", "")}`;
  const migration = await readFile(new URL(
    "../prisma/migrations/20261208080000_task_completed_at/migration.sql", import.meta.url,
  ), "utf8");

  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`
      CREATE TABLE "Task" (
        "id" TEXT PRIMARY KEY,
        "isCompleted" BOOLEAN NOT NULL DEFAULT false,
        "updatedAt" TIMESTAMP(3) NOT NULL
      );
      INSERT INTO "Task" VALUES
        ('closed', true, '2026-10-12 08:15:12.345'),
        ('open', false, '2026-10-12 08:15:12.345');
    `);

    await client.query(migration);

    const { rows } = await client.query(`
      SELECT "id", "completedAt"::text, "updatedAt"::text
      FROM "Task"
      ORDER BY "id"
    `);
    expect(rows).toEqual([
      { id: "closed", completedAt: "2026-10-12 08:15:12.345", updatedAt: "2026-10-12 08:15:12.345" },
      { id: "open", completedAt: null, updatedAt: "2026-10-12 08:15:12.345" },
    ]);
  } finally {
    try {
      await client.query("ROLLBACK");
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.end();
    }
  }
});
