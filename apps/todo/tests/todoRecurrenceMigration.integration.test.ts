import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";
import { postgresConnectionConfig } from "@/lib/postgres-connection";

const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;

it.runIf(Boolean(databaseUrl))("keeps old tasks and requires a due date for repeat rules", async () => {
  const client = new pg.Client(postgresConnectionConfig(databaseUrl!));
  const schema = `todo_repeat_${randomUUID().replaceAll("-", "")}`;
  const migration = await readFile(new URL(
    "../prisma/migrations/20261208110000_task_recurrence/migration.sql", import.meta.url,
  ), "utf8");

  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    await client.query(`
      CREATE TABLE "Task" ("id" TEXT PRIMARY KEY, "dueDate" TIMESTAMP(3), "completedAt" TIMESTAMP(3));
      INSERT INTO "Task" VALUES ('old', NULL, '2026-04-01 10:00:00');
    `);
    await client.query(migration);

    const result = await client.query('SELECT "id", "recurrence", "repeatAdvanced", "completedAt"::text FROM "Task"');
    expect(result.rows).toEqual([{ id: "old", recurrence: null, repeatAdvanced: false, completedAt: "2026-04-01 10:00:00" }]);
    const rule = { frequency: "daily", interval: 1 };
    await expect(client.query('UPDATE "Task" SET "recurrence" = $1', [rule])).rejects.toMatchObject({ code: "23514" });
    await client.query('UPDATE "Task" SET "recurrence" = $1, "dueDate" = $2', [rule, "2026-04-01"]);
    expect((await client.query('SELECT "recurrence" FROM "Task"')).rows[0].recurrence).toEqual(rule);
  } finally {
    try {
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.end();
    }
  }
});
